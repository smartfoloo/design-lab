/* Idempotent project setup: create .skillslab/ and hook it into whichever
   coding agent the user runs — Claude Code (CLAUDE.md) and Codex (AGENTS.md)
   both get a workflow file, since either one might be what's actually invoked
   in a given session. */

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const skills = require("./skills");

const DIR = ".skillslab";
/* One config outside any project, so a choice made once follows every project
   on this machine instead of being re-asked per install. */
const globalDataDir = () => path.join(os.homedir(), DIR);
const START = "<!-- skillslab:start -->";
const END = "<!-- skillslab:end -->";

/* Per-agent instructions file. `block` is what gets inserted at the project
   root to point that agent at the real workflow in .skillslab/ — Claude Code
   supports a single-line @import that auto-inlines the target file, so its
   block is just that; Codex has no equivalent import syntax (confirmed
   against its docs), so its block is a plain-English instruction to go read
   the file, which any agent capable of using a Read tool can follow. */
const DOCS = {
  claude: {
    rootFile: "CLAUDE.md",
    stamp: ".workflow",
    template: "CLAUDE.md",
    block: `${START}\n@.skillslab/CLAUDE.md\n${END}`,
  },
  codex: {
    rootFile: "AGENTS.md",
    stamp: ".workflow-codex",
    template: "AGENTS.md",
    block: `${START}\nThis project uses Skillslab for AI-generated design comparisons. Before handling any\nrequest about designs, UI, or visual direction, read and follow \`.skillslab/AGENTS.md\` in full.\n${END}`,
  },
};

const hash = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 32);
const readStamp = (f) => { try { return fs.readFileSync(f, "utf8").trim(); } catch { return null; } };

/* Walk up looking for a project marker so running from a subdirectory still works. */
function findProjectRoot(from) {
  let dir = path.resolve(from);
  while (true) {
    for (const marker of [DIR, ".git", "package.json"]) {
      if (fs.existsSync(path.join(dir, marker))) return dir;
    }
    const up = path.dirname(dir);
    if (up === dir) return path.resolve(from);
    dir = up;
  }
}

function projectName(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    if (pkg.name) return pkg.name;
  } catch {}
  return path.basename(root);
}

/* Add an agent's block to its root instructions file, creating the file if
   needed. Idempotent — a project that already has the block is left alone,
   so re-running never duplicates it. This is the one file outside
   .skillslab/ each agent touches, and it is reversible. */
function linkAgentFile(root, rootFile, block) {
  const file = path.join(root, rootFile);
  const exists = fs.existsSync(file);
  const current = exists ? fs.readFileSync(file, "utf8") : "";
  if (current.includes(START)) return { changed: false, created: false, file };
  const next = exists
    ? current.replace(/\s*$/, "\n\n") + block + "\n"
    : `# ${path.basename(root)}\n\n${block}\n`;
  fs.writeFileSync(file, next, "utf8");
  return { changed: true, created: !exists, file };
}

function unlinkAgentFile(root, rootFile) {
  const file = path.join(root, rootFile);
  if (!fs.existsSync(file)) return false;
  const current = fs.readFileSync(file, "utf8");
  if (!current.includes(START)) return false;
  const stripped = current.replace(new RegExp(`\\n*${START}[\\s\\S]*?${END}\\n*`), "\n").trim();
  if (stripped) fs.writeFileSync(file, stripped + "\n", "utf8");
  else fs.unlinkSync(file);
  return true;
}

/* Removes the Skillslab block from every agent's root file this project has.
   Returns which ones actually had something to remove. */
function unlinkAll(root) {
  const removed = {};
  for (const [key, d] of Object.entries(DOCS)) removed[key] = unlinkAgentFile(root, d.rootFile);
  return removed;
}

