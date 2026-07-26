/* Design Lab server — serves the dashboard from the installed package and the
   generated designs from the current project's .design-lab directory. */

const http = require("http");
const fs = require("fs");
const path = require("path");

const APP_DIR = path.join(__dirname, "..", "app");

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

  const api = {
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
    async apply({ path: rel, run, direction, skill }) {
      const abs = safeDesignPath(rel);
      if (!abs) throw new Error("invalid path");
      if (!fs.existsSync(abs)) throw new Error("design not found");
      const html = fs.readFileSync(abs, "utf8");
      const tokens = [...html.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;}]+)/gi)]
        .reduce((acc, m) => ((acc[m[1]] = m[2].trim()), acc), {});
      const relFromRoot = path.relative(projectRoot, abs);
      const brief = renderBrief({ projectName, run, direction, skill, relFromRoot, tokens, html });

      fs.mkdirSync(path.join(dataDir, "applied"), { recursive: true });
      fs.mkdirSync(path.join(dataDir, "history"), { recursive: true });
      const named = `${run.slug}__${direction.id}__${skill.id}.md`;
      fs.writeFileSync(path.join(dataDir, "applied", named), brief, "utf8");
      fs.writeFileSync(path.join(dataDir, "APPLY.md"), brief, "utf8");

      const histFile = path.join(dataDir, "history", "applied.json");
      const hist = fs.existsSync(histFile) ? JSON.parse(fs.readFileSync(histFile, "utf8")) : [];
      hist.unshift({
        at: new Date().toISOString(), run: run.slug, direction: direction.id,
        skill: skill.id, brief: `applied/${named}`,
      });
      fs.writeFileSync(histFile, JSON.stringify(hist, null, 2), "utf8");

      return { ok: true, briefPath: `.design-lab/applied/${named}` };
    },
  };

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      const name = url.pathname.slice(5);
      if (req.method !== "POST" || !api[name]) return json(res, 404, { error: "unknown endpoint" });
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

function renderBrief({ projectName, run, direction, skill, relFromRoot, tokens, html }) {
  const palette = Object.entries(tokens)
    .filter(([k]) => k.startsWith("--color"))
    .map(([k, v]) => `| \`${k}\` | \`${v}\` |`).join("\n");
  return `# Apply to project — ${projectName}

You are applying a chosen Design Lab variation to the **real codebase**. The preview file is a
reference artifact, not something to copy wholesale.

## Chosen variation

- **Run**: ${run.title || run.slug} (\`${run.slug}\`)
- **Direction**: ${direction.name || direction.id} — ${direction.summary || ""}
- **Skill**: ${skill.label || skill.id}
- **Preview file**: \`${relFromRoot}\`

## Palette

| Token | Value |
| --- | --- |
${palette || "| _none found_ | |"}

## What to do

1. Read the preview file above in full before changing anything.
2. Inspect the existing codebase and identify its styling system (CSS modules, Tailwind,
   styled-components, plain CSS, a theme file, etc.). **Adopt that system** — do not introduce a
   new one and do not paste raw HTML from the preview.
3. Port the design language, not the markup: palette, type treatment, spacing rhythm, component
   shapes, and motion. Map the tokens above onto the project's existing theme variables.
4. Keep all existing functionality, routes, props, state, and tests intact. This is a restyle,
   not a rewrite.
5. Preserve accessibility: contrast ratios, focus states, semantics, reduced-motion support.
6. Summarize every file you changed and why.

## Constraints

- Do not modify anything inside \`.design-lab/\` — it is scratch space.
- If the project has no styling system yet, propose one briefly before writing code.
- If applying the design would require large structural refactors, stop and describe the
  trade-offs first.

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
