// The «Approve → Sign → Pay» steps at the end of every КП story.
// Owner, 2026-12-18: no signature for now, so the client sees «Approve → Pay».
// The «Sign» step comes back on its own when the signature is turned on again.

type Step = { title: { en: string; ru: string }; text: { en: string; ru: string } };

const SIGN_STEP_EN = /\bsign\b/i;

export function visibleCloseSteps<T extends Step>(steps: readonly T[], signatureRequired: boolean): T[] {
  const kept = signatureRequired ? [...steps] : steps.filter((step) => !SIGN_STEP_EN.test(step.title.en));
  // Renumber «1. Approve / 2. Pay» after a step was taken out.
  return kept.map((step, index) => ({
    ...step,
    title: {
      en: step.title.en.replace(/^\d+\./, `${index + 1}.`),
      ru: step.title.ru.replace(/^\d+\./, `${index + 1}.`),
    },
  }));
}
