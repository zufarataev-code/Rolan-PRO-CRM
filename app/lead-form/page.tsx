import type { Metadata } from "next";

import { LeadForm } from "./lead-form";

export const metadata: Metadata = {
  title: "Request a Window Film Quote | RolanPRO",
  description: "Request a RolanPRO window film quote and choose when we should call you.",
};

/**
 * The quote form the company site embeds (an iframe on rolan-pro.com) — owner, 2026-12-10: «сгенерируй форму из
 * CRM, чтобы внедрить её на сайт: клиент написал время для звонка, а CRM не передала это». The form lives in the
 * CRM, so its fields and the CRM never drift apart: the chosen call time arrives as the manager's task.
 * `?theme=dark` for a dark page, `?service=smart|privacy|solar|safety|decorative|graffiti` to preselect.
 */
export default async function LeadFormPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
  return (
    <>
      {/* The CRM's own dark page background must not show through the site. */}
      <style>{"html,body{background:transparent!important;min-height:0!important}"}</style>
      <LeadForm theme={one(params.theme) === "dark" ? "dark" : "light"} service={one(params.service).slice(0, 40)} />
    </>
  );
}
