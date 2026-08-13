# Signlab

Compare your AI's designs based on what skills it uses.

Ask Claude Code or Codex for a landing page and you normally get one attempt. Signlab makes it
build different designs based on different skills to find the best design.
Pick a favorite, then apply only that one to your actual project.

Works with either agent out of the box — Signlab writes both `CLAUDE.md` and `AGENTS.md` and
keeps them in sync, so whichever one you're driving a session with just follows the workflow.
Nothing to configure.

## Install

```bash
npx signlab
```

Run this inside a project you're using with Claude Code or Codex. It sets up automatically and
opens a dashboard at `http://localhost:4321`. Running it again just reopens the dashboard.

## How it works

1. **Ask your agent for a design**, same as usual: "landing page for my running-shoe brand."
   It generates 9 versions into a `.signlab/` folder instead of touching your project.
2. **Watch them arrive.** The grid appears right away and each version fills in as it's built,
   so you can start looking while the rest are still going.
3. **Compare them.** They're live pages, not screenshots, so hover states, animations, and
   scrolling all work. You can resize the preview to check mobile and desktop, and recolor any
   version in the browser with the color editor.
4. **Click the one you like, then Use this design.** A popup confirms the pick and reminds you
   what to say next. Nothing to copy, nothing to paste.
5. **Tell it what to do with it**, in your own words: "apply this to the pricing page",
   "make it denser", "try it dark". It knows which design you mean.

Applying is the only step that changes your real project. It asks what to take from the
design and where to put it, matches your existing styling setup rather than dropping in raw code,
and lists the files it intends to change before editing anything.

If the project has no UI yet, it builds the design instead of restyling, and skips the
questions.

> [!NOTE]  
> If your prompt is too specific, don't except much difference between the results.

## Choosing skills

By default each direction is built three ways, using the `impeccable`, `design-taste-frontend`,
and `hallmark` skills. Change that with the Skills button in the dashboard, or from the terminal:

```bash
npx signlab                                 # default skills (Impeccable, Taste, Hallmark)
npx signlab skills                          # show current
npx signlab skills impeccable hallmark      # just two
npx signlab skills impeccable none          # "none" = no skill, plain agent, good as a baseline
npx signlab skills frontend-design my-skill # any skill installed in Claude Code or Codex
```

Pick 1 to 6. The dashboard lays out a column per skill. Changing this affects your next design
request; runs you already generated keep the skills they were built with.

The same panel sets how many directions to invent (1 to 6) and whether to use subagents. Subagents
are on by default: one per skill, each building every direction for its own skill, so the skills
never see each other's work.

The first time you run Signlab on a new machine, it opens straight to this picker instead of
an empty dashboard — pick your skills and direction count once, and every project after that
starts from the same choice. Change it per-project anytime from the Settings button.

## Where things live

Everything sits in `.signlab/` inside your project, separate from your actual code. Delete it
or gitignore it whenever you want. Signlab also saves the choice you make on first run to
`~/.signlab/config.json`, outside any project — that's what lets a new project pick up your
defaults automatically instead of asking again. The Settings button only ever updates the
project you're currently in.

The other thing Signlab touches inside your project is its `CLAUDE.md` and `AGENTS.md`, where
it adds a couple of lines to each so Claude Code and Codex both follow this workflow. Edit either
file yourself and Signlab leaves your changes alone from then on — it only ever refreshes its
own, unedited copy. Remove both hooks with:

```bash
npx signlab uninstall
```

## Commands

```bash
npx signlab              # set up if needed, open the dashboard
npx signlab skills       # show or change which skills are used
npx signlab --port 5000  # use a different port instead of 4321
npx signlab --no-open    # skip opening the browser
npx signlab uninstall    # remove the CLAUDE.md and AGENTS.md hooks, keep your designs
```

## FAQ

**All designs look the same.** Your prompt was probably too specific. Give it an idea without giving too much detail. Open the *Subagent prompt* toggle to check whether it over-planned it.

**Two designs in the same row look like different ideas.** Each subagent decides what the design should look like, so there may be deviations, or it might just be different skills causing very different designs.

**Do subagents cost a lot?** One per skill, not one per design, so the number of subagents is equal to the number of skills you use. You can toggle it off in the dashboard, but that causes the agent to have the context of outputs by different skills, which may lead to a less controlled comparison/less differences.

**How does it know to start a new run?** Every request is a new run in its own folder. Recoloring edits in place and
keeps the original as `index.base.html`.

**Can I apply to just one page?** Yes, just say so: "apply this to the pricing page". It
works out which files that means. Say nothing and it asks.

**Why did it ask me to pick skills before I'd even asked for a design?** That only happens once
per machine. Your choice is saved to `~/.signlab/config.json`, and every project after that
inherits it automatically — you won't see it again unless you delete that file.

## Supported coding agents

| | Claude Code | Codex |
|---|---|---|
| Root file | `CLAUDE.md` | `AGENTS.md` |
| Skills | `.claude/skills/` | `.codex/skills/` |
| Subagents | Task tool | `spawn_agent` |

Signlab detects neither one — it writes and maintains both root files unconditionally, so whichever
agent you're actually driving a session with just follows the workflow already sitting in the
project. Both get the same design-comparison instructions and the same subagent-per-skill build
strategy; nothing about the workflow changes based on which one reads it.

## Requirements

- Node.js 18+
- Claude Code and/or Codex, with whichever skills you configure installed (in `.claude/skills/`
  or `.codex/skills/`, project or global). The defaults are `impeccable`, `design-taste-frontend`,
  and `hallmark`.

## License

MPL-2.0
