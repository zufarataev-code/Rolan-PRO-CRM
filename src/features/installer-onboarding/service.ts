import { Prisma } from "@prisma/client";

import { ROLE_CODES } from "@/lib/auth/constants";
import { prisma } from "@/lib/db";

import { CONTRACT_BODY_MAX, contractBody, contractHash, contractTitle, signatureName, unfilledPlaces } from "./contract";
import { COURSE_LESSON_IDS, COURSE_VERSION, EXAM_PASS_PERCENT, INSTALLER_COURSE } from "./course";
import { allLessonsRead, gradeAttempt, newAttempt, publicAttempt, readAttempt } from "./exam";
import { onboardingStep } from "./step";

/** An answer the person should read; everything else stays an ordinary server error. */
export class OnboardingError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const uuid = (value: unknown) => (typeof value === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null);

const CONTRACT_SUMMARY = {
  contract_id: true,
  title: true,
  company_signer: true,
  offered_at: true,
  signed_name: true,
  signed_at: true,
} satisfies Prisma.InstallerContractSelect;
type ContractSummary = Prisma.InstallerContractGetPayload<{ select: typeof CONTRACT_SUMMARY }>;

const contractView = (row: ContractSummary) => ({
  id: row.contract_id,
  title: row.title,
  companySigner: row.company_signer,
  offeredAt: row.offered_at.toISOString(),
  signedName: row.signed_name,
  signedAt: row.signed_at?.toISOString() ?? null,
});

/** The course without the right answers, as the page shows it. */
const lessonsView = INSTALLER_COURSE.map((lesson) => ({
  id: lesson.id,
  title: lesson.title,
  summary: lesson.summary,
  minutes: lesson.minutes,
  image: lesson.image,
  steps: lesson.steps,
  checklist: lesson.checklist,
}));

/** A new text of the course does not send those who already passed back to the start. */
function courseState(rows: { course_version: string; lessons: string[]; attempts: number; score: number | null; passed_at: Date | null; attempt?: unknown }[]) {
  const current = rows.find((row) => row.course_version === COURSE_VERSION);
  const passed = rows.filter((row) => row.passed_at).sort((a, b) => b.passed_at!.getTime() - a.passed_at!.getTime())[0];
  const shown = passed ?? current;
  return {
    read: COURSE_LESSON_IDS.filter((id) => current?.lessons.includes(id)),
    total: COURSE_LESSON_IDS.length,
    attempts: shown?.attempts ?? 0,
    score: shown?.score ?? null,
    passedAt: passed?.passed_at?.toISOString() ?? null,
  };
}

export async function getOwnOnboarding(userId: string) {
  const [rows, contracts] = await Promise.all([
    prisma.installerCourseProgress.findMany({ where: { user_id: userId } }),
    prisma.installerContract.findMany({
      where: { user_id: userId, withdrawn_at: null },
      orderBy: { offered_at: "desc" },
      select: { ...CONTRACT_SUMMARY, body: true, body_hash: true },
    }),
  ]);
  const course = courseState(rows);
  const attempt = course.passedAt ? null : readAttempt(rows.find((row) => row.course_version === COURSE_VERSION)?.attempt);
  const waiting = contracts[0] && !contracts[0].signed_at ? contracts[0] : null;
  return {
    step: onboardingStep(course, contracts.map(contractView)),
    course,
    passPercent: EXAM_PASS_PERCENT,
    lessons: lessonsView,
    exam: attempt ? publicAttempt(attempt) : null,
    contracts: contracts.map(contractView),
    // The text is shown only when its turn comes: the course goes first.
    waiting: waiting && course.passedAt ? { ...contractView(waiting), body: waiting.body, hash: waiting.body_hash } : null,
  };
}

export async function markLessonRead(userId: string, lessonId: unknown) {
  if (typeof lessonId !== "string" || !COURSE_LESSON_IDS.includes(lessonId)) throw new OnboardingError("Такого урока нет.");
  // One statement, so two quick taps cannot lose a lesson.
  await prisma.$executeRaw`
    INSERT INTO "installer_course_progress" ("user_id", "course_version", "lessons", "updated_at")
    VALUES (${userId}::uuid, ${COURSE_VERSION}, ARRAY[${lessonId}]::text[], now())
    ON CONFLICT ("user_id", "course_version") DO UPDATE
    SET "lessons" = CASE WHEN ${lessonId} = ANY("installer_course_progress"."lessons")
        THEN "installer_course_progress"."lessons"
        ELSE array_append("installer_course_progress"."lessons", ${lessonId}) END,
      "updated_at" = now()`;
}

const progressKey = (userId: string) => ({ user_id_course_version: { user_id: userId, course_version: COURSE_VERSION } });

export async function startExam(userId: string) {
  const progress = await prisma.installerCourseProgress.findUnique({ where: progressKey(userId) });
  if (!progress || !allLessonsRead(progress.lessons)) throw new OnboardingError("Сначала пройдите все уроки.", 409);
  if (progress.passed_at) throw new OnboardingError("Экзамен уже сдан.", 409);
  // An open exam is continued: reloading the page does not pick easier questions.
  if (readAttempt(progress.attempt)) return;
  await prisma.installerCourseProgress.update({ where: progressKey(userId), data: { attempt: newAttempt() } });
}

