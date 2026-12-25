/** Where an installer stands: course → exam → contract → done. Jobs and calendar never wait for it. */
export type OnboardingStep = "course" | "exam" | "contract_wait" | "contract_sign" | "done";

export function onboardingStep(
  course: { read: string[]; total: number; passedAt: string | null },
  contracts: { signedAt: string | null }[],
): OnboardingStep {
  if (!course.passedAt) return course.read.length < course.total ? "course" : "exam";
  if (!contracts.length) return "contract_wait";
  // The newest contract counts: a new one after a signed one waits for its own signature.
  return contracts[0].signedAt ? "done" : "contract_sign";
}
