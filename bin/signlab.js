#!/usr/bin/env node
/* npx design-lab — set up .design-lab in the current project and open the dashboard. */

const { execFile } = require("child_process");
const path = require("path");
const fs = require("fs");
const { init, findProjectRoot, unlinkAll } = require("../lib/scaffold");
const { createServer } = require("../lib/server");
const skills = require("../lib/skills");
const pkg = require("../package.json");

const C = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
};

const argv = process.argv.slice(2);
const flag = (...names) => names.some((n) => argv.includes(n));
const valueOf = (name, fallback) => {
  const i = argv.indexOf(name);
  return i > -1 && argv[i + 1] ? argv[i + 1] : fallback;
};
const cmd = argv.find((a) => !a.startsWith("-"));

if (flag("-h", "--help")) {
  console.log(`
  ${C.bold("design-lab")} ${C.dim("v" + pkg.version)}
  Compare AI-generated web designs inside any Claude Code or Codex project.

  ${C.bold("Usage")}
    npx design-lab              set up .design-lab if needed, then open the dashboard
    npx design-lab init         set up only, don't start the server
    npx design-lab skills       show which skills each design run uses
    npx design-lab skills a b   set them (any skill name, or "none" for no skill)
    npx design-lab skills a b --directions 4   set skills and direction count together
    npx design-lab directions   show how many distinct directions each run generates
    npx design-lab directions 4   set it (1-6)
    npx design-lab uninstall    remove the CLAUDE.md and AGENTS.md hooks (keeps your designs)

  ${C.bold("Options")}
    --port <n>    port to serve on (default 4321)
    --no-open     don't open the browser
    -h, --help    show this
    -v, --version show version
`);
  process.exit(0);
}
if (flag("-v", "--version")) { console.log(pkg.version); process.exit(0); }

if (cmd === "uninstall") {
  const root = findProjectRoot(process.cwd());
  const removed = unlinkAll(root);
  const names = { claude: "CLAUDE.md", codex: "AGENTS.md" };
  const touched = Object.keys(removed).filter((k) => removed[k]).map((k) => names[k]);
  console.log(touched.length
    ? `\n  ${C.green("✓")} Removed the Design Lab block from ${touched.map((n) => C.cyan(n)).join(" and ")}.\n    Your ${C.cyan(".design-lab/")} directory and designs were left untouched.\n`
    : `\n  ${C.dim("Nothing to remove — no Design Lab block found in CLAUDE.md or AGENTS.md.")}\n`);
  process.exit(0);
}

if (cmd === "skills") {
  const setup = init(process.cwd());
  const dirArg = valueOf("--directions");
  const picked = argv.filter((a, i) => !a.startsWith("-") && a !== "skills" && argv[i - 1] !== "--directions");

  let dirCount = null;
  if (dirArg != null) {
    const n = Number(dirArg);
    if (!Number.isInteger(n) || n < 1 || n > skills.MAX_DIRECTIONS) {
      console.error(`\n  ${C.yellow("!")} --directions must be a whole number from 1 to ${skills.MAX_DIRECTIONS}.\n`);
      process.exit(1);
    }
    dirCount = skills.writeDirections(setup.dataDir, n);
  }

  const active = picked.length ? skills.writeSkills(setup.dataDir, picked) : setup.skills;

  console.log(`\n  ${C.bold("Skills")} ${C.dim("· each design direction is built once per entry")}\n`);
  active.forEach((s) => {
    const note = s.skill === null ? C.dim("no skill invoked") : C.dim(s.skill);
    console.log(`    ${C.green("●")} ${s.label.padEnd(18)} ${note}`);
  });
  if (dirCount != null) console.log(`\n  ${C.bold("Directions")} ${C.dim("· distinct design concepts per request")}\n\n    ${C.green("●")} ${dirCount}`);
  if (picked.length || dirCount != null) {
    console.log(`\n  ${C.green("✓")} Saved to ${C.cyan(".design-lab/config.json")} and updated ${C.cyan(".design-lab/CLAUDE.md")} ${C.dim("+")} ${C.cyan("AGENTS.md")}`);
    console.log(`  ${C.dim("Applies to your next design request. Existing runs are unchanged.")}`);
  } else {
    console.log(`\n  ${C.dim("Change them:")} ${C.bold("npx design-lab skills impeccable hallmark none --directions 4")}`);
    console.log(`  ${C.dim("Or use the Skills button in the dashboard.")}`);
  }
  console.log(`\n  ${C.dim("Known:")} ${skills.PRESETS.map((p) => p.id).join(", ")}`);
  console.log(`  ${C.dim("Any other skill installed in Claude Code or Codex also works — just name it.")}\n`);
  process.exit(0);
}