function init(cwd) {
  const root = findProjectRoot(cwd);
  const dataDir = path.join(root, DIR);
  const name = projectName(root);
  const fresh = !fs.existsSync(dataDir);

  fs.mkdirSync(path.join(dataDir, "generated"), { recursive: true });

  const manifest = path.join(dataDir, "generated", "manifest.json");
  if (!fs.existsSync(manifest)) fs.writeFileSync(manifest, JSON.stringify({ runs: [] }, null, 2) + "\n", "utf8");

  /* Each agent's workflow file belongs to the package, so newer versions should
     reach existing projects. Only refresh it while it still matches what we
     last wrote — once the user has edited it, their copy wins and we leave it
     alone. Every agent gets this treatment independently: editing CLAUDE.md
     doesn't freeze AGENTS.md and vice versa. */
  const files = {};
  for (const [key, d] of Object.entries(DOCS)) {
    const file = path.join(dataDir, d.rootFile);
    const stampFile = path.join(dataDir, d.stamp);
    if (!fs.existsSync(file) || readStamp(stampFile) === hash(fs.readFileSync(file, "utf8"))) {
      const tpl = fs.readFileSync(path.join(__dirname, "..", "templates", d.template), "utf8");
      fs.writeFileSync(file, tpl.replace(/\{\{PROJECT\}\}/g, name), "utf8");
    }
    files[key] = { file, stampFile };
  }

  /* A device-wide default, written once by the onboarding screen. A brand-new
     project inherits it instead of the package's hardcoded defaults, so the
     choice made on day one follows every project after it. If it doesn't
     exist yet, this machine has never been onboarded — the dashboard will
     show that screen, and completing it writes this file. */
  const gConfigFile = path.join(globalDataDir(), "config.json");
  let hasGlobalConfig = fs.existsSync(gConfigFile);

  const config = path.join(dataDir, "config.json");
  const hadProjectConfig = fs.existsSync(config);
  if (!hadProjectConfig) {
    const base = {
      project: name,
      createdAt: new Date().toISOString().slice(0, 10),
      version: require("../package.json").version,
    };
    let seeded = null;
    if (hasGlobalConfig) {
      try {
        const g = JSON.parse(fs.readFileSync(gConfigFile, "utf8"));
        seeded = {
          ...base,
          skills: skills.normalize(g.skills),
          directions: Number.isInteger(g.directions) ? g.directions : skills.DEFAULT_DIRECTIONS,
          subagents: typeof g.subagents === "boolean" ? g.subagents : skills.DEFAULT_SUBAGENTS,
        };
      } catch { /* corrupt global config — fall back to package defaults below */ }
    }
    fs.writeFileSync(config, JSON.stringify(seeded || {
      ...base,
      skills: skills.normalize(skills.DEFAULT_IDS),
      directions: skills.DEFAULT_DIRECTIONS,
      subagents: skills.DEFAULT_SUBAGENTS,
    }, null, 2) + "\n", "utf8");
  }

  /* A project that already has its own config got through onboarding at some point
     even if the global default is missing (deleted, or predates onboarding). Back it
     up from what this project already has, so it's not the only thing keeping later
     projects from being asked again. */
  if (!hasGlobalConfig && hadProjectConfig) {
    try {
      const projectConfig = JSON.parse(fs.readFileSync(config, "utf8"));
      fs.mkdirSync(globalDataDir(), { recursive: true });
      fs.writeFileSync(gConfigFile, JSON.stringify({
        skills: skills.normalize(projectConfig.skills),
        directions: Number.isInteger(projectConfig.directions) ? projectConfig.directions : skills.DEFAULT_DIRECTIONS,
        subagents: typeof projectConfig.subagents === "boolean" ? projectConfig.subagents : skills.DEFAULT_SUBAGENTS,
      }, null, 2) + "\n", "utf8");
      hasGlobalConfig = true;
    } catch { /* corrupt project config — leave global unset, onboarding will ask */ }
  }

  // Keep the skills + directions block in sync with config, in every workflow file, on every run.
  const active = skills.readSkills(dataDir);
  const activeDirections = skills.readDirections(dataDir);
  const activeSubagents = skills.readSubagents(dataDir);
  skills.applyToWorkflowFiles(dataDir, active, activeDirections, activeSubagents);
  // Record what we just wrote per file, so the next run can tell our copy from an edited one.
  for (const { file, stampFile } of Object.values(files)) {
    fs.writeFileSync(stampFile, hash(fs.readFileSync(file, "utf8")), "utf8");
  }

  const link = {};
  for (const [key, d] of Object.entries(DOCS)) link[key] = linkAgentFile(root, d.rootFile, d.block);

  return {
    root, dataDir, name, fresh, link,
    skills: active, directions: activeDirections, subagents: activeSubagents,
    needsOnboarding: !hasGlobalConfig && !hadProjectConfig,
  };
}

module.exports = { init, findProjectRoot, projectName, unlinkAll, DIR, DOCS, globalDataDir };
