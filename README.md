# Design Lab

Get 9 working versions of a design before you commit to one.

Ask Claude Code for a landing page and you normally get one attempt. Design Lab makes it build
3 distinct directions, each rendered 3 different ways, so you get 9 real variations to compare.
Pick a favorite, then apply only that one to your actual project.

## Install

```bash
npx design-lab
```

Run this inside a project you're using with Claude Code. It sets up automatically and opens a
dashboard at `http://localhost:4321`. Running it again just reopens the dashboard.

## How it works

1. Ask Claude Code for a design, same as usual: "landing page for my running-shoe brand."
2. Claude generates 9 versions into a `.design-lab/` folder instead of touching your project.
3. You compare them in the dashboard. They're live pages, not screenshots, so hover states,
   animations, and scrolling all work. You can resize the preview to check mobile and desktop.
4. Recolor any version directly in the browser if you want, using the color editor.
5. Pick one and click Apply to Project. It asks two things: what to take from the design
   (everything by default, or just colors and typography, or any mix), and where to put it.
   The "where" is a plain text box, so "the pricing page" is a valid answer. Leave it blank to
   apply across the whole project. This writes a plan for Claude, it still doesn't touch your code.
6. Tell Claude Code to apply that plan. This is the only step that changes your real project.
   Claude matches your existing styling setup rather than dropping in raw code, and it lists the
   files it intends to change before editing anything.

If the project has no UI yet, Apply builds the design instead of restyling, and skips both
questions.

## Choosing skills

By default each direction is built three ways, using the `impeccable`, `design-taste-frontend`,
and `hallmark` skills. Change that with the Skills button in the dashboard, or from the terminal:

```bash
npx design-lab                                 # default skills (Impeccable, Taste, Hallmark)
npx design-lab skills                          # show current
npx design-lab skills impeccable hallmark      # just two
npx design-lab skills impeccable none          # "none" = no skill, plain Claude, good as a baseline
npx design-lab skills frontend-design my-skill # any skill installed in your Claude Code
```

Pick 1 to 6. The dashboard lays out a column per skill. Changing this affects your next design
request; runs you already generated keep the skills they were built with.

## Where things live

Everything sits in `.design-lab/` inside your project, separate from your actual code. Delete it
or gitignore it whenever you want. The one other thing Design Lab touches is your project's
`CLAUDE.md`, where it adds two lines so Claude Code follows this workflow. Remove that with:

```bash
npx design-lab uninstall
```

## Commands

```bash
npx design-lab              # set up if needed, open the dashboard
npx design-lab skills       # show or change which skills are used
npx design-lab --port 5000  # use a different port instead of 4321
npx design-lab --no-open    # skip opening the browser
npx design-lab uninstall    # remove the CLAUDE.md hook, keep your designs
```

## Requirements

- Node.js 18+
- Claude Code, with whichever skills you configure installed. The defaults are `impeccable`,
  `design-taste-frontend`, and `hallmark`.

## License

MPL-2.0