export async function submitExam(userId: string, answers: unknown) {
  const progress = await prisma.installerCourseProgress.findUnique({ where: progressKey(userId) });
  const attempt = readAttempt(progress?.attempt);
  if (!progress || !attempt) throw new OnboardingError("Экзамен не открыт. Начните его заново.", 409);
  const result = gradeAttempt(attempt, answers && typeof answers === "object" ? (answers as Record<string, unknown>) : {});
  if (!result) throw new OnboardingError("Ответьте на все вопросы.");
  // Only the attempt that was graded is closed, once.
  const closed = await prisma.installerCourseProgress.updateMany({
    where: { user_id: userId, course_version: COURSE_VERSION, attempts: progress.attempts, passed_at: null },
    data: {
      attempt: Prisma.DbNull,
      attempts: progress.attempts + 1,
      score: Math.max(progress.score ?? 0, result.score),
      passed_at: result.passed ? new Date() : null,
    },
  });
  if (!closed.count) throw new OnboardingError("Этот экзамен уже проверен. Обновите страницу.", 409);
  return result;
}

export async function signContract(userId: string, input: { contractId?: unknown; hash?: unknown; name?: unknown; consent?: unknown; userAgent?: string | null }) {
  const name = signatureName(input.name);
  if (input.consent !== true) throw new OnboardingError("Отметьте, что прочитали договор и согласны подписать его электронно.");
  if (!name) throw new OnboardingError("Напишите имя и фамилию полностью.");
  const passed = await prisma.installerCourseProgress.count({ where: { user_id: userId, passed_at: { not: null } } });
  if (!passed) throw new OnboardingError("Сначала пройдите курс и сдайте экзамен.", 409);
  const contractId = uuid(input.contractId);
  if (!contractId || typeof input.hash !== "string") throw new OnboardingError("Договор не найден.", 404);
  const signed = await prisma.installerContract.updateMany({
    where: { contract_id: contractId, user_id: userId, body_hash: input.hash, signed_at: null, withdrawn_at: null },
    data: { signed_name: name, signed_at: new Date(), signed_user_agent: input.userAgent?.slice(0, 500) ?? null },
  });
  if (!signed.count) throw new OnboardingError("Договор изменился или уже подписан. Обновите страницу и прочитайте его ещё раз.", 409);
}

const INSTALLER_WHERE = {
  is_active: true,
  AND: [
    { user_accesses: { some: { is_active: true, role: { code: ROLE_CODES.INSTALLER, is_active: true } } } },
    { user_accesses: { none: { is_active: true, role: { code: ROLE_CODES.OWNER, is_active: true } } } },
  ],
} satisfies Prisma.UserWhereInput;

/** Who is on which step, for the owner. */
export async function getTeamOnboarding() {
  const users = await prisma.user.findMany({
    where: INSTALLER_WHERE,
    orderBy: { full_name: "asc" },
    select: {
      user_id: true,
      full_name: true,
      course_progress: { select: { course_version: true, lessons: true, attempts: true, score: true, passed_at: true } },
      installer_contracts: { where: { withdrawn_at: null }, orderBy: { offered_at: "desc" }, select: CONTRACT_SUMMARY },
    },
  });
  return users.map((user) => {
    const course = courseState(user.course_progress);
    const contracts = user.installer_contracts.map(contractView);
    return { userId: user.user_id, name: user.full_name, step: onboardingStep(course, contracts), course, contracts };
  });
}

/** The owner gives one installer a contract. An older unsigned one is taken back; a signed one stays. */
export async function offerContract(ownerId: string, input: { userId?: unknown; title?: unknown; body?: unknown; companySigner?: unknown }) {
  const title = contractTitle(input.title);
  const body = contractBody(input.body);
  const signer = signatureName(input.companySigner);
  if (title.length < 3) throw new OnboardingError("Напишите название договора.");
  if (body.length < 200) throw new OnboardingError("Вставьте полный текст договора.");
  if (body.length > CONTRACT_BODY_MAX) throw new OnboardingError("Текст договора слишком длинный.");
  const empty = unfilledPlaces(body);
  if (empty.length) throw new OnboardingError(`В договоре остались незаполненные места: ${empty.slice(0, 5).join(", ")}`);
  if (!signer) throw new OnboardingError("Подпишите договор от компании: имя и фамилия полностью.");
  const userId = uuid(input.userId);
  const person = userId ? await prisma.user.findFirst({ where: { ...INSTALLER_WHERE, user_id: userId }, select: { user_id: true } }) : null;
  if (!person) throw new OnboardingError("Монтажник не найден.", 404);
  await prisma.$transaction([
    prisma.installerContract.updateMany({ where: { user_id: person.user_id, signed_at: null, withdrawn_at: null }, data: { withdrawn_at: new Date() } }),
    prisma.installerContract.create({
      data: { user_id: person.user_id, title, body, body_hash: contractHash(title, body), company_signer: signer, offered_by: ownerId },
    }),
  ]);
}

export async function withdrawContract(contractId: unknown) {
  const id = uuid(contractId);
  const taken = id ? await prisma.installerContract.updateMany({ where: { contract_id: id, signed_at: null, withdrawn_at: null }, data: { withdrawn_at: new Date() } }) : null;
  if (!taken?.count) throw new OnboardingError("Подписанный договор отозвать нельзя.", 409);
}

/** The copy: the owner opens any, an installer only their own. */
export async function findContract(contractId: string, viewer: { userId: string; owner: boolean }) {
  if (!uuid(contractId)) return null;
  return prisma.installerContract.findFirst({ where: { contract_id: contractId, ...(viewer.owner ? {} : { user_id: viewer.userId, withdrawn_at: null }) } });
}
