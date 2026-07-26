# Design Lab — design generation workflow for {{PROJECT}}

This project has Design Lab installed. When the user asks for **any web design, page, UI
concept, redesign, or visual direction**, follow this workflow instead of writing a design
straight into the codebase.

Everything you generate is a **preview**, written only inside `.design-lab/`. **Never modify the
user's actual source code during generation.** The codebase is only touched later, when the user
picks a winner and hits *Apply to Project* (see the last section).

## The command

Given a design prompt (e.g. "landing page for a running-shoe brand"), generate **9 live
variations**: 3 distinct design directions × 3 skills. Then register the run so the dashboard
picks it up. Do not ask which skills to use — always use all three.

## Directory contract (do not deviate)

```
.design-lab/
  generated/
    manifest.json                       ← the dashboard reads ONLY this
    <run-slug>/
      prompt.txt                        ← the raw prompt, for reference
      <direction-id>/                   ← direction-a, direction-b, direction-c
        impeccable/index.html           ← one self-contained site
        design-taste-frontend/index.html
        hallmark/index.html
```

- `run-slug`: `YYYY-MM-DD-short-kebab-topic` (e.g. `2026-07-24-running-shoe`). Keep it unique;
  if today's slug exists, append `-2`, `-3`, …
- Direction ids are **exactly** `direction-a`, `direction-b`, `direction-c`.
- Skill folders are **exactly** `impeccable`, `design-taste-frontend`, `hallmark`.
- Each design's entry file is **exactly** `index.html`. The dashboard derives every path from
  this convention — filenames must match or the preview 404s.

## Generation Workflow

1. **Restate the brief** in one line and pick a `run-slug`.
2. **Invent 3 distinct design directions.** They must be genuinely different *concepts* — not
   palette swaps. Vary layout system, typographic voice, mood, and structure. For each, note a
   short `name` and one-sentence `summary`. Example set:
   - Direction A — "Editorial Minimal": generous whitespace, serif display, calm.
   - Direction B — "Kinetic Bold": high-contrast, oversized type, motion-forward.
   - Direction C — "Warm Organic": soft shapes, textured background, friendly.
3. **For each direction, produce 3 versions — one per skill.** All three interpret the *same*
   direction brief; the skill shapes *how*:
   - `impeccable` → invoke the **impeccable** skill. Priorities: usability, hierarchy,
     accessibility, restraint. The dependable, production-ready take.
   - `design-taste-frontend` → invoke the **design-taste-frontend** skill. Priorities:
     distinctive but tasteful; real design-system thinking; not templated.
   - `hallmark` → invoke the **hallmark** skill by name. Priorities: novel, anti-slop, a
     signature idea; the boldest take.
   Pass each skill the same context: the overall prompt **and** the specific direction brief.
4. **Write each result** to its `index.html` at the contract path.
5. **Register the run** by appending to `.design-lab/generated/manifest.json` (schema below).
   Newest run first in the `runs` array is nice but not required.
6. **Report back**: give the run slug and tell the user to reload the dashboard
   (`npx design-lab` if it isn't running).

## Output format for generated sites (default: lightweight)

Unless the user explicitly asks for a framework, each `index.html` must be a **single,
self-contained file**: HTML + inline `<style>` + inline `<script>`. No build step, no external
requests (no CDN CSS/JS, no remote fonts or images — use system font stacks, inline SVG, CSS
gradients, or `data:` URIs). This keeps previews instant and portable, and lets them render
inside the dashboard's iframes.

### Color token contract (required — the editor depends on it)

The dashboard has a live color editor that retunes a design and writes the result back into its
file. It finds what's editable by reading the custom properties declared on `:root`. So **every
color must come from a named token on `:root`** — including gradient stops,
`-webkit-text-stroke`, and box-shadow tints. A hardcoded hex buried in a rule is invisible to
the editor and cannot be retuned.

Use these exact names so the editor shows meaningful labels:

| Token | Role |
| --- | --- |
| `--color-background` | page background |
| `--color-surface` | cards, panels, raised areas |
| `--color-text` | primary text |
| `--color-text-muted` | secondary text |
| `--color-primary` | main brand / accent |
| `--color-secondary` | supporting accent |
| `--color-border` | hairlines, dividers |

Required: `--color-background`, `--color-text`, `--color-text-muted`, `--color-primary`.
The rest are optional. Extra colors are fine — name them `--color-<meaning>`
(e.g. `--color-accent-warm`), never `--c1` or `--brand2`; the editor turns the name into the
label the user reads. Fonts should use `--font-heading` / `--font-body`.

Requirements for every site — these are what the dashboard showcases, so they must actually work:

- **Interactive, not static**: real hover states, at least one meaningful CSS/JS animation
  (entrance, scroll-reveal, or micro-interaction), and working scroll.
- **Responsive**: must hold up from 390px to desktop. The dashboard's fullscreen view has
  Mobile / Tablet / Desktop width toggles — test all three mentally.
- **Theme**: light or dark is fine per design; just make it intentional.
- **Self-contained**: no `fetch`/XHR to other origins, nothing that needs a server.

If the user asks for another stack (React, multi-file, etc.), honor it, but still land a runnable
`index.html` at the contract path (e.g. a built bundle) so the preview works.

## manifest.json schema

The dashboard needs only structure + labels; it derives file paths by convention.

```json
{
  "runs": [
    {
      "slug": "2026-07-24-running-shoe",
      "title": "Running-shoe brand landing page",
      "prompt": "Landing page for a premium running-shoe startup …",
      "createdAt": "2026-07-24",
      "directions": [
        { "id": "direction-a", "name": "Editorial Minimal", "summary": "Calm, serif, generous whitespace." },
        { "id": "direction-b", "name": "Kinetic Bold",      "summary": "High-contrast, oversized type, motion-forward." },
        { "id": "direction-c", "name": "Warm Organic",      "summary": "Soft shapes, textured, friendly." }
      ]
    }
  ]
}
```

Rules: `directions` must have exactly 3 entries with ids `direction-a/-b/-c`. `createdAt` is
shown in the dashboard's run picker, so always set it. Do **not** list skills or paths — the
dashboard knows the 3 skills and builds paths by convention.

## Iterating on a design

The user can retune any design's colors in the dashboard; **Save** rewrites that design's
`index.html` in place (appending a `<style id="dl-overrides">` block, with the pristine original
kept at `index.base.html`). If asked to iterate on a design, read the current `index.html` — it
already contains their edits.

## Apply to Project

When the user clicks **Apply to Project** in the dashboard, a brief is written to
`.design-lab/APPLY.md` (and copied to `.design-lab/applied/<run>__<direction>__<skill>.md`).
The user will then ask you to apply it.

At that point — and **only** then — you modify the real codebase:

1. Read `.design-lab/APPLY.md` and the referenced preview file in full.
2. Detect the project's existing styling system and **adopt it**. Do not paste the preview's raw
   HTML in, and do not introduce a competing styling approach.
3. Port the *design language* — palette, type treatment, spacing rhythm, component shapes,
   motion — onto the project's real components. Map the palette onto existing theme variables.
4. Preserve all functionality, routes, props, state, and tests. This is a restyle, not a rewrite.
5. Preserve accessibility: contrast, focus states, semantics, reduced motion.
6. Never modify anything inside `.design-lab/` when applying — it is scratch space.
7. Report every file you changed and why.

If applying would require large structural refactors, stop and describe the trade-offs first.
