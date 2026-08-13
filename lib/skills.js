/* Which skills a run uses. Configurable per project; defaults to the original three.
   Written to be agent-agnostic: everything here works the same whether the file
   being read or written is CLAUDE.md (Claude Code) or AGENTS.md (Codex) — both
   tools resolve a project-root instructions file and both support named,
   on-demand skills, so one code path serves both. */

const fs = require("fs");
const path = require("path");

const START = "<!-- design-lab:skills:start -->";
const END = "<!-- design-lab:skills:end -->";

const NONE = "none";

/* Skills we know about, so the picker can describe them. Anything not listed here
   still works — it is passed through to the agent by name. */
const PRESETS = [
  {
    id: "impeccable", label: "Impeccable", skill: "impeccable", author: "pbakaus",
    blurb: "Usability, hierarchy, accessibility, restraint. The dependable take.",
  },
  {
    id: "design-taste-frontend", label: "Taste", skill: "design-taste-frontend", author: "Leonxlnx",
    blurb: "Distinctive but tasteful. Real design-system thinking, not templated.",
  },
  {
    id: "hallmark", label: "Hallmark", skill: "hallmark", author: "Nutlope",
    blurb: "Novel, anti-slop, a signature idea. The boldest take.",
  },
  {
    id: "frontend-design", label: "Frontend Design", skill: "frontend-design", author: "Anthropic",
    blurb: "Anthropic's frontend design skill. Intentional visual direction and typography.",
  },
  {
    id: NONE, label: "No skill", skill: null, author: null,
    blurb: "Plain agent, no skill invoked. Useful as a baseline to compare against.",
  },
];

const DEFAULT_IDS = ["impeccable", "design-taste-frontend", "hallmark"];
const MAX = 6;

const DEFAULT_SUBAGENTS = true;

const DEFAULT_DIRECTIONS = 3;
const MAX_DIRECTIONS = 6;
const DIRECTION_LETTERS = "abcdef";

/* direction-a, direction-b, ... up to n */
function directionIds(n) {
  return Array.from({ length: n }, (_, i) => `direction-${DIRECTION_LETTERS[i]}`);
}

const preset = (id) => PRESETS.find((p) => p.id === id) || null;

/* Size of the skill's SKILL.md, which is what actually loads when the agent
   invokes it. Project skills win over user-level ones, same as each tool
   resolves them. Checked under both Claude Code's and Codex's skill
   directories — a run can end up built by either, and the same skill name may
   only be installed for one of them, so both are worth knowing about. Returns
   null when the skill isn't installed anywhere, which the picker shows as a
   warning — a missing skill fails the run and is worth knowing before it does. */
function skillSize(id, projectRoot) {
  if (!id || id === NONE) return null;
  const home = require("os").homedir();
  const roots = [
    projectRoot && path.join(projectRoot, ".claude", "skills"),
    path.join(home, ".claude", "skills"),
    ...pluginSkillDirs(path.join(home, ".claude", "plugins")),
    projectRoot && path.join(projectRoot, ".codex", "skills"),
    path.join(home, ".codex", "skills"),
  ].filter(Boolean);
  for (const root of roots) {
    try { return fs.statSync(path.join(root, id, "SKILL.md")).size; } catch { /* next */ }
  }
  return null;
}

/* Plugins nest their skills/ at inconsistent depths, so find them once per
   process rather than guessing a path shape. Bounded walk: a deep node_modules
   tree under ~/.claude is not worth stat-ing on every config request. */
let pluginDirsCache = null;
function pluginSkillDirs(root, maxDepth = 6) {
  if (pluginDirsCache) return pluginDirsCache;
  const found = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name === "node_modules" || e.name.startsWith(".")) continue;
      if (e.name === "skills") found.push(path.join(dir, e.name));
      else walk(path.join(dir, e.name), depth + 1);
    }
  };
  walk(root, 0);
  return (pluginDirsCache = found);
}

const slug = (s) =>
  String(s).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);

