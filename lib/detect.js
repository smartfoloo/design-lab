/* Shallow read of the host project so Apply to Project can adapt: is there anything
   to restyle yet, and what styling system would a restyle have to adopt?

   Deliberately cheap and approximate. Everything here is a default the user or Claude
   can override — nothing branches irreversibly on it. */

const fs = require("fs");
const path = require("path");

const SKIP_DIRS = new Set([
  "node_modules", ".git", ".design-lab", "dist", "build", "out", "coverage",
  ".next", ".nuxt", ".svelte-kit", ".astro", ".cache", ".turbo", "vendor",
  "__pycache__", ".venv", "target",
]);

const SOURCE_EXT = new Set([".tsx", ".jsx", ".vue", ".svelte", ".astro", ".html"]);
const STYLE_EXT = new Set([".css", ".scss", ".sass", ".less"]);

const MAX_DEPTH = 6;
const MAX_ENTRIES = 4000;

/* One pass, collecting only what the three answers need. */
function scan(root) {
  const out = { source: 0, styles: [], cssModules: false };
  let seen = 0;

  (function walk(dir, depth) {
    if (depth > MAX_DEPTH || seen > MAX_ENTRIES) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }

    for (const e of entries) {
      if (seen++ > MAX_ENTRIES) return;
      const abs = path.join(dir, e.name);

      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name) || e.name.startsWith(".")) continue;
        walk(abs, depth + 1);
        continue;
      }
      if (!e.isFile()) continue;

      const ext = path.extname(e.name).toLowerCase();
      if (SOURCE_EXT.has(ext)) out.source++;
      else if (STYLE_EXT.has(ext)) {
        if (/\.module\.(css|scss|sass|less)$/i.test(e.name)) out.cssModules = true;
        out.styles.push(abs);
      }
    }
  })(root, 0);

  return out;
}

function readPkgDeps(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    return { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  } catch { return {}; }
}

function hasConfig(root, base) {
  return [".js", ".cjs", ".mjs", ".ts"].some((ext) => fs.existsSync(path.join(root, base + ext)));
}

/* The stylesheet most likely to hold the project's design tokens: a global sheet
   that already declares custom properties on :root. */
function findThemeFile(root, styles) {
  const ranked = styles
    .filter((p) => !/\.module\./i.test(p))
    .map((p) => {
      const rel = path.relative(root, p);
      const name = path.basename(p).toLowerCase();
      let score = rel.split(path.sep).length; // shallower wins
      if (/^(global|globals|app|index|main|styles|theme|tokens)\./.test(name)) score -= 5;
      return { p, rel, score };
    })
    .sort((a, b) => a.score - b.score);

  for (const { p, rel } of ranked.slice(0, 12)) {
    try {
      if (/:root\b/.test(fs.readFileSync(p, "utf8"))) return rel;
    } catch { /* unreadable, skip */ }
  }
  return null;
}

function detectStyling(root, found) {
  const deps = readPkgDeps(root);
  if (deps.tailwindcss || hasConfig(root, "tailwind.config")) return "tailwind";
  if (deps["styled-components"] || deps["@emotion/styled"]) return "styled-components";
  if (found.cssModules) return "css-modules";
  if (found.styles.length) return "plain-css";
  return null;
}

/* { empty, styling, themeFile } — empty means there is nothing to restyle, so Apply
   scaffolds instead of porting. */
function detectProject(projectRoot) {
  const found = scan(projectRoot);
  return {
    empty: found.source === 0,
    styling: detectStyling(projectRoot, found),
    themeFile: findThemeFile(projectRoot, found.styles),
  };
}

module.exports = { detectProject };