if (cmd === "directions") {
  const setup = init(process.cwd());
  const arg = argv.find((a) => !a.startsWith("-") && a !== "directions");

  if (arg != null) {
    const n = Number(arg);
    if (!Number.isInteger(n) || n < 1 || n > skills.MAX_DIRECTIONS) {
      console.error(`\n  ${C.yellow("!")} directions must be a whole number from 1 to ${skills.MAX_DIRECTIONS}.\n`);
      process.exit(1);
    }
    const saved = skills.writeDirections(setup.dataDir, n);
    console.log(`\n  ${C.bold("Directions")} ${C.dim("· distinct design concepts invented per request")}\n`);
    console.log(`    ${C.green("●")} ${saved}`);
    console.log(`\n  ${C.green("✓")} Saved to ${C.cyan(".design-lab/config.json")} and updated ${C.cyan(".design-lab/CLAUDE.md")} ${C.dim("+")} ${C.cyan("AGENTS.md")}`);
    console.log(`  ${C.dim("Applies to your next design request. Existing runs are unchanged.")}\n`);
  } else {
    const current = skills.readDirections(setup.dataDir);
    console.log(`\n  ${C.bold("Directions")} ${C.dim("· distinct design concepts invented per request")}\n`);
    console.log(`    ${C.green("●")} ${current}`);
    console.log(`\n  ${C.dim("Change it:")} ${C.bold("npx design-lab directions 4")} ${C.dim(`(range 1-${skills.MAX_DIRECTIONS})`)}`);
    console.log(`  ${C.dim("Or use the Skills button in the dashboard.")}\n`);
  }
  process.exit(0);
}

const setup = init(process.cwd());

console.log(`\n  ${C.bold("Design Lab")} ${C.dim("v" + pkg.version)}  ${C.dim("·")}  ${C.cyan(setup.name)}`);
if (setup.fresh) {
  console.log(`
  ${C.green("✓")} Created ${C.cyan(".design-lab/")} ${C.dim("(your designs live here)")}
  ${C.green("✓")} Wrote ${C.cyan(".design-lab/CLAUDE.md")} ${C.dim("and")} ${C.cyan("AGENTS.md")} ${C.dim("— the design workflow, for either agent")}`);
} else {
  console.log(`  ${C.dim("✓ .design-lab/ already set up")}`);
}
const AGENT_NAME = { claude: "Claude Code", codex: "Codex" };
const ROOT_FILE = { claude: "CLAUDE.md", codex: "AGENTS.md" };
for (const key of Object.keys(setup.link)) {
  const l = setup.link[key];
  console.log(l.changed
    ? `  ${C.green("✓")} ${l.created ? "Created" : "Updated"} ${C.cyan(ROOT_FILE[key])} ${C.dim(`— points ${AGENT_NAME[key]} at the workflow`)}`
    : `  ${C.dim(`✓ ${ROOT_FILE[key]} already linked`)}`);
}
if (setup.needsOnboarding && cmd !== "init") {
  console.log(`  ${C.dim("First time on this machine — the dashboard will ask you to pick defaults.")}`);
}

if (cmd === "init") {
  console.log(`\n  Run ${C.bold("npx design-lab")} to open the dashboard.\n`);
  process.exit(0);
}

const port = Number(valueOf("--port", process.env.PORT || 4321));
const server = createServer({
  dataDir: setup.dataDir, projectName: setup.name, projectRoot: setup.root,
  needsOnboarding: setup.needsOnboarding,
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`\n  ${C.yellow("!")} Port ${port} is in use. Try: ${C.bold(`npx design-lab --port ${port + 1}`)}\n`);
    process.exit(1);
  }
  throw err;
});

server.listen(port, "127.0.0.1", () => {
  const url = `http://localhost:${port}`;
  const hasRuns = (() => {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(setup.dataDir, "generated", "manifest.json"), "utf8"));
      return (m.runs || []).length;
    } catch { return 0; }
  })();

  console.log(`\n  ${C.bold("→")} ${C.cyan(url)}\n`);
  console.log(hasRuns
    ? `  ${C.dim(`${hasRuns} run${hasRuns > 1 ? "s" : ""} ready to compare.`)}`
    : `  ${C.dim("No designs yet. In Claude Code or Codex, just ask:")}\n     ${C.bold('"landing page for a running-shoe brand"')}\n  ${C.dim("It generates 9 variations into .design-lab/ — then reload the dashboard.")}`);
  console.log(`\n  ${C.dim("Ctrl+C to stop")}\n`);

  if (!flag("--no-open")) open(url);
});

function open(url) {
  const cmds = process.platform === "darwin" ? ["open", [url]]
    : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]]
    : ["xdg-open", [url]];
  execFile(cmds[0], cmds[1], () => {});
}

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => { server.close(); process.exit(0); });
}
