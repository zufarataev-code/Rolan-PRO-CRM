import { randomBytes } from "node:crypto";

import { ROLE_CODES, type RoleCode } from "@/lib/auth/constants";
import { hashPassword } from "@/lib/auth/password";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";
import { prisma } from "@/lib/db";
import { ensureLegacyIdentity } from "@/features/team/directory";

/**
 * Управление сотрудниками.
 *
 * Владелец заводит людей сам: логин, пароль и роли задаются в CRM,
 * без обращения к разработчику и без правки базы вручную.
 *
 * Пароль всегда выдаётся с флагом must_change_password: тот, кто
 * его создал, знать постоянный пароль сотрудника не должен.
 */

export const MIN_PASSWORD_LENGTH = PASSWORD_MIN_LENGTH;

export type TeamMemberInput = {
  email?: string;
  fullName: string;
  roles: RoleCode[];
  password?: string;
  isActive?: boolean;
  legacyUserId?: string;
};

/** Login issued when the owner adds an employee and leaves the email blank. */
export function internalStaffLogin(suffix = randomBytes(6).toString("hex")) {
  return `staff-${suffix}@rolanpro.internal`;
}

export type TeamMember = {
  userId: string;
  legacyUserIds: string[];
  email: string;
  fullName: string;
  roles: RoleCode[];
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
};

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function assertValidEmail(email: string) {
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Укажите корректную почту сотрудника.");
  }
}

async function unusedLoginEmail(requested: string) {
  if (requested) {
    assertValidEmail(requested);
    return requested;
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const email = internalStaffLogin();
    const existing = await prisma.user.findUnique({ where: { email }, select: { user_id: true } });
    if (!existing) return email;
  }
  throw new Error("Не удалось выдать логин. Попробуйте ещё раз.");
}

function assertValidRoles(roles: RoleCode[]) {
  const known = new Set(Object.values(ROLE_CODES));
  const invalid = roles.filter((role) => !known.has(role));

  if (!roles.length) {
    throw new Error("Нужно указать хотя бы одну роль.");
  }

  if (invalid.length) {
    throw new Error(`Неизвестная роль: ${invalid.join(", ")}`);
  }
}

/**
 * Почта занята. Владелец должен понять, кем именно и что делать дальше.
 *
 * Удалённый сотрудник не стирается, а уходит в архив вместе со своей историей
 * работ, поэтому его почта остаётся занятой. Без этого объяснения владелец
 * видит «почта уже есть» про человека, которого сам же удалил, и считает это
 * ошибкой системы.
 */
function emailTakenMessage(existing: { full_name: string; is_active: boolean }) {
  if (existing.is_active) {
    return `Эта почта уже у сотрудника «${existing.full_name}».`;
  }

  return (
    `Эта почта занята сотрудником «${existing.full_name}»: он отключён и лежит в архиве ` +
    `вместе со своей историей работ, поэтому почта остаётся за ним. ` +
    `Восстановите его в разделе «Архив сотрудников» или заведите нового с другой почтой.`
  );
}

