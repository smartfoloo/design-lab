# Design Lab

Compare AI-generated web designs side by side, inside any Claude Code project.

One prompt → **9 live variations** (3 design directions × 3 skills: `impeccable`,
`design-taste-frontend`, `hallmark`) → compare them in a local dashboard → apply the winner to
your real codebase.

```bash
npx design-lab
```

That's the whole setup. No config, no build step, no dependencies.

## How it works

**1. Run it in your project.**

```bash
npx design-lab
```

First run creates a `.design-lab/` directory and adds a two-line import to your `CLAUDE.md` so
Claude Code picks up the design workflow. Re-running just opens the dashboard — setup is
idempotent and never duplicated.

**2. Ask Claude Code for a design.**

> "landing page for a premium running-shoe brand"

Claude invents 3 distinct directions, renders each through all 3 skills, and writes 9
self-contained pages into `.design-lab/generated/`. **Your source code is not touched.**

**3. Compare.** Reload the dashboard: a 3×3 grid of **live** previews — real animations, hover
states, scrolling, responsiveness. Not screenshots. Add variations to Compare (＋) for
side-by-side, or open any one fullscreen with Mobile / Tablet / Desktop width toggles.

**4. Retune colors.** Hit **✎** in fullscreen. Every color variable in the design is
auto-discovered and relabeled ("Background", "Primary", "Text Muted") with live swatches.
**Save** rewrites that design's file; the original is kept at `index.base.html` and **Revert**
restores it.

**5. Apply to Project.** Click **Apply to Project** on your favorite. Design Lab writes a brief
to `.design-lab/APPLY.md` — the chosen variation, its palette, and instructions to port the
*design language* onto your existing components without breaking functionality. Then tell Claude
Code:

> Apply the design in .design-lab/APPLY.md to this project.

That is the only step that modifies your codebase, and it only happens when you ask.

## What lands in your project

```
.design-lab/            ← everything Design Lab does lives here
  CLAUDE.md             the design workflow Claude Code follows
  config.json
  generated/            the 9-variation runs
    manifest.json
    <run-slug>/<direction>/<skill>/index.html
  applied/              briefs written by "Apply to Project"
  history/
  APPLY.md              the most recent brief
CLAUDE.md               ← +2 lines importing the workflow (created if absent)
```

`.design-lab/` is scratch space — safe to gitignore, safe to delete. The only file Design Lab
touches outside it is `CLAUDE.md`, and that edit is a marked block you can remove any time:

```bash
npx design-lab uninstall
```

Your designs are kept; only the import block goes away.

## Commands

```bash
npx design-lab              # set up if needed, then open the dashboard
npx design-lab init         # set up only, don't start the server
npx design-lab uninstall    # remove the CLAUDE.md hook, keep everything else
npx design-lab --port 5000  # serve on a different port
npx design-lab --no-open    # don't open the browser
```

## Notes

- Generated pages are single self-contained HTML files (inline CSS/JS, no external requests), so
  previews are instant and portable.
- Palettes are declared as named `:root` tokens (`--color-primary`, `--color-text`, …). That
  contract is what makes the color editor work, and it's specified in the generated `CLAUDE.md`
  so every run conforms automatically.
- The server binds to `127.0.0.1` only.
- Requires Node 18+ and the three design skills installed in Claude Code.

## License

MPL-2.0
