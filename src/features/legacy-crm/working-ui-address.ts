/** Only the project detail moves to the direct renderer in this release.
 * Dedicated pages, including lead tags and delivery receipts, stay put.
 */
export function workingUiAddress(path: string): string | null {
  const id = /^\/crm\/projects\/([a-zA-Z0-9_-]{1,160})$/.exec(path)?.[1];
  return id ? `/legacy-crm?workspace=project#/order/${id}` : null;
}

/** Escape hatch for reverting the project address without a data migration. */
export function directCrmWorkspaceEnabled() {
  return process.env.ROLANPRO_CLASSIC_CRM_SHELL !== "1";
}