const titleCase = (s) => s.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/* Accepts ids, names, or full objects and returns clean skill records. */
function normalize(input) {
  const list = (Array.isArray(input) ? input : DEFAULT_IDS)
    .map((entry) => {
      if (!entry) return null;
      if (typeof entry === "object") {
        const id = slug(entry.id || entry.skill || entry.label);
        if (!id) return null;
        const known = preset(id);
        return {
          id,
          label: entry.label || known?.label || titleCase(id),
          skill: id === NONE ? null : entry.skill ?? known?.skill ?? id,
        };
      }
      const id = slug(entry);
      if (!id) return null;
      const known = preset(id);
      return known
        ? { id: known.id, label: known.label, skill: known.skill }
        : { id, label: titleCase(id), skill: id };
    })
    .filter(Boolean);

  const seen = new Set();
  const unique = list.filter((s) => (seen.has(s.id) ? false : seen.add(s.id)));
  return unique.length ? unique.slice(0, MAX) : normalize(DEFAULT_IDS);
}

function describe(s) {
  if (s.skill === null) {
    return `- \`${s.id}\` → do **not** invoke any skill. Design it with your own judgment only. ` +
      `This is the control version, so do not quietly borrow another skill's approach.`;
  }
  const known = preset(s.id);
  const tail = known
    ? ` Priorities: ${known.blurb.replace(/\.$/, "")}.`
    : ` Follow whatever that skill specifies.`;
  return `- \`${s.id}\` → invoke the **${s.skill}** skill by name.${tail}`;
}

/* The block of CLAUDE.md that tells Claude which versions to build and how many
   distinct directions to invent. */
function renderSection(skills, directions = DEFAULT_DIRECTIONS, subagents = DEFAULT_SUBAGENTS) {
  const n = skills.length;
  const ids = directionIds(directions);
  return `${START}
This project is configured to generate **${directions} distinct design direction${directions === 1 ? "" : "s"}**,
each built in **${n} version${n === 1 ? "" : "s"}** — one per entry below. The value in \`code\` is
the exact folder name to write to.

Direction ids are exactly: ${ids.map((id) => `\`${id}\``).join(", ")}.

${skills.map(describe).join("\n")}

So each direction produces ${n} file${n === 1 ? "" : "s"}:

\`\`\`
.design-lab/generated/<run-slug>/<direction-id>/
${skills.map((s) => `  ${s.id}/index.html`).join("\n")}
\`\`\`

Pass every entry the same context: the user's prompt **and** the direction lines.
Also record the list in the run's \`skills\` field in \`manifest.json\` (see schema below), so the
dashboard shows the right columns even if this configuration changes later.

${subagents ? `## How to run this build: ${n} subagent${n === 1 ? "" : "s"}, one per skill

**Write the ${directions} direction line${directions === 1 ? "" : "s"} first, before spawning anything.** Two lines each,
anchor plus anti-reference (see *Writing a direction*). Do not design the pages here.

Then spawn **one subagent per skill entry above**${n * directions > n ? ` (${n} total, not ${n * directions})` : ""}. Each one
builds every direction for its own skill:

${skills.map((s) => `- subagent for \`${s.id}\` → builds ${ids.map((id) => `\`${id}/${s.id}/index.html\``).join(", ")}`).join("\n")}

This grouping is deliberate. The skills must not see each other's work, because comparing their
takes on one direction is the whole point. Within a column the directions *should* see each other:
an agent that just built ${ids[0]} has useful pressure to make the next one genuinely different.

Give each subagent a self-contained prompt: the user's original prompt in full, every direction
line, its skill assignment, the output paths, and the output-format rules from this file. It cannot
see this conversation. **The subagent decides how to interpret each direction** — layout, structure,
type, motion, colour. Do not make those calls for it, and do not expect two columns to read the same
direction the same way.

**Save that prompt verbatim to \`<run-slug>/prompts/subagent.md\` — one file, not one per skill.**
Every column gets the same prompt apart from which skill it is told to use, so write the shared body
once and mark the skill assignment as the single varying line.`
  : `## How to run this build

Subagents are turned off for this project, so build all ${n * directions} designs yourself. Be aware
that everything you have already built stays in your context, which pulls later designs toward
earlier ones. Re-read the direction line before starting its designs, and check a finished design
against that line rather than against the design you just made.`}
${END}`;
}

/* Replace the skills block in an existing workflow file (or append it). Works
   the same for .design-lab/CLAUDE.md and .design-lab/AGENTS.md — the block
   itself doesn't name an agent, so one function serves both. */
function applyToWorkflowFile(file, skills, directions = DEFAULT_DIRECTIONS, subagents = DEFAULT_SUBAGENTS) {
  if (!fs.existsSync(file)) return false;
  const current = fs.readFileSync(file, "utf8");
  const section = renderSection(skills, directions, subagents);
  const re = new RegExp(`${START}[\\s\\S]*?${END}`);
  const next = re.test(current)
    ? current.replace(re, section)
    : current.replace(/\s*$/, "\n\n") + section + "\n";
  if (next !== current) fs.writeFileSync(file, next, "utf8");
  return true;
}

/* Every agent-specific workflow filename Design Lab keeps in sync. */
const WORKFLOW_FILES = ["CLAUDE.md", "AGENTS.md"];

/* Apply the current skills block to every workflow file this project has. */
function applyToWorkflowFiles(dataDir, skills, directions, subagents) {
  for (const name of WORKFLOW_FILES) {
    applyToWorkflowFile(path.join(dataDir, name), skills, directions, subagents);
  }
}

function configFile(dataDir) { return path.join(dataDir, "config.json"); }

function readConfig(dataDir) {
  try { return JSON.parse(fs.readFileSync(configFile(dataDir), "utf8")); }
  catch { return {}; }
}

function readSkills(dataDir) {
  return normalize(readConfig(dataDir).skills);
}

function readDirections(dataDir) {
  const n = Number(readConfig(dataDir).directions);
  return Number.isInteger(n) && n >= 1 && n <= MAX_DIRECTIONS ? n : DEFAULT_DIRECTIONS;
}

/* Whether each skill gets its own subagent. Absent in configs written before this
   existed, which should read as the default rather than as "off". */
function readSubagents(dataDir) {
  const v = readConfig(dataDir).subagents;
  return typeof v === "boolean" ? v : DEFAULT_SUBAGENTS;
}

/* Persist the choice and keep every workflow file in sync so whichever agent
   is actually invoked follows it. */
function writeSkills(dataDir, input) {
  const skills = normalize(input);
  const config = readConfig(dataDir);
  config.skills = skills;
  fs.writeFileSync(configFile(dataDir), JSON.stringify(config, null, 2) + "\n", "utf8");
  applyToWorkflowFiles(dataDir, skills, readDirections(dataDir), readSubagents(dataDir));
  return skills;
}

/* Persist the direction count and keep the workflow files in sync, preserving the current skills. */
function writeDirections(dataDir, input) {
  const n = Number(input);
  const directions = Number.isInteger(n) ? Math.min(MAX_DIRECTIONS, Math.max(1, n)) : DEFAULT_DIRECTIONS;
  const config = readConfig(dataDir);
  config.directions = directions;
  fs.writeFileSync(configFile(dataDir), JSON.stringify(config, null, 2) + "\n", "utf8");
  applyToWorkflowFiles(dataDir, normalize(config.skills), directions, readSubagents(dataDir));
  return directions;
}

/* Persist the subagent choice, preserving skills and direction count. */
function writeSubagents(dataDir, input) {
  const subagents = !!input;
  const config = readConfig(dataDir);
  config.subagents = subagents;
  fs.writeFileSync(configFile(dataDir), JSON.stringify(config, null, 2) + "\n", "utf8");
  applyToWorkflowFiles(dataDir, normalize(config.skills), readDirections(dataDir), subagents);
  return subagents;
}

module.exports = {
  PRESETS, DEFAULT_IDS, MAX, NONE, START, END, WORKFLOW_FILES,
  DEFAULT_DIRECTIONS, MAX_DIRECTIONS, DEFAULT_SUBAGENTS, directionIds,
  normalize, renderSection, applyToWorkflowFile, applyToWorkflowFiles, readSkills, writeSkills,
  readDirections, writeDirections, readSubagents, writeSubagents, readConfig, slug, titleCase,
  skillSize,
};
