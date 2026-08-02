/* Design Lab server — serves the dashboard from the installed package and the
   generated designs from the current project's .design-lab directory. */

const http = require("http");
const fs = require("fs");
const path = require("path");
const skills = require("./skills");
const { detectProject } = require("./detect");

const APP_DIR = path.join(__dirname, "..", "app");

/* What Apply can port, ordered safest first. The last three reach into components,
   so selecting any of them makes Claude confirm a file plan before editing. */
const ASPECTS = [
  { id: "colors", label: "Colors", note: "tokens, safe", markup: false },
  { id: "typography", label: "Typography", note: "fonts and scale", markup: false },
  { id: "spacing", label: "Spacing & shape", note: "radii, borders, density", markup: true },
  { id: "motion", label: "Motion", note: "transitions and animation", markup: true },
  { id: "layout", label: "Layout", note: "rewrites markup", markup: true },
];
const ASPECT_IDS = ASPECTS.map((a) => a.id);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": MIME[".json"], "content-length": Buffer.byteLength(body) });
  res.end(body);
}

function readBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) { reject(new Error("payload too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendFile(res, abs, method) {
  fs.readFile(abs, (err, buf) => {
    if (err) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("404"); }
    res.writeHead(200, {
      "content-type": MIME[path.extname(abs).toLowerCase()] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(method === "HEAD" ? undefined : buf);
  });
}

function createServer({ dataDir, projectName, projectRoot }) {
  const GENERATED = path.join(dataDir, "generated");
  const backupOf = (abs) => path.join(path.dirname(abs), "index.base.html");

  /* Writes are only ever allowed at .design-lab/generated/<...>/index.html */
  function safeDesignPath(rel) {
    if (typeof rel !== "string" || !rel) return null;
    const clean = rel.replace(/^\/+/, "").replace(/^designs\//, "");
    const abs = path.resolve(GENERATED, clean);
    if (!abs.startsWith(GENERATED + path.sep)) return null;
    if (path.basename(abs) !== "index.html") return null;
    return abs;
  }

  /* Detected once per process — the Apply panel only reads it at page load. */
  let projectInfo = null;
  const project = () => (projectInfo ||= detectProject(projectRoot));

  const api = {
    /* Shape of the host project, so Apply knows whether to restyle or scaffold. */
    async project() {
      return { ok: true, ...project(), aspects: ASPECTS };
    },

    /* Current skill configuration + the presets the picker offers. */
    async config() {
      return {
        ok: true,
        project: projectName,
        skills: skills.readSkills(dataDir),
        presets: skills.PRESETS.map(({ id, label, blurb, author }) => ({
          id, label, blurb, author: author ?? null, size: skills.skillSize(id, projectRoot),
        })),
        max: skills.MAX,
        directions: skills.readDirections(dataDir),
        maxDirections: skills.MAX_DIRECTIONS,
        subagents: skills.readSubagents(dataDir),
      };
    },

    /* Save the skill choice and rewrite the block Claude Code reads. */
    async setSkills({ skills: list }) {
      if (!Array.isArray(list) || !list.length) throw new Error("pick at least one skill");
      const saved = skills.writeSkills(dataDir, list);
      return { ok: true, skills: saved };
    },

    /* Save how many distinct directions to invent per design request. */
    async setDirections({ directions }) {
      const n = Number(directions);
      if (!Number.isInteger(n) || n < 1 || n > skills.MAX_DIRECTIONS) {
        throw new Error(`directions must be an integer between 1 and ${skills.MAX_DIRECTIONS}`);
      }
      const saved = skills.writeDirections(dataDir, n);
      return { ok: true, directions: saved };
    },

    /* One subagent per skill, or one context building everything. */
    async setSubagents({ subagents }) {
      const saved = skills.writeSubagents(dataDir, !!subagents);
      return { ok: true, subagents: saved };
    },

    async save({ path: rel, html }) {
      const abs = safeDesignPath(rel);
      if (!abs) throw new Error("invalid path");
      if (typeof html !== "string" || html.length < 30) throw new Error("invalid html");
      if (!fs.existsSync(abs)) throw new Error("design not found");
      const backup = backupOf(abs);
      if (!fs.existsSync(backup)) fs.copyFileSync(abs, backup);
      fs.writeFileSync(abs, html, "utf8");
      return { ok: true, bytes: Buffer.byteLength(html) };
    },

    async revert({ path: rel }) {
      const abs = safeDesignPath(rel);
      if (!abs) throw new Error("invalid path");
      const backup = backupOf(abs);
      if (!fs.existsSync(backup)) throw new Error("this design was never edited");
      fs.copyFileSync(backup, abs);
      fs.unlinkSync(backup);
      return { ok: true };
    },

    async status({ path: rel }) {
      const abs = safeDesignPath(rel);
      if (!abs) throw new Error("invalid path");
      return { ok: true, edited: fs.existsSync(backupOf(abs)) };
    },

    /* Stage a design for Claude Code to port into the real codebase. Nothing in the
       user's project is touched here — we only write a brief inside .design-lab. */
    async apply({ path: rel, run, direction, skill, aspects, target }) {
      const abs = safeDesignPath(rel);
      if (!abs) throw new Error("invalid path");
      if (!fs.existsSync(abs)) throw new Error("design not found");
      const html = fs.readFileSync(abs, "utf8");
      const tokens = [...html.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/gi)]
        .reduce((acc, m) => ((acc[m[1]] = m[2].trim()), acc), {});
      const relFromRoot = path.relative(projectRoot, abs);

      /* Missing or unusable aspects mean the whole design, which is what a caller
         that predates this field intended. */
      const picked = Array.isArray(aspects) ? ASPECT_IDS.filter((id) => aspects.includes(id)) : [];
      const chosen = picked.length ? picked : ASPECT_IDS;
      const where = typeof target === "string" && target.trim() ? target.trim().slice(0, 200) : null;

      const brief = renderBrief({
        projectName, run, direction, skill, relFromRoot, tokens, html,
        aspects: chosen, target: where, info: project(),
      });

      fs.mkdirSync(path.join(dataDir, "applied"), { recursive: true });
      fs.mkdirSync(path.join(dataDir, "history"), { recursive: true });
      const named = `${run.slug}__${direction.id}__${skill.id}.md`;
      fs.writeFileSync(path.join(dataDir, "applied", named), brief, "utf8");
      fs.writeFileSync(path.join(dataDir, "APPLY.md"), brief, "utf8");

      const histFile = path.join(dataDir, "history", "applied.json");
      const hist = fs.existsSync(histFile) ? JSON.parse(fs.readFileSync(histFile, "utf8")) : [];
      hist.unshift({
        at: new Date().toISOString(), run: run.slug, direction: direction.id,
        skill: skill.id, brief: `applied/${named}`, aspects: chosen, target: where,
      });
      fs.writeFileSync(histFile, JSON.stringify(hist, null, 2), "utf8");

      return { ok: true, briefPath: `.design-lab/applied/${named}` };
    },
  };

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      const name = url.pathname.slice(5);
      if (!api[name]) return json(res, 404, { error: "unknown endpoint" });
      if (req.method === "GET" && (name === "config" || name === "project")) {
        try { return json(res, 200, await api[name]()); }
        catch (e) { return json(res, 400, { error: e.message }); }
      }
      if (req.method !== "POST") return json(res, 405, { error: "method not allowed" });
      try { return json(res, 200, await api[name](JSON.parse((await readBody(req)) || "{}"))); }
      catch (e) { return json(res, 400, { error: e.message }); }
    }

    if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "method not allowed" });

    let rel = decodeURIComponent(url.pathname);
    if (rel === "/") rel = "/index.html";

    // Generated designs live in the project; everything else ships with the package.
    if (rel.startsWith("/designs/")) {
      const abs = path.resolve(GENERATED, rel.slice("/designs/".length));
      if (!abs.startsWith(GENERATED)) return json(res, 403, { error: "forbidden" });
      return sendFile(res, abs, req.method);
    }
    const abs = path.resolve(APP_DIR, "." + rel);
    if (!abs.startsWith(APP_DIR)) return json(res, 403, { error: "forbidden" });
    sendFile(res, abs, req.method);
  });
}

