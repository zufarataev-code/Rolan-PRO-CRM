type Args = Record<string, unknown>;

export type HandedParcel = {
  id: string; place: string; status: string; eta: string | null; etaTime: string; deliveredOn: string | null; follows: boolean;
  projects: Array<{ id: string; number: string; install: string | null; risk: boolean }>;
};

export function parseFilmParcel(args: Args): { ok: true; tracking: string; projects: string[]; stock: boolean } | { ok: false; message: string } {
  const tracking = typeof args.tracking === "string" ? args.tracking.trim() : "";
  if (!tracking) return { ok: false, message: "tracking is required: the UPS number, 18 characters, starts with 1Z." };
  if (args.projects !== undefined && !Array.isArray(args.projects)) return { ok: false, message: "projects is a list of project numbers, e.g. [\"502\"]." };
  const projects = [...new Set((Array.isArray(args.projects) ? args.projects : []).map((item) => String(item ?? "").trim()).filter(Boolean))];
  if (projects.length > 20) return { ok: false, message: "At most 20 projects for one parcel." };
  return { ok: true, tracking, projects, stock: args.stock === true };
}

/** One plain answer for the chat. It never says who sent the parcel. */
export function filmParcelSummary(parcel: HandedParcel) {
  const where = parcel.projects.length ? `project ${parcel.projects.map((project) => project.number).join(", ")}` : parcel.place === "stock" ? "the stock" : "no project yet: the owner picks one in «Ожидают материал»";
  const day = parcel.status === "delivered" ? `delivered${parcel.deliveredOn ? ` on ${parcel.deliveredOn}` : ""}`
    : parcel.eta ? `arrives on ${parcel.eta}${parcel.etaTime ? `, ${parcel.etaTime}` : ""}`
    : parcel.follows ? "UPS gives no day yet; the CRM keeps asking"
    : "the day is unknown: the CRM has no UPS key («Центр управления» → UPS)";
  const risk = parcel.projects.filter((project) => project.risk).map((project) => `${project.number} is installed on ${project.install}`);
  return `The parcel is saved for ${where}; ${day}.${risk.length ? ` Too late for the installation: ${risk.join("; ")}.` : ""}`;
}
