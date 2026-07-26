# design-lab (package development)

This repo **is** the `design-lab` npm package — the CLI and dashboard that other projects
install. It is not itself a design project.

- `bin/design-lab.js` — CLI entry (`npx design-lab`)
- `lib/scaffold.js` — idempotent `.design-lab/` setup + CLAUDE.md linking
- `lib/server.js` — dev server, save/revert/apply API
- `app/` — the dashboard (index.html, assets/); ships as-is, no build step
- `templates/CLAUDE.md` — the workflow written into each consuming project

The design generation workflow lives in `templates/CLAUDE.md`. Edit it there, not here.

Local testing: run `node bin/design-lab.js` from a scratch project directory.

<!-- design-lab:start -->
@.design-lab/CLAUDE.md
<!-- design-lab:end -->