function renderBrief({ projectName, run, direction, skill, relFromRoot, tokens, html, aspects, target, info }) {
  const palette = Object.entries(tokens)
    .filter(([k]) => k.startsWith("--color"))
    .map(([k, v]) => `| \`${k}\` | \`${v}\` |`).join("\n");

  const chosen = ASPECTS.filter((a) => aspects.includes(a.id));
  const excluded = ASPECTS.filter((a) => !aspects.includes(a.id));
  const touchesMarkup = chosen.some((a) => a.markup);
  const scaffold = info.empty;
  const needsPlan = touchesMarkup && !scaffold;

  const head = `# Apply to project — ${projectName}

${scaffold
  ? `This project has no UI to restyle yet, so you are **building it from this design** rather than
porting onto existing components. The preview file is the reference for how it should look.`
  : `You are applying a chosen Design Lab variation to the **real codebase**. The preview file is a
reference artifact, not something to copy wholesale.`}

## Chosen variation

- **Run**: ${run.title || run.slug} (\`${run.slug}\`)
- **Direction**: ${direction.name || direction.id} — ${direction.summary || ""}
- **Skill**: ${skill.label || skill.id}
- **Preview file**: \`${relFromRoot}\`

## Scope

- **Apply**: ${chosen.map((a) => a.label).join(", ")}
- **Where**: ${target ? `${target}` : "Across the whole project."}

${excluded.length
  ? `**Leave alone**: ${excluded.map((a) => a.label).join(", ")}. The user deliberately excluded
these. Do not change them, even if the preview differs.${
  excluded.some((a) => a.id === "layout")
    ? `\n\n**Do not restructure markup.** Only change styling for the aspects listed above.`
    : ""}`
  : `The user chose the full design, so port every aspect listed above.`}
${target ? `
The target is written the way the user thinks about it, not as a file path. Work out which files
it means yourself by inspecting the project. Do not ask them for a path.` : ""}

## Detected project

- **Styling system**: ${info.styling || "none found"}
- **Token file**: ${info.themeFile ? `\`${info.themeFile}\`` : "none found"}

