/** Preserve the working CRM and the lead polling; stop only automatic project creation. */
export function workingLeadIntakeHtml(html: string) {
  const boot = "    startLeadAutoProjects();";
  const request = "      body: JSON.stringify({ action }),";
  const start = html.indexOf("async function claimCanonicalLead(leadId, action) {");
  if (start < 0 || !html.includes(boot)) return html;
  const end = html.indexOf("\n}", start);
  const span = html.slice(start, end);
  if (end < 0 || !span.includes(request)) return html;
  const revised = span.replace(request,
    "      body: JSON.stringify({ action, ...(action === 'claim' ? { confirmed_by_manager: true } : {}) }),");
  return (html.slice(0, start) + revised + html.slice(end)).replace(boot, "");
}
