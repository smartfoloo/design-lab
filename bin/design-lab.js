#!/usr/bin/env node
/* npx design-lab — set up .design-lab in the current project and open the dashboard. */

const { execFile } = require("child_process");
const path = require("path");
const fs = require("fs");
const { init, findProjectRoot, unlinkClaudeMd } = require("../lib/scaffold");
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
  ${C.bold("design-lab")} ${C.dim("v" + pkg.version)}
  Compare AI-generated web designs inside any Claude Code project.

  ${C.bold("Usage")}
    npx design-lab              set up .design-lab if needed, then open the dashboard
    npx design-lab init         set up only, don't start the server
    npx design-lab uninstall    remove the CLAUDE.md hook (keeps your designs)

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
  const removed = unlinkClaudeMd(root);
  console.log(removed
    ? `\n  ${C.green("✓")} Removed the Design Lab block from ${C.cyan("CLAUDE.md")}.\n    Your ${C.cyan(".design-lab/")} directory and designs were left untouched.\n`
    : `\n  ${C.dim("Nothing to remove — no Design Lab block found in CLAUDE.md.")}\n`);
  process.exit(0);
}

const setup = init(process.cwd());

console.log(`\n  ${C.bold("Design Lab")} ${C.dim("v" + pkg.version)}  ${C.dim("·")}  ${C.cyan(setup.name)}`);
if (setup.fresh) {
  console.log(`
  ${C.green("✓")} Created ${C.cyan(".design-lab/")} ${C.dim("(generated, history, applied)")}
  ${C.green("✓")} Wrote ${C.cyan(".design-lab/CLAUDE.md")} ${C.dim("— the design workflow")}`);
} else {
  console.log(`  ${C.dim("✓ .design-lab/ already set up")}`);
}
if (setup.link.changed) {
  console.log(`  ${C.green("✓")} ${setup.link.created ? "Created" : "Updated"} ${C.cyan("CLAUDE.md")} ${C.dim("— imports the workflow so Claude Code follows it")}`);
} else {
  console.log(`  ${C.dim("✓ CLAUDE.md already linked")}`);
}

if (cmd === "init") {
  console.log(`\n  Run ${C.bold("npx design-lab")} to open the dashboard.\n`);
  process.exit(0);
}

const port = Number(valueOf("--port", process.env.PORT || 4321));
const server = createServer({ dataDir: setup.dataDir, projectName: setup.name, projectRoot: setup.root });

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
    : `  ${C.dim("No designs yet. In Claude Code, just ask:")}\n     ${C.bold('"landing page for a running-shoe brand"')}\n  ${C.dim("Claude generates 9 variations into .design-lab/ — then reload the dashboard.")}`);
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