This is a shallow guess. Verify it before relying on it.

## Palette

| Token | Value |
| --- | --- |
${palette || "| _none found_ | |"}
`;

  const steps = scaffold
    ? `## What to do

1. Read the preview file above in full before writing anything.
2. Build this design using the project's stack and conventions. If the project has no stack yet,
   propose one briefly before writing code.
3. Set the palette above up as real design tokens in a theme file rather than scattering literal
   colors through components.
4. Keep the result accessible: contrast ratios, focus states, semantic markup, reduced-motion
   support.
5. Summarize every file you created and why.`
    : `## What to do

${needsPlan ? `1. **Plan first.** Read the preview file, work out which files the scope above covers, and list
   them for the user with a one-line description of what changes in each. **Wait for their
   confirmation before editing anything.**
2. ` : `1. Read the preview file above in full before changing anything.
2. `}Inspect the codebase and identify its styling system. **Adopt that system** — do not
   introduce a new one and do not paste raw HTML from the preview.
3. Port the design language, not the markup. Map the tokens above onto the project's existing
   theme variables.
4. Keep all existing functionality, routes, props, state, and tests intact. This is a restyle,
   not a rewrite.
5. Preserve accessibility: contrast ratios, focus states, semantics, reduced-motion support.
6. Summarize every file you changed and why.`;

  const constraints = `## Constraints

- Stay inside the scope above. Aspects the user excluded are out of bounds.
- Do not modify anything inside \`.design-lab/\` — it is scratch space.
${scaffold ? "" : `- If the project has no styling system yet, propose one briefly before writing code.
- If applying the design would require large structural refactors, stop and describe the
  trade-offs first.
`}`;

  return `${head}
${steps}

${constraints}

---

<details>
<summary>Full preview source (reference)</summary>

\`\`\`html
${html}
\`\`\`

</details>
`;
}

module.exports = { createServer };