function assertValidPassword(password: string) {
  if (password.trim().length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Пароль должен быть не короче ${MIN_PASSWORD_LENGTH} символов.`);
  }
}

export async function listTeamMembers(): Promise<TeamMember[]> {
  const users = await prisma.user.findMany({
    orderBy: [{ is_active: "desc" }, { full_name: "asc" }],
    include: {
      user_accesses: {
        include: { role: { select: { code: true } } },
      },
    },
  });

  return users.map((user) => ({
    userId: user.user_id,
    legacyUserIds: user.legacy_user_ids,
    email: user.email,
    fullName: user.full_name,
    roles: user.user_accesses.map((access) => access.role.code as RoleCode),
    isActive: user.is_active,
    mustChangePassword: user.must_change_password,
    lastLoginAt: user.last_login_at,
  }));
}

/**
 * Создаёт сотрудника с паролем и ролями.
 * Возвращает пароль один раз — чтобы владелец мог передать его лично.
 */
export async function createTeamMember(input: TeamMemberInput) {
  const requestedEmail = normalizeEmail(input.email ?? "");
  const password = input.password?.trim() ?? "";
  const legacyUserId = input.legacyUserId?.trim() || null;

  const email = await unusedLoginEmail(requestedEmail);
  assertValidRoles(input.roles);
  assertValidPassword(password);

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { full_name: true, is_active: true },
  });

  if (existing) {
    throw new Error(emailTakenMessage(existing));
  }

  if (legacyUserId) {
    const linkedUser = await prisma.user.findFirst({
      where: { legacy_user_ids: { has: legacyUserId } },
      select: { email: true },
    });

    if (linkedUser) {
      throw new Error(
        `Эта legacy-карточка уже привязана к другому серверному аккаунту (${linkedUser.email}). Сначала проверьте дубликат сотрудника.`,
      );
    }
  }

  const roles = await prisma.role.findMany({
    where: { code: { in: input.roles } },
    select: { role_id: true, code: true },
  });

  const resolvedCodes = new Set(roles.map((role) => role.code));
  const missingRoles = input.roles.filter((role) => !resolvedCodes.has(role));
  if (missingRoles.length) {
    throw new Error(
      `Роли ${missingRoles.join(", ")} не настроены на сервере. Обновите справочник ролей и повторите создание сотрудника.`,
    );
  }

  const user = await prisma.user.create({
    data: {
      email,
      full_name: input.fullName.trim(),
      password_hash: hashPassword(password),
      must_change_password: true,
      is_active: input.isActive ?? true,
      legacy_user_ids: legacyUserId ? [legacyUserId] : [],
      user_accesses: {
        create: roles.map((role) => ({ role_id: role.role_id })),
      },
    },
  });

  // The installer card must exist before the owner assigns the person on a
  // project, the calendar, or payroll. Do not wait for the next CRM reload.
  const legacyUserIds = await ensureLegacyIdentity(user, input.roles);

  return {
    userId: user.user_id,
    legacyUserIds,
    email: user.email,
    temporaryPassword: password,
  };
}

/** Меняет почту, имя, роли и активность. Пароль здесь не трогается. */
export async function updateTeamMember(
  userId: string,
  input: {
    email?: string;
    fullName?: string;
    roles?: RoleCode[];
    isActive?: boolean;
    legacyUserId?: string;
  },
) {
  if (input.roles) {
    assertValidRoles(input.roles);
  }

  const email = input.email === undefined ? undefined : normalizeEmail(input.email);
  if (email !== undefined) {
    assertValidEmail(email);
  }

  const user = await prisma.user.findUnique({
    where: { user_id: userId },
    include: { user_accesses: { include: { role: { select: { code: true } } } } },
  });

  if (!user) {
    throw new Error("Сотрудник не найден.");
  }

  if (email !== undefined && email !== user.email) {
    const existing = await prisma.user.findUnique({
      where: { email },
      select: { user_id: true, full_name: true, is_active: true },
    });
    if (existing && existing.user_id !== userId) {
      throw new Error(emailTakenMessage(existing));
    }
  }

  const legacyUserId = input.legacyUserId?.trim() || null;
  const shouldLinkLegacyUser = Boolean(legacyUserId && !user.legacy_user_ids.includes(legacyUserId));

  if (shouldLinkLegacyUser && legacyUserId) {
    const alreadyLinked = await prisma.user.findFirst({
      where: {
        user_id: { not: userId },
        legacy_user_ids: { has: legacyUserId },
      },
      select: { user_id: true, email: true },
    });

    if (alreadyLinked) {
      throw new Error(
        `Эта legacy-карточка уже привязана к другому серверному аккаунту (${alreadyLinked.email}). Сначала проверьте дубликат сотрудника.`,
      );
    }
  }

  // Последнего владельца нельзя ни отключить, ни лишить роли:
  // иначе в системе не останется никого, кто может заводить людей.
  const isOwner = user.user_accesses.some((access) => access.role.code === ROLE_CODES.OWNER);
  const losesOwner = input.roles ? !input.roles.includes(ROLE_CODES.OWNER) : false;
  const beingDisabled = input.isActive === false;

  if (isOwner && (losesOwner || beingDisabled)) {
    const activeOwners = await prisma.user.count({
      where: {
        is_active: true,
        user_id: { not: userId },
        user_accesses: { some: { role: { code: ROLE_CODES.OWNER } } },
      },
    });

    if (activeOwners === 0) {
      throw new Error("Нельзя убрать последнего владельца системы.");
    }
  }

  const roleIds = input.roles
    ? await prisma.role.findMany({
        where: { code: { in: input.roles } },
        select: { role_id: true, code: true },
      })
    : null;

  if (input.roles && roleIds) {
    const resolved = new Set(roleIds.map((role) => role.code));
    const missing = input.roles.filter((role) => !resolved.has(role));
    if (missing.length) {
      throw new Error(`Роли ${missing.join(", ")} не настроены на сервере.`);
    }
  }

  // Roles and profile change together or not at all: a failure halfway used
  // to leave an employee with no roles.
  const updated = await prisma.$transaction(async (tx) => {
    if (roleIds) {
      await tx.userAccess.deleteMany({ where: { user_id: userId } });
      await tx.userAccess.createMany({
        data: roleIds.map((role, index) => ({ user_id: userId, role_id: role.role_id, is_primary: index === 0 })),
      });
    }

    return tx.user.update({
      where: { user_id: userId },
      data: {
        email,
        full_name: input.fullName?.trim() ?? undefined,
        is_active: input.isActive ?? undefined,
        legacy_user_ids: shouldLinkLegacyUser && legacyUserId ? { push: legacyUserId } : undefined,
      },
    });
  });

  return { userId, email: updated.email, legacyUserIds: updated.legacy_user_ids };
}

/** Задаёт новый пароль сотруднику. Сотрудник сменит его при входе. */
export async function setTeamMemberPassword(userId: string, password: string) {
  assertValidPassword(password);

  const user = await prisma.user.findUnique({ where: { user_id: userId } });

  if (!user) {
    throw new Error("Сотрудник не найден.");
  }

  await prisma.user.update({
    where: { user_id: userId },
    data: {
      password_hash: hashPassword(password.trim()),
      must_change_password: true,
    },
  });

  return { userId, temporaryPassword: password.trim() };
}
