# Claude instructions

Read and follow [AGENTS.md](./AGENTS.md) and [DESIGN.md](./DESIGN.md). This is the same ROLANPRO CRM repository used by Codex and human contributors. Work from the latest `main`, use a dedicated branch, and leave a clear summary of changed files and verification results. Any UI change follows DESIGN.md in both the light and dark themes.

Change an existing section in place. `/crm` is the only shell: one menu, one header, one address per section, for every role. Never create a parallel view, route, menu, top bar, or shell for a section that already exists. When a screen is redrawn, the old one is removed in the same change and its old address opens the new one. Data is never deleted with a screen.
