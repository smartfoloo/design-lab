/* Design Lab server — serves the dashboard from the installed package and the
   generated designs from the current project's .design-lab directory. */

const http = require("http");
const fs = require("fs");
const path = require("path");
const skills = require("./skills");
const { globalDataDir } = require("./scaffold");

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

function createServer({ dataDir, projectName, projectRoot, needsOnboarding }) {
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
        onboarding: !!needsOnboarding,
      };
    },

    /* Save the skill choice and rewrite the block each agent's workflow file reads. */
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

    /* First-run setup. Saves to this project like the settings sheet always
       has, but also writes a device-wide config outside any project — so
       every project after this one starts from the same choice instead of
       the package's hardcoded defaults, and the onboarding screen never
       shows again on this machine. */
    async onboard({ skills: list, directions, subagents }) {
      if (!Array.isArray(list) || !list.length) throw new Error("pick at least one skill");
      const n = Number(directions);
      if (!Number.isInteger(n) || n < 1 || n > skills.MAX_DIRECTIONS) {
        throw new Error(`directions must be an integer between 1 and ${skills.MAX_DIRECTIONS}`);
      }
      const sub = !!subagents;

      const savedSkills = skills.writeSkills(dataDir, list);
      const savedDirections = skills.writeDirections(dataDir, n);
      const savedSubagents = skills.writeSubagents(dataDir, sub);

      const gDir = globalDataDir();
      fs.mkdirSync(gDir, { recursive: true });
      skills.writeSkills(gDir, list);
      skills.writeDirections(gDir, n);
      skills.writeSubagents(gDir, sub);

      return { ok: true, skills: savedSkills, directions: savedDirections, subagents: savedSubagents };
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
      /* The snapshot stays put. Deleting it would make the first reset the only one
         you ever get, and there'd be no way back from a reset you didn't mean. */
      fs.copyFileSync(backup, abs);
      return { ok: true };
    },

    async status({ path: rel }) {
      const abs = safeDesignPath(rel);
      if (!abs) throw new Error("invalid path");
      return { ok: true, edited: fs.existsSync(backupOf(abs)) };
    },

    /* The one thing the agent can't work out for itself: which design the user
       is looking at. Recording that is the whole job — scope, instructions and
       the edits themselves all belong to the agent, which can just read the file. */
    async select({ path: rel, run, direction, skill }) {
      const abs = safeDesignPath(rel);
      if (!abs) throw new Error("invalid path");
      if (!fs.existsSync(abs)) throw new Error("design not found");
      if (!run?.slug || !direction?.id || !skill?.id) throw new Error("incomplete selection");

      const selection = {
        run: { slug: run.slug, title: run.title || run.slug },
        direction: { id: direction.id, name: direction.name || direction.id, summary: direction.summary || "" },
        skill: { id: skill.id, label: skill.label || skill.id },
        path: path.relative(projectRoot, abs),
        at: new Date().toISOString(),
      };
      fs.writeFileSync(path.join(dataDir, "selection.json"), JSON.stringify(selection, null, 2) + "\n", "utf8");
      return { ok: true, selection };
    },

    /* So a pick survives a page reload. */
    async selection() {
      try {
        const raw = fs.readFileSync(path.join(dataDir, "selection.json"), "utf8");
        return { ok: true, selection: JSON.parse(raw) };
      } catch { return { ok: true, selection: null }; }
    },
  };

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (url.pathname.startsWith("/api/")) {
      const name = url.pathname.slice(5);
      if (!api[name]) return json(res, 404, { error: "unknown endpoint" });
      if (req.method === "GET" && (name === "config" || name === "selection")) {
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

module.exports = { createServer };
