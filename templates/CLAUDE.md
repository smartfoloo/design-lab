# Design Lab — design generation workflow for {{PROJECT}}

This project has Design Lab installed. When the user asks for **any web design, page, UI
concept, redesign, or visual direction**, follow this workflow instead of writing a design
straight into the codebase.

Everything you generate is a **preview**, written only inside `.design-lab/`. **Never modify the
user's actual source code during generation.** The codebase is only touched later, when the user
picks a winner and hits *Apply to Project* (see the last section).

## The command

Given a design prompt (e.g. "landing page for a running-shoe brand"), generate the configured
number of distinct design directions (see below), and build each one with every skill configured
below. Then register the run so the dashboard picks it up. Do not ask which skills or how many
directions to use — read the configuration below.

## Configured skills

<!-- design-lab:skills:start -->
<!-- design-lab:skills:end -->

## Directory contract (do not deviate)

```
.design-lab/
  generated/
    manifest.json                       ← the dashboard reads ONLY this
    <run-slug>/
      prompt.txt                        ← the raw prompt, for reference
      prompts/subagent.md               ← the verbatim subagent prompt (shared by every column)
      <direction-id>/                   ← direction-a, direction-b, … (see Configured skills)
        <skill-id>/index.html           ← one self-contained site per configured skill
```

- `run-slug`: `YYYY-MM-DD-short-kebab-topic` (e.g. `2026-07-24-running-shoe`). Keep it unique;
  if today's slug exists, append `-2`, `-3`, …
- Direction ids are **exactly** the ones listed in *Configured skills* above (e.g. `direction-a`,
  `direction-b`, …) — one per configured direction, no more, no fewer.
- Skill folder names are **exactly** the ids listed in *Configured skills* above.
- Each design's entry file is **exactly** `index.html`. The dashboard derives every path from
  this convention — filenames must match or the preview 404s.

## Generation Workflow

1. **Restate the request** in one line and pick a `run-slug`.
2. **Invent the configured number of distinct design directions** (see *Configured skills*
   above for the count and exact ids). They must be genuinely different *concepts* — not
   palette swaps. Each one is a short `name` and a one-sentence `summary`, and that is the
   whole direction (see *Writing a direction* below). Example set (shown here for 3):
   - Direction A — "Quiet Passbook": reads like the digital evolution of a paper passbook. Not a fintech dashboard.
   - Direction B — "Kinetic Bold": the energy of a race-day timing board. Not a corporate deck.
   - Direction C — "Warm Organic": the feel of a handwritten recipe card. Not a wellness startup.
3. **For each direction, produce one version per configured skill** (see *Configured skills*
   above). Every version gets the same direction line and decides for itself what it means.
4. **Write each result** to its `index.html` at the contract path.
5. **Register the run** by appending to `.design-lab/generated/manifest.json` (schema below).
   Newest run first in the `runs` array is nice but not required.
6. **Report back**: give the run slug and tell the user to reload the dashboard
   (`npx design-lab` if it isn't running).

## Writing a direction

A direction is **two lines, not a document**: an anchor and an anti-reference. That is all you
write. The subagent building it decides everything else.

- **Anchor** — name a concrete thing the design should feel like. A real object, artifact, or
  place. "Reads like the digital evolution of a paper passbook." An anchor survives being
  interpreted by three different agents; an adjective pile ("formal, restrained, trustworthy")
  does not, because it does not point at anything.
- **Anti-reference** — what this is deliberately *not*, in a few words. "Not a fintech dashboard."
  This is the cheapest line you can write and usually the most useful, because it rules out a
  whole region of interpretation at once.

Both go in the direction's `name` and `summary` in `manifest.json`. There is no separate brief
file.

**Do not write structure.** No section lists, no reading order, no component choices, no "actions
as text rows rather than icon tiles", no type or layout or motion decisions. Those belong to the
skill, and the moment you write them down every skill produces the same screen.

**Do not restate the user's constraints in the direction.** Anything they specified — required
sections, language, platform, audience — applies to every cell in the grid, so it goes in the
shared subagent prompt instead. Directions carry only what makes A different from B.

Different subagents will interpret the same direction differently. That is expected and fine.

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
      "skills": [
        { "id": "impeccable", "label": "Impeccable" },
        { "id": "design-taste-frontend", "label": "Taste" },
        { "id": "hallmark", "label": "Hallmark" }
      ],
      "directions": [
        { "id": "direction-a", "name": "Quiet Passbook", "summary": "The digital evolution of a paper passbook. Not a fintech dashboard." },
        { "id": "direction-b", "name": "Kinetic Bold",   "summary": "The energy of a race-day timing board. Not a corporate deck." },
        { "id": "direction-c", "name": "Warm Organic",   "summary": "The feel of a handwritten recipe card. Not a wellness startup." }
      ]
    }
  ]
}
```

Rules: `directions` must have exactly as many entries as configured above (see *Configured
skills*), with ids matching that list exactly (`direction-a`, `direction-b`, …). `createdAt` is
shown in the dashboard's run picker, so always set it. `summary` is the direction itself, not a
label for it — anchor plus anti-reference, one sentence (see *Writing a direction*). `skills` must list the skills this run was
actually built with, using the ids from *Configured skills* — the dashboard reads it to lay out
columns, so a run stays viewable even after the configuration changes. Do **not** list file
paths; the dashboard builds those by convention.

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
2. Obey the brief's **Scope** section literally (see below).
3. Detect the project's existing styling system and **adopt it**. Do not paste the preview's raw
   HTML in, and do not introduce a competing styling approach.
4. Port the *design language* — palette, type treatment, spacing rhythm, component shapes,
   motion — onto the project's real components. Map the palette onto existing theme variables.
5. Preserve all functionality, routes, props, state, and tests. This is a restyle, not a rewrite.
6. Preserve accessibility: contrast, focus states, semantics, reduced motion.
7. Never modify anything inside `.design-lab/` when applying — it is scratch space.
8. Report every file you changed and why.

If applying would require large structural refactors, stop and describe the trade-offs first.

### Scope: what to apply, and where

The brief carries two things the user chose. Both are binding.

- **Apply** — which aspects to port, from: Colors, Typography, Spacing & shape, Motion, Layout.
  Anything listed under **Leave alone** is out of bounds. Do not change it even where the preview
  clearly differs, and do not mention it as a missed opportunity unless the user asks.
- **Where** — the part of the project to change. It is written the way the user thinks about it
  ("the pricing page"), *not* as a file path. **Resolve it to files yourself** by inspecting the
  project. Never ask the user for a path. If it stays genuinely ambiguous after looking, name your
  best guess and the alternatives in the plan step rather than blocking on a question.

**When the brief requires a plan first**, list the files you intend to change with a one-line
reason each, and wait for confirmation before editing anything. This is required whenever the
scope reaches into markup (Spacing & shape, Motion, or Layout) on a project that already has UI.

### Applying without the dashboard

If the user asks you to apply a design and `.design-lab/APPLY.md` has no Scope section, or they
name a design directly in chat, ask for the same two things with `AskUserQuestion` before
touching any code:

1. **What should Claude apply?** Options: Full design (default), Colors and typography only,
   Colors only, Let me describe it.
2. **Where should Claude apply this?** Only ask this when the chosen aspects reach into markup.
   Offer the whole project as the default, and let them describe a target in their own words.

Then proceed exactly as above, including the plan step.

### If the project has no UI yet

When the project has no components or pages to restyle, the brief switches to scaffold mode: you
are building the design rather than porting it. Create the files, set the palette up as real
design tokens in a theme file instead of literal colors in components, and skip the plan step —
there is nothing to overwrite.
