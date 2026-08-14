#!/usr/bin/env node
/* npx skillslab — set up .skillslab in the current project and open the dashboard. */

const { execFile } = require("child_process");
const path = require("path");
const fs = require("fs");
const { init, findProjectRoot, unlinkAll } = require("../lib/scaffold");
const { createServer } = require("../lib/server");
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
  ${C.bold("skillslab")} ${C.dim("v" + pkg.version)}
  Compare AI-generated web designs inside any Claude Code or Codex project.

  ${C.bold("Usage")}
    npx skillslab              set up .skillslab if needed, then open the dashboard
    npx skillslab init         set up only, don't start the server
    npx skillslab uninstall    remove the CLAUDE.md and AGENTS.md hooks (keeps your designs)

  Skills and directions are set from the dashboard's Settings button, not the CLI.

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
    ? `\n  ${C.green("✓")} Removed the Skillslab block from ${touched.map((n) => C.cyan(n)).join(" and ")}.\n    Your ${C.cyan(".skillslab/")} directory and designs were left untouched.\n`
    : `\n  ${C.dim("Nothing to remove — no Skillslab block found in CLAUDE.md or AGENTS.md.")}\n`);
  process.exit(0);
}

const setup = init(process.cwd());

console.log(`\n  ${C.bold("Skillslab")} ${C.dim("v" + pkg.version)}  ${C.dim("·")}  ${C.cyan(setup.name)}`);
if (setup.fresh) {
  console.log(`
  ${C.green("✓")} Created ${C.cyan(".skillslab/")} ${C.dim("(your designs live here)")}
  ${C.green("✓")} Wrote ${C.cyan(".skillslab/CLAUDE.md")} ${C.dim("and")} ${C.cyan("AGENTS.md")} ${C.dim("— the design workflow, for either agent")}`);
} else {
  console.log(`  ${C.dim("✓ .skillslab/ already set up")}`);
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
  console.log(`\n  Run ${C.bold("npx skillslab")} to open the dashboard.\n`);
  process.exit(0);
}

const port = Number(valueOf("--port", process.env.PORT || 4321));
const server = createServer({
  dataDir: setup.dataDir, projectName: setup.name, projectRoot: setup.root,
  needsOnboarding: setup.needsOnboarding,
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`\n  ${C.yellow("!")} Port ${port} is in use. Try: ${C.bold(`npx skillslab --port ${port + 1}`)}\n`);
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
    : `  ${C.dim("No designs yet. In Claude Code or Codex, just ask:")}\n     ${C.bold('"landing page for a running-shoe brand"')}\n  ${C.dim("It generates 9 variations into .skillslab/ — then reload the dashboard.")}`);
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
