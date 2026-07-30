/* Which skills a run uses. Configurable per project; defaults to the original three. */

const fs = require("fs");
const path = require("path");

const START = "<!-- design-lab:skills:start -->";
const END = "<!-- design-lab:skills:end -->";

const NONE = "none";

/* Skills we know about, so the picker can describe them. Anything not listed here
   still works — it is passed through to Claude Code by name. */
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
    blurb: "Plain Claude with no skill invoked. Useful as a baseline to compare against.",
  },
];

const DEFAULT_IDS = ["impeccable", "design-taste-frontend", "hallmark"];
const MAX = 6;

const DEFAULT_DIRECTIONS = 3;
const MAX_DIRECTIONS = 6;
const DIRECTION_LETTERS = "abcdef";

/* direction-a, direction-b, ... up to n */
function directionIds(n) {
  return Array.from({ length: n }, (_, i) => `direction-${DIRECTION_LETTERS[i]}`);
}

const preset = (id) => PRESETS.find((p) => p.id === id) || null;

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
function renderSection(skills, directions = DEFAULT_DIRECTIONS) {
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

Pass every entry the same context: the overall prompt **and** the specific direction brief.
Also record the list in the run's \`skills\` field in \`manifest.json\` (see schema below), so the
dashboard shows the right columns even if this configuration changes later.
${END}`;
}

/* Replace the skills block in an existing .design-lab/CLAUDE.md (or append it). */
function applyToClaudeMd(file, skills, directions = DEFAULT_DIRECTIONS) {
  if (!fs.existsSync(file)) return false;
  const current = fs.readFileSync(file, "utf8");
  const section = renderSection(skills, directions);
  const re = new RegExp(`${START}[\\s\\S]*?${END}`);
  const next = re.test(current)
    ? current.replace(re, section)
    : current.replace(/\s*$/, "\n\n") + section + "\n";
  if (next !== current) fs.writeFileSync(file, next, "utf8");
  return true;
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

/* Persist the choice and keep CLAUDE.md in sync so Claude Code actually follows it. */
function writeSkills(dataDir, input) {
  const skills = normalize(input);
  const config = readConfig(dataDir);
  config.skills = skills;
  fs.writeFileSync(configFile(dataDir), JSON.stringify(config, null, 2) + "\n", "utf8");
  applyToClaudeMd(path.join(dataDir, "CLAUDE.md"), skills, readDirections(dataDir));
  return skills;
}

/* Persist the direction count and keep CLAUDE.md in sync, preserving the current skills. */
function writeDirections(dataDir, input) {
  const n = Number(input);
  const directions = Number.isInteger(n) ? Math.min(MAX_DIRECTIONS, Math.max(1, n)) : DEFAULT_DIRECTIONS;
  const config = readConfig(dataDir);
  config.directions = directions;
  fs.writeFileSync(configFile(dataDir), JSON.stringify(config, null, 2) + "\n", "utf8");
  applyToClaudeMd(path.join(dataDir, "CLAUDE.md"), normalize(config.skills), directions);
  return directions;
}

module.exports = {
  PRESETS, DEFAULT_IDS, MAX, NONE, START, END,
  DEFAULT_DIRECTIONS, MAX_DIRECTIONS, directionIds,
  normalize, renderSection, applyToClaudeMd, readSkills, writeSkills,
  readDirections, writeDirections, readConfig, slug, titleCase,
};
