/* Idempotent project setup: create .design-lab/ and hook it into Claude Code. */

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const skills = require("./skills");

const DIR = ".design-lab";
/* One config outside any project, so a choice made once follows every project
   on this machine instead of being re-asked per install. */
const globalDataDir = () => path.join(os.homedir(), DIR);
const STAMP = ".workflow";
const START = "<!-- design-lab:start -->";
const END = "<!-- design-lab:end -->";
const IMPORT_BLOCK = `${START}
@.design-lab/CLAUDE.md
${END}`;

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

/* Add the @import to the project's CLAUDE.md so Claude Code picks up the workflow.
   This is the one file outside .design-lab/ we touch, and it is reversible. */
function linkClaudeMd(root) {
  const file = path.join(root, "CLAUDE.md");
  const exists = fs.existsSync(file);
  const current = exists ? fs.readFileSync(file, "utf8") : "";
  if (current.includes(START)) return { changed: false, created: false, file };
  const next = exists
    ? current.replace(/\s*$/, "\n\n") + IMPORT_BLOCK + "\n"
    : `# ${path.basename(root)}\n\n${IMPORT_BLOCK}\n`;
  fs.writeFileSync(file, next, "utf8");
  return { changed: true, created: !exists, file };
}

function unlinkClaudeMd(root) {
  const file = path.join(root, "CLAUDE.md");
  if (!fs.existsSync(file)) return false;
  const current = fs.readFileSync(file, "utf8");
  if (!current.includes(START)) return false;
  const stripped = current.replace(new RegExp(`\\n*${START}[\\s\\S]*?${END}\\n*`), "\n").trim();
  if (stripped) fs.writeFileSync(file, stripped + "\n", "utf8");
  else fs.unlinkSync(file);
  return true;
}

function init(cwd) {
  const root = findProjectRoot(cwd);
  const dataDir = path.join(root, DIR);
  const name = projectName(root);
  const fresh = !fs.existsSync(dataDir);

  fs.mkdirSync(path.join(dataDir, "generated"), { recursive: true });

  const manifest = path.join(dataDir, "generated", "manifest.json");
  if (!fs.existsSync(manifest)) fs.writeFileSync(manifest, JSON.stringify({ runs: [] }, null, 2) + "\n", "utf8");

  /* The workflow file belongs to the package, so newer versions should reach existing
     projects. Only refresh it while it still matches what we last wrote — once the user
     has edited it, their copy wins and we leave it alone. */
  const claudeMd = path.join(dataDir, "CLAUDE.md");
  const stampFile = path.join(dataDir, STAMP);
  if (!fs.existsSync(claudeMd) || readStamp(stampFile) === hash(fs.readFileSync(claudeMd, "utf8"))) {
    const tpl = fs.readFileSync(path.join(__dirname, "..", "templates", "CLAUDE.md"), "utf8");
    fs.writeFileSync(claudeMd, tpl.replace(/\{\{PROJECT\}\}/g, name), "utf8");
  }

  /* A device-wide default, written once by the onboarding screen. A brand-new
     project inherits it instead of the package's hardcoded defaults, so the
     choice made on day one follows every project after it. If it doesn't
     exist yet, this machine has never been onboarded — the dashboard will
     show that screen, and completing it writes this file. */
  const gConfigFile = path.join(globalDataDir(), "config.json");
  const hasGlobalConfig = fs.existsSync(gConfigFile);

  const config = path.join(dataDir, "config.json");
  if (!fs.existsSync(config)) {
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

  // Keep the skills + directions block in CLAUDE.md in sync with config on every run.
  const active = skills.readSkills(dataDir);
  const activeDirections = skills.readDirections(dataDir);
  const activeSubagents = skills.readSubagents(dataDir);
  skills.applyToClaudeMd(claudeMd, active, activeDirections, activeSubagents);
  // Record what we just wrote, so the next run can tell our copy from an edited one.
  fs.writeFileSync(stampFile, hash(fs.readFileSync(claudeMd, "utf8")), "utf8");

  const link = linkClaudeMd(root);
  return {
    root, dataDir, name, fresh, link,
    skills: active, directions: activeDirections, subagents: activeSubagents,
    needsOnboarding: !hasGlobalConfig,
  };
}

module.exports = { init, findProjectRoot, projectName, unlinkClaudeMd, DIR, globalDataDir };
