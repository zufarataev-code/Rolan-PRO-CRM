// Owner, 2026-12-25: «когда они войдут, сначала пойдут весь курс… и потом подпишут договор».
// The installer's first login: the course, the exam, then the contract with their own signature. Jobs and the
// calendar never wait for it, unfinished steps only show a mark. Course, answers and contracts live on the server
// (src/features/installer-onboarding); this file only shows them. Functions only: constants are not carried over.

function onboardingState() {
  state.onboarding = state.onboarding || { data: null, loading: false, error: '', lesson: null, answers: {}, result: null, busy: false, name: '', consent: false };
  return state.onboarding;
}
function onboardingIsInstaller() { return currentUser()?.role === 'installer' && location.protocol !== 'file:'; }
async function onboardingRequest(path, body) {
  const response = await fetch('/api/v1/installer-onboarding' + path, {
    credentials: 'same-origin', cache: 'no-store',
    ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const answer = await response.json().catch(() => null);
  if (!response.ok) throw new Error(answer?.errors?.[0]?.message || 'Нет связи с CRM. Попробуйте ещё раз.');
  return answer?.data ?? null;
}
async function onboardingLoad() {
  const own = onboardingState();
  if (own.loading || !onboardingIsInstaller()) return;
  own.loading = true;
  own.error = '';
  try {
    own.data = await onboardingRequest('');
    own.loaded = true;
    onboardingOpenFirst();
  } catch (error) {
    own.error = error.message;
  }
  own.loading = false;
  render();
}
/** Asks the server once; a screen that needs the state calls this while it draws. */
function onboardingWant() {
  const own = onboardingState();
  if (!own.loaded && !own.loading && !own.error && onboardingIsInstaller()) setTimeout(onboardingLoad, 0);
  return own;
}
/** The course opens by itself once per visit, only instead of the first screen: a link to a job stays a job. */
function onboardingOpenFirst() {
  const data = onboardingState().data;
  if (!data || data.preview || !['course', 'exam', 'contract_sign'].includes(data.step)) return;
  if (state.view !== 'dashboard' || state.openOrderId || state.modal) return;
  try {
    if (sessionStorage.getItem('rolanpro.course.opened') === data.step) return;
    sessionStorage.setItem('rolanpro.course.opened', data.step);
  } catch (error) { return; }
  state.view = 'installerCourse';
}
function onboardingOpen() {
  onboardingState().lesson = null;
  selectAppView('installerCourse');
  onboardingToTop();
}
function onboardingToTop() {
  setTimeout(() => document.querySelector('[data-installer-course]')?.scrollIntoView({ block: 'start' }), 60);
}
function onboardingMarks(step) {
  return [
    ...(['course', 'exam'].includes(step) ? ['курс не пройден'] : []),
    ...(step !== 'done' ? ['договор не подписан'] : []),
  ];
}
function onboardingNextWords(data) {
  const { step, course } = data;
  if (step === 'course') return course.read.length ? `Пройдено ${course.read.length} из ${course.total} уроков` : `${course.total} уроков, потом экзамен и договор`;
  if (step === 'exam') return 'Уроки пройдены, остался экзамен';
  if (step === 'contract_sign') return 'Курс пройден. Прочитайте и подпишите договор';
  if (step === 'contract_wait') return 'Курс пройден. Договор готовится, он появится здесь';
  return 'Курс пройден, договор подписан';
}
function onboardingButtonWords(step) {
  return { course: 'Проходить курс', exam: 'К экзамену', contract_sign: 'Открыть договор' }[step] || 'Открыть курс';
}
/** The card on the installer's first screen; nothing once everything is done. */
function installerOnboardingMarksHtml() {
  const data = onboardingWant().data;
  if (!data || data.step === 'done') return '';
  return `<div class="card" style="margin-bottom:12px" data-onboarding-marks>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px">${onboardingMarks(data.step).map(mark => `<span class="tag" style="padding:4px 10px;border:1px solid currentColor;border-radius:999px;font-weight:700">${mark}</span>`).join('')}</div>
    <p>${onboardingNextWords(data)}</p>
    ${data.step === 'contract_wait' ? '' : `<button type="button" class="btn-primary" style="min-height:48px;margin-top:10px" onclick="onboardingOpen()">${onboardingButtonWords(data.step)}</button>`}
  </div>`;
}
/** The row in «Ещё». */
function installerOnboardingRowHtml() {
  const data = onboardingWant().data;
  if (!data) return '';
  const marks = onboardingMarks(data.step);
  return `<button type="button" class="card installer-more-row" onclick="onboardingOpen()">Курс и договор${marks.length ? `<br><small>${marks.join(', ')}</small>` : ''}</button>`;
}
/** The way to the course from the Academy. */
function installerOnboardingAcademyHtml() {
  const data = onboardingWant().data;
  if (!data) return '';
  return `<section class="ops-card" data-onboarding-academy>
    <h3 class="font-black text-slate-900">Полный курс монтажника</h3>
    <p class="text-sm text-slate-600 mt-1">От начала дня и разговора на объекте до сдачи работы: ${data.course.total} уроков и экзамен. ${onboardingNextWords(data)}.</p>
    <button type="button" class="btn-primary mt-3" style="min-height:48px" onclick="onboardingOpen()">${onboardingButtonWords(data.step)}</button>
  </section>`;
}
/** The same way in the cabinet's own Academy, in the cabinet's colours. */
function installerOnboardingDayHtml() {
  const data = onboardingWant().data;
  if (!data) return '';
  return `<div class="iday-card" data-onboarding-academy><h3>Полный курс монтажника</h3><div>${data.course.total} уроков и экзамен. ${onboardingNextWords(data)}.</div><button type="button" class="iday-gh" onclick="onboardingOpen()">${onboardingButtonWords(data.step)}</button></div>`;
}
/** «Договор» in the cabinet's papers: the text to sign, or the signed copy. False when there is neither yet. */
function onboardingContractOpen() {
  const data = onboardingState().data;
  if (data?.step === 'contract_sign') { onboardingOpen(); return true; }
  const signed = (data?.contracts || []).find(contract => contract.signedAt);
  if (!signed) return false;
  window.open(`/api/v1/installer-onboarding/contract?id=${encodeURIComponent(signed.id)}`, '_blank', 'noopener');
  return true;
}
function onboardingContractLinkHtml(contract) {
  return `<a class="btn-ghost" style="display:inline-flex;align-items:center;min-height:48px;margin-top:8px" href="/api/v1/installer-onboarding/contract?id=${encodeURIComponent(contract.id)}" target="_blank" rel="noopener">${academyEsc(contract.title)}${contract.signedAt ? `, подписан ${academyEsc(fmtDateTime(contract.signedAt))}` : ', ждёт подписи'}</a>`;
}
/** Copies of the signed contracts in the installer's profile. */
function installerOnboardingContractsHtml() {
  const signed = (onboardingWant().data?.contracts || []).filter(contract => contract.signedAt);
  return signed.map(onboardingContractLinkHtml).join('');
}

// ---------- The course screen ----------

function renderInstallerCourse() {
  const own = onboardingWant(), data = own.data;
  if (!data) {
    return `<section class="academy-ui" data-installer-course><div class="ops-card">
      <p>${own.error ? academyEsc(own.error) : own.loaded ? 'Для этой карточки курса нет.' : 'Открываю курс…'}</p>
      ${own.error ? '<button type="button" class="btn-primary mt-3" onclick="onboardingLoad()">Попробовать ещё раз</button>' : ''}
    </div></section>`;
  }
  const lesson = data.lessons.find(item => item.id === own.lesson);
  const body = lesson ? onboardingLessonHtml(data, lesson)
    : own.result ? onboardingResultHtml(own.result)
    : data.exam && own.examOpen ? onboardingExamHtml(data)
    : onboardingOverviewHtml(data);
  return `<section class="space-y-4 academy-ui" data-installer-course="${data.step}" style="scroll-margin-top:96px;overflow-wrap:anywhere">
    ${onboardingHeadHtml(data)}
    ${data.preview ? '<div class="ops-card">Это просмотр кабинета: отмечать уроки, сдавать экзамен и подписывать договор может только сам монтажник.</div>' : ''}
    ${own.error ? `<div class="ops-card text-red-700" role="alert">${academyEsc(own.error)}</div>` : ''}
    ${body}
  </section>`;
}
function onboardingHeadHtml(data) {
  const passed = !!data.course.passedAt;
  const steps = [
    ['Курс', passed || data.course.read.length === data.course.total ? 'пройден' : `${data.course.read.length} из ${data.course.total}`],
    ['Экзамен', passed ? `сдан, ${data.course.score}%` : 'не сдан'],
    ['Договор', data.step === 'done' ? 'подписан' : data.step === 'contract_sign' ? 'ждёт подписи' : 'после экзамена'],
  ];
  if (data.step === 'contract_wait') steps[2][1] = 'готовится';
  return `<section class="ops-hero">
    <div class="text-xs uppercase font-semibold">Начало работы в RolanPRO</div>
    <h2 class="text-2xl font-black mt-1">Курс монтажника</h2>
    <p class="text-sm mt-2">Сначала уроки, потом экзамен, потом договор. Объекты и календарь открыты всё время.</p>
    <div class="grid grid-cols-3 gap-2 text-center mt-3">
      ${steps.map(([name, value]) => `<div class="bg-white/10 rounded-lg p-3" style="min-width:0"><div class="font-bold">${name}</div><div class="text-xs">${value}</div></div>`).join('')}
    </div>
    <button type="button" class="btn-ghost mt-3" style="min-height:48px" onclick="selectAppView('dashboard')">К моим объектам</button>
  </section>`;
}
function onboardingOverviewHtml(data) {
  const read = data.course.read, passed = !!data.course.passedAt;
  const next = data.lessons.find(lesson => !read.includes(lesson.id));
  const contract = data.waiting ? onboardingContractHtml(data) : '';
  const lessons = `<div class="ops-card">
    <h3 class="font-black text-slate-900">${passed ? 'Уроки, чтобы повторить' : 'Уроки'}</h3>
    ${!passed && next ? `<button type="button" class="btn-primary mt-3" style="width:100%;min-height:52px" onclick="onboardingLesson('${next.id}')">${read.length ? 'Продолжить' : 'Начать курс'}: ${academyEsc(next.title)}</button>` : ''}
    <div style="display:grid;gap:8px;margin-top:12px">
      ${data.lessons.map((lesson, index) => `<button type="button" class="btn-ghost" style="display:block;width:100%;min-height:52px;height:auto;text-align:left;white-space:normal;padding:10px 12px" data-lesson="${lesson.id}" onclick="onboardingLesson('${lesson.id}')">
        <b>${index + 1}. ${academyEsc(lesson.title)}</b><br><small>${read.includes(lesson.id) ? 'пройден' : `${lesson.minutes} мин`}</small></button>`).join('')}
    </div>
  </div>`;
  if (passed) {
    const signed = data.contracts.filter(item => item.signedAt);
    return `${contract}
      ${data.step === 'contract_wait' ? '<div class="ops-card"><h3 class="font-black text-slate-900">Договор готовится</h3><p class="mt-1">Экзамен сдан. Когда компания пришлёт договор, он откроется здесь. Работать можно уже сейчас.</p></div>' : ''}
      ${signed.length ? `<div class="ops-card"><h3 class="font-black text-slate-900">Ваш договор</h3><p class="mt-1">Копия всегда здесь и в профиле.</p>${signed.map(onboardingContractLinkHtml).join('')}</div>` : ''}
      ${lessons}`;
  }
  return `${lessons}
    <div class="ops-card"><h3 class="font-black text-slate-900">Экзамен</h3>
      <p class="mt-1">По два вопроса из каждого урока. Нужно ${data.passPercent}% верных ответов, пересдавать можно сколько угодно.${data.course.attempts ? ` Лучший результат: ${data.course.score}%.` : ''}</p>
      ${next ? '<p class="mt-1">Откроется, когда пройдёте все уроки.</p>' : `<button type="button" class="btn-primary mt-3" style="width:100%;min-height:52px" data-exam-start onclick="onboardingExamStart()">${data.exam ? 'Продолжить экзамен' : 'Начать экзамен'}</button>`}
    </div>`;
}
function onboardingLesson(id) {
  const own = onboardingState();
  own.lesson = id; own.error = '';
  render();
  onboardingToTop();
}
function onboardingLessonHtml(data, lesson) {
  const index = data.lessons.indexOf(lesson), read = data.course.read.includes(lesson.id);
  const following = data.lessons[index + 1];
  return `<article class="ops-card" data-open-lesson="${lesson.id}">
    <button type="button" class="btn-ghost" style="min-height:44px" onclick="onboardingLesson(null)">Все уроки</button>
    <div class="text-xs text-slate-600 mt-3">Урок ${index + 1} из ${data.lessons.length}, ${lesson.minutes} мин</div>
    <h3 class="text-xl font-black text-slate-900 mt-1">${academyEsc(lesson.title)}</h3>
    <p class="mt-2">${academyEsc(lesson.summary)}</p>
    ${lesson.image ? `<img src="${academyEsc(lesson.image.src)}" alt="${academyEsc(lesson.image.alt)}" loading="lazy" style="display:block;width:100%;max-width:640px;height:auto;border-radius:12px;margin-top:12px">` : ''}
    <div style="display:grid;gap:12px;margin-top:16px;max-width:760px">
      ${lesson.steps.map((step, number) => `<div class="bg-slate-50 border rounded-lg p-3"><b>${number + 1}. ${academyEsc(step.title)}</b><p class="mt-1">${academyEsc(step.text)}</p></div>`).join('')}
    </div>
    <h4 class="font-black text-slate-900 mt-4">Проверьте себя</h4>
    <ul style="list-style:disc;padding-left:20px;margin-top:6px">${lesson.checklist.map(item => `<li style="margin-top:4px">${academyEsc(item)}</li>`).join('')}</ul>
    <button type="button" class="btn-primary mt-3" style="width:100%;min-height:52px" data-lesson-done ${onboardingState().busy ? 'disabled' : ''} onclick="onboardingLessonDone('${lesson.id}')">${read || data.preview ? (following ? 'Следующий урок' : 'Ко всем урокам') : following ? 'Прочитал, дальше' : 'Прочитал, к экзамену'}</button>
  </article>`;
}
async function onboardingDo(path, body) {
  const own = onboardingState();
  if (own.busy) return null;
  own.busy = true; own.error = '';
  let answer = null;
  try {
    answer = await onboardingRequest(path, body);
    own.data = answer.state;
  } catch (error) {
    own.error = error.message;
  }
  own.busy = false;
  render();
  if (own.error) onboardingToTop();
  return answer;
}
async function onboardingLessonDone(id) {
  const own = onboardingState(), lessons = own.data.lessons;
  if (!own.data.preview && !own.data.course.read.includes(id) && !await onboardingDo('', { action: 'lesson', lessonId: id })) return;
  onboardingLesson(lessons[lessons.findIndex(lesson => lesson.id === id) + 1]?.id || null);
}
async function onboardingExamStart() {
  const own = onboardingState();
  if (!own.data.exam) {
    own.answers = {};
    if (!await onboardingDo('', { action: 'exam-start' })) return;
  }
  own.examOpen = true; own.result = null;
  render();
  onboardingToTop();
}
function onboardingAnswer(id, position) {
  const own = onboardingState();
  own.answers[id] = position;
  const count = document.getElementById('onboarding-answered');
  if (count) count.textContent = onboardingAnsweredWords(own);
}
function onboardingAnsweredWords(own) {
  return `Отвечено ${own.data.exam.filter(item => own.answers[item.id] != null).length} из ${own.data.exam.length}`;
}
function onboardingExamHtml(data) {
  const own = onboardingState();
  return `<div class="ops-card" data-exam>
    <h3 class="text-xl font-black text-slate-900">Экзамен</h3>
    <p class="mt-1">Нужно ${data.passPercent}% верных ответов. Верный ответ всегда один.</p>
    <div style="display:grid;gap:16px;margin-top:16px;max-width:760px">
      ${data.exam.map((item, number) => `<fieldset class="bg-slate-50 border rounded-lg p-3" style="min-width:0" data-question="${item.id}">
        <legend style="float:left;width:100%;font-weight:700">${number + 1}. ${academyEsc(item.q)}</legend>
        <div style="clear:both;display:grid;gap:4px;padding-top:8px">${item.options.map((option, position) => `<label style="display:flex;gap:12px;align-items:center;min-height:44px;margin:0;padding:4px 0;font-size:1rem;line-height:1.4;font-weight:400"><input type="radio" name="onb-${item.id}" style="width:22px;height:22px;min-height:22px;flex:none;margin:0" ${own.answers[item.id] === position ? 'checked' : ''} onchange="onboardingAnswer('${item.id}', ${position})"><span>${academyEsc(option)}</span></label>`).join('')}</div>
      </fieldset>`).join('')}
    </div>
    <p id="onboarding-answered" class="mt-3 font-semibold">${onboardingAnsweredWords(own)}</p>
    <button type="button" class="btn-primary mt-2" style="width:100%;min-height:52px" data-exam-submit ${own.busy ? 'disabled' : ''} onclick="onboardingExamSubmit()">Проверить ответы</button>
    <button type="button" class="btn-ghost mt-2" style="width:100%;min-height:48px" onclick="onboardingExamLeave()">Вернуться к урокам</button>
  </div>`;
}
function onboardingExamLeave() {
  const own = onboardingState();
  own.examOpen = false; own.result = null; own.error = '';
  render();
  onboardingToTop();
}
async function onboardingExamSubmit() {
  const own = onboardingState();
  const missing = own.data.exam.find(item => own.answers[item.id] == null);
  if (missing) {
    alert('Ответьте на все вопросы.');
    document.querySelector(`[data-question="${missing.id}"]`)?.scrollIntoView({ block: 'center' });
    return;
  }
  const answer = await onboardingDo('', { action: 'exam-submit', answers: own.answers });
  if (!answer) return;
  own.answers = {}; own.examOpen = false; own.result = answer.result;
  render();
  onboardingToTop();
}
function onboardingResultHtml(result) {
  return `<div class="ops-card" data-exam-result="${result.passed ? 'passed' : 'failed'}">
    <h3 class="text-xl font-black text-slate-900">${result.passed ? 'Экзамен сдан' : 'Пока не сдан'}: ${result.score}%</h3>
    <p class="mt-1">Верно ${result.correct} из ${result.total}.${result.passed ? '' : ' Перечитайте уроки ниже и попробуйте снова, вопросы будут другие.'}</p>
    ${result.mistakes.length ? `<div style="display:grid;gap:12px;margin-top:16px;max-width:760px">${result.mistakes.map(item => `<div class="bg-slate-50 border rounded-lg p-3"><b>${academyEsc(item.q)}</b><p class="mt-1">${academyEsc(item.explain)}</p>
      <button type="button" class="btn-ghost mt-2" style="min-height:44px;height:auto;white-space:normal;text-align:left" onclick="onboardingLesson('${item.lessonId}')">Урок: ${academyEsc(item.lesson)}</button></div>`).join('')}</div>` : ''}
    <button type="button" class="btn-primary mt-3" style="width:100%;min-height:52px" data-result-next onclick="${result.passed ? 'onboardingExamLeave()' : 'onboardingExamStart()'}">${result.passed ? 'Дальше' : 'Попробовать снова'}</button>
    ${result.passed ? '' : '<button type="button" class="btn-ghost mt-2" style="width:100%;min-height:48px" onclick="onboardingExamLeave()">К урокам</button>'}
  </div>`;
}

// ---------- The contract: only the installer signs it, in person ----------

function onboardingContractHtml(data) {
  const own = onboardingState(), contract = data.waiting;
  return `<div class="ops-card" data-contract="${contract.id}">
    <h3 class="text-xl font-black text-slate-900">${academyEsc(contract.title)}</h3>
    <p class="mt-1">Прочитайте договор целиком. Если что-то непонятно, сначала спросите, потом подписывайте.</p>
    <div class="bg-slate-50 border rounded-lg p-3 mt-3" style="white-space:pre-wrap;max-height:60vh;overflow:auto" tabindex="0" data-contract-text>${academyEsc(contract.body)}</div>
    <p class="mt-2">От компании подписал: <b>${academyEsc(contract.companySigner)}</b>, ${academyEsc(fmtDateTime(contract.offeredAt))}</p>
    ${data.preview ? '' : `<label style="display:flex;gap:12px;align-items:center;min-height:44px;margin-top:12px;font-size:1rem;line-height:1.4;font-weight:400"><input type="checkbox" id="onboarding-consent" style="width:24px;height:24px;min-height:24px;flex:none;margin:0" ${own.consent ? 'checked' : ''} onchange="onboardingState().consent=this.checked"><span>Я прочитал договор и согласен подписать его электронно. Моё имя ниже значит то же, что подпись на бумаге.</span></label>
    <label for="onboarding-name" class="mt-3" style="display:block">Имя и фамилия полностью</label>
    <input id="onboarding-name" autocomplete="name" maxlength="160" style="width:100%;min-height:48px;padding:10px 12px" value="${academyEsc(own.name)}" oninput="onboardingState().name=this.value">
    <button type="button" class="btn-primary mt-3" style="width:100%;min-height:52px" data-contract-sign ${own.busy ? 'disabled' : ''} onclick="onboardingSign()">Подписать договор</button>
    <p class="text-sm text-slate-600 mt-2">Дату поставит CRM. Копия останется у вас в профиле и у компании. Можно попросить подписать на бумаге.</p>`}
  </div>`;
}
async function onboardingSign() {
  const own = onboardingState(), contract = own.data?.waiting;
  if (!contract) return;
  if (!own.consent) return alert('Отметьте, что прочитали договор и согласны подписать его электронно.');
  if (!own.name.trim()) return alert('Напишите имя и фамилию полностью.');
  const answer = await onboardingDo('/contract', { contractId: contract.id, hash: contract.hash, name: own.name, consent: own.consent });
  if (!answer) return;
  own.name = ''; own.consent = false;
  render();
  onboardingToTop();
}

// ---------- The owner: who is on which step, and giving a contract ----------

async function onboardingTeamLoad() {
  const team = state.onboardingTeam = state.onboardingTeam || { people: null, loading: false, error: '' };
  if (team.loading) return;
  team.loading = true; team.error = '';
  try { team.people = await onboardingRequest('/team'); } catch (error) { team.error = error.message; }
  team.loading = false;
  render();
}
function onboardingStepWords(person) {
  const { step, course, contracts } = person;
  if (step === 'course') return course.read.length ? `Проходит курс: ${course.read.length} из ${course.total} уроков` : 'Курс ещё не начат';
  if (step === 'exam') return `Уроки пройдены, экзамен не сдан${course.attempts ? `. Попыток: ${course.attempts}, лучший результат ${course.score}%` : ''}`;
  if (step === 'contract_wait') return `Экзамен сдан на ${course.score}%, договор ещё не дан`;
  if (step === 'contract_sign') return 'Договор ждёт подписи монтажника';
  return `Договор подписан: ${contracts[0].signedName}, ${fmtDateTime(contracts[0].signedAt)}`;
}
function onboardingTeamHtml() {
  if (currentUser()?.role !== 'owner' || location.protocol === 'file:') return '';
  const team = state.onboardingTeam;
  if (!team) setTimeout(onboardingTeamLoad, 0);
  const people = team?.people;
  if (people && !people.length) return '';
  return `<div class="card" data-onboarding-team>
    <h3 class="font-semibold text-slate-800">Курс и договор монтажников</h3>
    <div class="text-xs text-gray-500 mt-1">При первом входе монтажник проходит курс, сдаёт экзамен и сам подписывает договор. Объекты и календарь ему открыты всегда.</div>
    ${team?.error ? `<p class="text-sm mt-2" role="alert">${academyEsc(team.error)} <button type="button" class="btn-ghost text-sm" onclick="onboardingTeamLoad()">Ещё раз</button></p>` : ''}
    ${people ? `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-3">${people.map(person => {
      const waiting = person.contracts[0] && !person.contracts[0].signedAt ? person.contracts[0] : null;
      return `<div class="bg-gray-50 border rounded-lg p-3" style="overflow-wrap:anywhere" data-onboarding-person="${person.userId}" data-step="${person.step}">
        <b>${academyEsc(person.name)}</b>
        <div class="text-sm mt-1">${academyEsc(onboardingStepWords(person))}</div>
        ${waiting && person.step !== 'contract_sign' ? '<div class="text-sm mt-1">Договор дан, откроется после экзамена</div>' : ''}
        ${person.contracts.map(contract => `<div class="mt-1"><a class="text-sm" style="text-decoration:underline" href="/api/v1/installer-onboarding/contract?id=${encodeURIComponent(contract.id)}" target="_blank" rel="noopener">${academyEsc(contract.title)}</a></div>`).join('')}
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">
          <button type="button" class="btn-ghost text-sm" onclick="onboardingOfferOpen('${person.userId}')">${person.contracts.length ? 'Дать новый договор' : 'Дать договор'}</button>
          ${waiting ? `<button type="button" class="btn-ghost text-sm" onclick="onboardingWithdraw('${waiting.id}')">Отозвать</button>` : ''}
        </div>
      </div>`;
    }).join('')}</div>` : team?.error ? '' : '<p class="text-sm mt-2">Загружаю…</p>'}
  </div>`;
}
function onboardingOfferOpen(userId) {
  const person = (state.onboardingTeam?.people || []).find(item => item.userId === userId);
  if (!person) return;
  state.onboardingOffer = { userId, person: person.name, title: 'Трудовой договор монтажника', body: '', companySigner: '', error: '', busy: false };
  state.modal = onboardingOfferHtml();
  render();
}
function onboardingOfferHtml() {
  const offer = state.onboardingOffer;
  const field = 'width:100%;min-height:44px;padding:10px 12px';
  return `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal-content workspace-modal p-6" role="dialog" aria-label="Дать договор" data-contract-offer>
    <h3 class="text-xl font-semibold">Договор для ${academyEsc(offer.person)}</h3>
    <p class="text-sm mt-1">Монтажник увидит этот текст после экзамена и подпишет сам. После подписи текст изменить нельзя.</p>
    <label class="mt-3" style="display:block" for="offer-title">Название</label>
    <input id="offer-title" style="${field}" maxlength="200" value="${academyEsc(offer.title)}" oninput="onboardingOfferSet('title', this.value)">
    <label class="mt-3" style="display:block" for="offer-body">Полный текст договора</label>
    <textarea id="offer-body" rows="12" style="${field}" placeholder="Вставьте готовый текст, без пустых мест" oninput="onboardingOfferSet('body', this.value)">${academyEsc(offer.body)}</textarea>
    <label class="mt-3" style="display:block" for="offer-signer">Ваша подпись от компании: имя и фамилия</label>
    <input id="offer-signer" style="${field}" maxlength="160" autocomplete="name" value="${academyEsc(offer.companySigner)}" oninput="onboardingOfferSet('companySigner', this.value)">
    ${offer.error ? `<p class="mt-2 text-red-700" role="alert">${academyEsc(offer.error)}</p>` : ''}
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:16px">
      <button type="button" class="btn-primary" ${offer.busy ? 'disabled' : ''} data-offer-send onclick="onboardingOfferSend()">Подписать и дать монтажнику</button>
      <button type="button" class="btn-ghost" onclick="closeModal()">Отмена</button>
    </div>
  </div></div>`;
}
/** The window is kept as text, so a redraw in the background must find what was typed. */
function onboardingOfferSet(name, value) {
  state.onboardingOffer[name] = value;
  state.modal = onboardingOfferHtml();
}
async function onboardingOfferSend() {
  const offer = state.onboardingOffer;
  if (offer.busy) return;
  offer.busy = true; offer.error = '';
  const { userId, title, body, companySigner } = offer;
  let sent = false;
  try {
    state.onboardingTeam.people = await onboardingRequest('/team', { action: 'offer', userId, title, body, companySigner });
    sent = true;
  } catch (error) {
    offer.error = error.message;
  }
  offer.busy = false;
  // Another window may have been opened meanwhile: only this one is closed or redrawn.
  if (state.onboardingOffer === offer && state.modal?.includes('data-contract-offer')) state.modal = sent ? null : onboardingOfferHtml();
  render();
}
async function onboardingWithdraw(contractId) {
  if (!confirm('Отозвать неподписанный договор? Монтажник его больше не увидит.')) return;
  try { state.onboardingTeam.people = await onboardingRequest('/team', { action: 'withdraw', contractId }); } catch (error) { alert(error.message); }
  render();
}
