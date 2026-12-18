// Owner, 2026-12-18 («СРМ тормозит», «Делай все»): a project opened by its link
// (#/order/<id>) is shown first from a small answer holding only that project, while
// the whole workspace still loads. The browser shows it locked for taps (like the
// copy kept on the device) and saves nothing from it; the whole workspace replaces it.
//
// Every top-level key stays. Lists are cut to what belongs to the project:
//   orders, archivedOrders  only the project;
//   clients                 only its client;
//   a list whose records name a project (orderId, projectId) or a client (clientId)
//                           only the records of this project or its client;
//   any other list or value (catalogs, settings, team) stays whole.

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function idOf(value: unknown) {
  return value === undefined || value === null ? "" : String(value);
}

const PROJECT_FIELDS = ["orderId", "projectId"] as const;

/** The workspace cut to one project, or null when the viewer's workspace has no such project. */
export function projectScopedWorkspace(payload: unknown, projectId: string): Row | null {
  if (!isRow(payload) || !projectId) return null;
  const project = ["orders", "archivedOrders"]
    .flatMap((key) => (Array.isArray(payload[key]) ? (payload[key] as unknown[]) : []))
    .find((row) => isRow(row) && idOf(row.id) === projectId) as Row | undefined;
  if (!project) return null;
  const clientId = idOf(project.clientId);

  const scoped: Row = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!Array.isArray(value)) {
      scoped[key] = value;
      continue;
    }
    const rows = value.filter(isRow);
    if (key === "orders" || key === "archivedOrders") {
      scoped[key] = rows.filter((row) => idOf(row.id) === projectId);
    } else if (key === "clients") {
      scoped[key] = rows.filter((row) => clientId !== "" && idOf(row.id) === clientId);
    } else if (rows.some((row) => PROJECT_FIELDS.some((field) => field in row))) {
      scoped[key] = rows.filter((row) => PROJECT_FIELDS.some((field) => idOf(row[field]) === projectId)
        || (clientId !== "" && idOf(row.clientId) === clientId));
    } else if (rows.some((row) => "clientId" in row)) {
      scoped[key] = rows.filter((row) => clientId !== "" && idOf(row.clientId) === clientId);
    } else {
      scoped[key] = value;
    }
  }
  return scoped;
}
