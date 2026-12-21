export function approvedDocumentLinks(raw?: string): Array<{ title: string; url: string }> {
  try {
    const rows: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(rows)) return [];
    return rows.slice(0, 50).flatMap(row => {
      if (!row || typeof row.title !== "string" || !row.title.trim() || typeof row.url !== "string") return [];
      try {
        const url = new URL(row.url);
        const driveFolder = url.hostname === "drive.google.com" && /^\/drive\/(?:u\/\d+\/)?folders\/[\w-]+\/?$/.test(url.pathname);
        const googleDoc = url.hostname === "docs.google.com" && /^\/(?:document|spreadsheets|presentation|forms)\/d\/[\w-]+(?:\/|$)/.test(url.pathname);
        if (url.protocol !== "https:" || url.username || url.password || url.port || !driveFolder && !googleDoc) return [];
        return [{ title: row.title.trim().slice(0, 120), url: url.href }];
      } catch { return []; }
    });
  } catch { return []; }
}
