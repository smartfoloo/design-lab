/* Design Lab dashboard — reads designs/manifest.json and renders live previews.
   The dashboard never needs editing: new runs appear by being added to the manifest. */

/* Runs made before skills were configurable were always these three. */
const LEGACY_SKILLS = [
  { id: "impeccable", label: "Impeccable" },
  { id: "design-taste-frontend", label: "Taste" },
  { id: "hallmark", label: "Hallmark" },
];
const DIR_LETTERS = ["A", "B", "C", "D", "E", "F"];
const BASE_W = 1280; // virtual desktop width every thumbnail is rendered at

const state = {
  manifest: null,
  run: null,
  view: "grid",
  compare: new Set(), // keys "slug|dirId|skillId"
  skills: LEGACY_SKILLS,   // configured for the next run
  presets: [],
  max: 6,
  directions: 3,           // configured for the next run
  maxDirections: 6,
  subagents: true,         // one subagent per skill on the next run
  project: { empty: false, styling: null, themeFile: null },
  aspects: [],             // what Apply can port, server-owned
};

/* A run renders with the skills it was built with, not whatever is configured now. */
const skillsOf = (run) =>
  Array.isArray(run?.skills) && run.skills.length
    ? run.skills.map((s) => (typeof s === "string" ? { id: s, label: s } : s))
    : LEGACY_SKILLS;

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, props = {}, kids = []) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of [].concat(kids)) if (k != null) n.append(k);
  return n;
};

const keyOf = (run, dir, skill) => `${run.slug}|${dir.id}|${skill.id}`;
const pathOf = (run, dir, skill) =>
  `designs/${run.slug}/${dir.id}/${skill.id}/index.html`;

/* ---------- boot ---------- */
init();
async function init() {
  paintStaticIcons();
  wireChrome();
  await Promise.all([loadConfig(), loadProject()]);
  try {
    const res = await fetch("designs/manifest.json", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    state.manifest = await res.json();
  } catch (e) {
    $("#empty").textContent = "Could not load designs. Start the dashboard with: npx design-lab";
    return;
  }
  const runs = state.manifest.runs || [];
  if (!runs.length) { $("#empty").textContent = "No runs yet. Ask Claude Code for a design to generate one."; return; }

  const last = localStorage.getItem("dl:run");
  state.run = runs.find((r) => r.slug === last) || runs[0];
  buildRunPicker(runs);
  render();
}

/* ---------- static icons ---------- */
function paintStaticIcons() {
  $("#skills-btn").innerHTML = icon("settings", 18);
  $(".run-picker__chev").innerHTML = icon("chevron", 14);
  $("#edit-toggle").innerHTML = icon("edit");
  $("#modal-open").innerHTML = icon("open");
  $("#modal-close").innerHTML = icon("close");
  $("#skills-close").innerHTML = icon("close");
  $("#apply-scope-close").innerHTML = icon("close");
  $("#directions-minus").innerHTML = icon("minus", 14);
  $("#directions-plus").innerHTML = icon("plus", 14);
}

/* ---------- skills configuration ---------- */
async function loadConfig() {
  try {
    const res = await fetch("/api/config", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    const cfg = await res.json();
    state.skills = cfg.skills || LEGACY_SKILLS;
    state.presets = cfg.presets || [];
    state.max = cfg.max || 6;
    state.directions = cfg.directions || 3;
    state.maxDirections = cfg.maxDirections || 6;
    state.subagents = cfg.subagents !== false;
  } catch { /* offline preview: keep defaults */ }
}

/* Shape of the host project: decides whether Apply restyles or scaffolds. */
async function loadProject() {
  try {
    const res = await fetch("/api/project", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    const info = await res.json();
    state.project = { empty: !!info.empty, styling: info.styling, themeFile: info.themeFile };
    state.aspects = info.aspects || [];
  } catch { /* offline preview: keep defaults */ }
}

/* ---------- toast ---------- */
let toastTimer = null;
function toast(msg) {
  let t = $("#dl-toast");
  if (!t) {
    t = el("div", { id: "dl-toast", className: "toast" });
    document.body.append(t);
  }
  t.textContent = msg;
  t.classList.add("is-on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("is-on"), 1800);
}

let draft = [];
let directionsDraft = 3;
function openSkillsSheet() {
  draft = state.skills.map((s) => ({ ...s }));
  directionsDraft = state.directions;
  renderSkillsSheet();
  paintDirectionsControl();
  $("#skills-sheet").hidden = false;
}
function closeSkillsSheet() { $("#skills-sheet").hidden = true; }

function renderSkillsSheet() {
  const list = $("#skills-list");
  list.innerHTML = "";

  const inDraft = (id) => draft.some((d) => d.id === id);

  const known = new Set(state.presets.map((p) => p.id));
  const custom = draft.filter((d) => !known.has(d.id));

  [...state.presets, ...custom.map((c) => ({ ...c, blurb: "Installed in your Claude Code setup." }))]
    .forEach((entry) => {
      const on = inDraft(entry.id);
      const isCustom = !known.has(entry.id);
      const authorText = isCustom ? "from your Claude" : (entry.author ? `by ${entry.author}` : null);
      const box = el("input", { type: "checkbox", checked: on });
      const row = el("label", { className: "skill-opt" }, [
        box,
        el("span", { className: "skill-opt__text" }, [
          el("span", { className: "skill-opt__name" }, [
            document.createTextNode(entry.label + " "),
            authorText ? el("span", { className: "skill-opt__author", textContent: authorText }) : null,
          ]),
          el("span", { className: "skill-opt__blurb", textContent: entry.blurb || "" }),
        ]),
      ]);
      /* Toggle in place rather than re-rendering the list, so keyboard focus
         stays on the control the user just used. */
      box.onchange = () => {
        const i = draft.findIndex((d) => d.id === entry.id);
        if (i > -1) draft.splice(i, 1);
        else if (draft.length < state.max) draft.push({ id: entry.id, label: entry.label });
        else { box.checked = false; toast(`Pick up to ${state.max} skills`); return; }
        sortDraft();
        paintSkillsCount();
        scheduleSaveSkills();
      };
      list.append(row);
    });

  paintSkillsCount();
}

/* Skill order is grid column order, so it must follow the list the user sees
   rather than the order they happened to click. Customs keep their own order,
   after the presets. */
function sortDraft() {
  const rank = new Map(state.presets.map((p, i) => [p.id, i]));
  const custom = draft.filter((d) => !rank.has(d.id));
  draft.sort((a, b) => {
    const ra = rank.has(a.id) ? rank.get(a.id) : state.presets.length + custom.indexOf(a);
    const rb = rank.has(b.id) ? rank.get(b.id) : state.presets.length + custom.indexOf(b);
    return ra - rb;
  });
}

/* States the actual shape of the run, so the cost of the choice is visible at
   the moment it's made rather than discovered later. */
function paintSubagents() {
  const on = state.subagents;
  const ns = draft.length || 1;
  const nd = directionsDraft;
  $("#subagents-toggle").checked = on;
  $("#subagents-note").textContent = on
    ? `One subagent per skill, ${ns} in total. Each builds all ${nd} direction${nd === 1 ? "" : "s"} for its skill, so the skills never see each other's work.`
    : `Claude builds all ${nd * ns} design${nd * ns === 1 ? "" : "s"} in one context. Cheaper, but later designs drift toward earlier ones.`;
}

let saveSubagentsTimer = null;
function scheduleSaveSubagents() {
  clearTimeout(saveSubagentsTimer);
  saveSubagentsTimer = setTimeout(async () => {
    try {
      const res = await fetch("/api/setSubagents", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ subagents: state.subagents }),
      });
      if (!res.ok) throw new Error();
      toast(state.subagents ? "Subagents on" : "Subagents off");
    } catch { toast("Couldn't save that setting"); }
  }, 400);
}

function paintSkillsCount() {
  $("#skills-count").textContent = draft.length
    ? `${draft.length} selected · ${draft.length} version${draft.length === 1 ? "" : "s"} per direction`
    : "Pick at least one — nothing saved yet";
  paintSubagents(); // subagent count is one per skill, so it moves with this
}

function addCustomSkill() {
  const input = $("#skills-custom");
  const raw = input.value.trim();
  if (!raw) return;
  const id = raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  if (!id) return;
  if (!draft.some((d) => d.id === id) && draft.length < state.max) {
    draft.push({ id, label: id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) });
  }
  input.value = "";
  renderSkillsSheet();
  scheduleSaveSkills();
}

let saveSkillsTimer = null;
function scheduleSaveSkills() {
  clearTimeout(saveSkillsTimer);
  if (!draft.length) return; // guard: never save an empty skill list
  saveSkillsTimer = setTimeout(saveSkills, 400);
}

async function saveSkills() {
  try {
    const res = await fetch("/api/setSkills", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ skills: draft }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "failed");
    state.skills = data.skills;
    toast("Saved");
  } catch (e) {
    toast("Could not save: " + e.message);
  }
}

/* ---------- directions configuration ---------- */
function paintDirectionsControl() {
  $("#directions-value").textContent = directionsDraft;
  $("#directions-minus").disabled = directionsDraft <= 1;
  $("#directions-plus").disabled = directionsDraft >= state.maxDirections;
  paintSubagents(); // the note quotes the direction count
}

let saveDirectionsTimer = null;
function scheduleSaveDirections() {
  clearTimeout(saveDirectionsTimer);
  saveDirectionsTimer = setTimeout(saveDirections, 400);
}

async function saveDirections() {
  try {
    const res = await fetch("/api/setDirections", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ directions: directionsDraft }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "failed");
    state.directions = data.directions;
    toast("Saved");
  } catch (e) {
    toast("Could not save: " + e.message);
  }
}

/* ---------- run picker ---------- */
function fmtDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y || !m || !d) return String(iso);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
const runMeta = (r) =>
  [fmtDate(r.createdAt), `${(r.directions || []).length * skillsOf(r).length} variations`].filter(Boolean).join(" · ");

function buildRunPicker(runs) {
  const btn = $("#run-btn"), menu = $("#run-menu");
  const paint = () => {
    $("#run-btn-title").textContent = state.run.title || state.run.slug;
  };
  const close = () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); };
  const open = () => { menu.hidden = false; btn.setAttribute("aria-expanded", "true"); };

  menu.innerHTML = "";
  runs.forEach((r) => {
    const item = el("button", { className: "run-opt", role: "option" }, [
      el("span", { className: "run-opt__title", textContent: r.title || r.slug }),
      el("span", { className: "run-opt__meta", textContent: runMeta(r) }),
    ]);
    item.onclick = () => {
      state.run = r;
      localStorage.setItem("dl:run", r.slug);
      state.compare.clear();
      [...menu.children].forEach((c) => c.classList.toggle("is-on", c === item));
      paint(); close(); render();
    };
    item.classList.toggle("is-on", r.slug === state.run.slug);
    menu.append(item);
  });

  btn.onclick = (e) => { e.stopPropagation(); menu.hidden ? open() : close(); };
  document.addEventListener("click", (e) => { if (!$("#run-picker").contains(e.target)) close(); });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  if (runs.length < 2) btn.classList.add("is-solo");
  paint();
}

/* ---------- segmented control ---------- */
/* One thumb per .seg, moved and resized to whichever button is active. Measuring
   the real button means labels of different widths stay correct at any zoom. */
function initSeg(seg) {
  if (!seg || seg.querySelector(".seg__thumb")) return;
  const thumb = el("div", { className: "seg__thumb is-idle" });
  seg.prepend(thumb);
  seg._thumb = thumb;
  paintSeg(seg);
}

function paintSeg(seg) {
  const thumb = seg?._thumb;
  const active = seg?.querySelector("button.is-active");
  if (!thumb) return;
  [...seg.querySelectorAll("button")].forEach((b) =>
    b.setAttribute("aria-selected", String(b === active)));
  if (!active) { thumb.style.opacity = "0"; return; }
  thumb.style.opacity = "1";
  thumb.style.setProperty("--thumb-x", `${active.offsetLeft}px`);
  thumb.style.setProperty("--thumb-w", `${active.offsetWidth}px`);
  // Let the first paint land, then allow subsequent moves to animate.
  if (thumb.classList.contains("is-idle")) {
    requestAnimationFrame(() => thumb.classList.remove("is-idle"));
  }
}

const paintAllSegs = () => document.querySelectorAll(".seg").forEach(paintSeg);

/* ---------- chrome wiring ---------- */
function wireChrome() {
  initSeg($("#view-toggle"));
  initSeg($("#device-toggle"));
  $("#view-toggle").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    state.view = b.dataset.view;
    $("#view-toggle").querySelectorAll("button").forEach((c) => c.classList.toggle("is-active", c === b));
    paintSeg($("#view-toggle"));
    render();
  });
  $("#compare-clear").onclick = () => { state.compare.clear(); render(); };
  $("#compare-open").onclick = () => { state.view = "compare"; syncViewButtons(); render(); };
  $("#modal-close").onclick = closeModal;
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
  $("#apply-btn").onclick = openApplyScope;
  $("#apply-stage").onclick = applyToProject;
  $("#apply-scope-close").onclick = () => { $("#apply-scope-sheet").hidden = true; };
  $("#apply-scope-sheet").addEventListener("click", (e) => { if (e.target.id === "apply-scope-sheet") $("#apply-scope-sheet").hidden = true; });
  $("#apply-done").onclick = () => { $("#apply-sheet").hidden = true; };
  $("#skills-btn").onclick = openSkillsSheet;
  $("#skills-close").onclick = closeSkillsSheet;
  $("#skills-sheet").addEventListener("click", (e) => { if (e.target.id === "skills-sheet") closeSkillsSheet(); });
  $("#skills-add-btn").onclick = addCustomSkill;
  $("#subagents-toggle").onchange = (e) => { state.subagents = e.target.checked; paintSubagents(); scheduleSaveSubagents(); };
  $("#skills-custom").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCustomSkill(); } });
  $("#directions-minus").onclick = () => {
    if (directionsDraft <= 1) return;
    directionsDraft--; paintDirectionsControl(); scheduleSaveDirections();
  };
  $("#directions-plus").onclick = () => {
    if (directionsDraft >= state.maxDirections) return;
    directionsDraft++; paintDirectionsControl(); scheduleSaveDirections();
  };
  $("#apply-copy").onclick = async (e) => {
    try { await navigator.clipboard.writeText($("#apply-prompt").textContent); e.target.textContent = "Copied"; }
    catch { e.target.textContent = "Select & copy"; }
    setTimeout(() => (e.target.textContent = "Copy"), 1600);
  };
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#skills-sheet").hidden) { $("#skills-sheet").hidden = true; return; }
    if (!$("#apply-sheet").hidden) { $("#apply-sheet").hidden = true; return; }
    if (!$("#apply-scope-sheet").hidden) { $("#apply-scope-sheet").hidden = true; return; }
    closeModal();
  });
  window.addEventListener("resize", debounce(() => { sizeAllFrames(); paintAllSegs(); }, 120));
}
function syncViewButtons() {
  $("#view-toggle").querySelectorAll("button").forEach((c) => c.classList.toggle("is-active", c.dataset.view === state.view));
  paintSeg($("#view-toggle"));
}

/* ---------- render ---------- */
function render() {
  renderMeta();
  const stage = $("#stage"); stage.innerHTML = "";
  if (state.view === "grid") renderGrid(stage);
  else renderSelection(stage, [...state.compare]);
  updateCompareBar();
  requestAnimationFrame(sizeAllFrames);
}

function renderMeta() {
  const r = state.run;
  const skills = skillsOf(r);
  const nd = (r.directions || []).length, ns = skills.length;
  $("#run-meta").innerHTML = "";

  /* The subagent prompt is the same for every column apart from which skill it
     names, so it shows once here. Each direction is two lines and renders inline
     under its own heading, so it needs no control of its own. */
  const prompts = el("div", { className: "doc-row" });
  const promptSlot = el("div", { className: "doc-slot" });
  prompts.append(promptSlot);
  attachDoc(promptSlot, {
    path: `designs/${r.slug}/prompts/subagent.md`,
    label: "Subagent prompt",
    className: "doc--prompt",
  });

  const card = el("div", { className: "card" }, [
    el("h2", { textContent: r.title || r.slug }),
    el("p", { className: "prompt", textContent: r.prompt || "" }),
    el("div", { className: "stamp", textContent: [r.createdAt, `${nd} directions × ${ns} skill${ns === 1 ? "" : "s"} = ${nd * ns} variations`].filter(Boolean).join("  ·  ") }),
    prompts,
  ]);
  $("#run-meta").append(card);
}

/* Briefs and prompts are optional: runs generated before they existed simply
   don't have them, so a 404 means "hide the control", never an error. */
const docCache = new Map();
async function fetchDoc(path) {
  if (docCache.has(path)) return docCache.get(path);
  const p = fetch(path, { cache: "no-store" })
    .then((res) => (res.ok ? res.text() : null))
    .catch(() => null);
  docCache.set(path, p);
  return p;
}

/* The prompt is written as markdown and read by a person, so render it rather
   than dumping the source. Deliberately small: the block types Claude actually
   writes in a prompt, nothing more. Everything is built as DOM nodes — no
   innerHTML — so a stray angle bracket stays text. */
function inline(text) {
  const out = [];
  const re = /`([^`]+)`|\*\*([^*]+?)\*\*|(?:\*|_)([^*_]+?)(?:\*|_)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)));
    /* strong/em recurse so `code` nested inside bold still renders as code */
    if (m[1] != null) out.push(el("code", { textContent: m[1] }));
    else if (m[2] != null) out.push(el("strong", {}, inline(m[2])));
    else out.push(el("em", {}, inline(m[3])));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(document.createTextNode(text.slice(last)));
  return out;
}

function markdown(src) {
  const lines = src.split("\n");
  const nodes = [];
  let i = 0;
  const isBullet = (l) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(l);

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) { i++; continue; }

    if (/^```/.test(line)) {
      const body = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++;
      nodes.push(el("pre", {}, el("code", { textContent: body.join("\n") })));
      continue;
    }

    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      nodes.push(el("h" + Math.min(h[1].length + 2, 6), {}, inline(h[2].trim())));
      i++;
      continue;
    }

    if (/^\s*(?:[-*_]\s*){3,}$/.test(line)) { nodes.push(el("hr")); i++; continue; }

    if (/^\s*>/.test(line)) {
      const body = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, ""));
      nodes.push(el("blockquote", {}, markdown(body.join("\n"))));
      continue;
    }

    if (isBullet(line)) {
      const ordered = /^\s*\d+[.)]\s/.test(line);
      const list = el(ordered ? "ol" : "ul");
      while (i < lines.length && isBullet(lines[i])) {
        const item = [lines[i++].replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")];
        /* continuation lines of the same bullet */
        while (i < lines.length && lines[i].trim() && !isBullet(lines[i]) && /^\s{2,}/.test(lines[i]))
          item.push(lines[i++].trim());
        list.append(el("li", {}, inline(item.join(" "))));
      }
      nodes.push(list);
      continue;
    }

    const para = [];
    while (i < lines.length && lines[i].trim() && !isBullet(lines[i]) &&
           !/^(?:```|#{1,6}\s|\s*>)/.test(lines[i])) para.push(lines[i++].trim());
    nodes.push(el("p", {}, inline(para.join(" "))));
  }
  return nodes;
}

/* A collapsed "show the text" control that only appears once the file is known
   to exist, so the grid never renders a toggle that opens nothing. */
function attachDoc(host, { path, label, className }) {
  fetchDoc(path).then((text) => {
    if (!text || !text.trim()) return;
    const panel = el("div", { className: "doc__body", hidden: true }, [
      el("div", { className: "doc__text md" }, markdown(text.trim())),
    ]);
    const btn = el("button", {
      className: "doc__toggle", type: "button", textContent: label,
    });
    btn.setAttribute("aria-expanded", "false");
    btn.onclick = (e) => {
      e.stopPropagation();
      const open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      btn.classList.toggle("is-open", open);
    };
    host.append(el("div", { className: "doc " + (className || "") }, [btn, panel]));
  });
}

function renderGrid(stage) {
  const r = state.run;
  const skills = skillsOf(r);
  (r.directions || []).forEach((dir, i) => {
    const block = el("section", { className: "direction" });
    const letter = DIR_LETTERS[i] || String(i + 1);
    block.append(el("div", { className: "direction__head" }, [
      el("span", { className: "direction__badge" }, [
        el("span", { className: "sr-only", textContent: "Direction " }),
        document.createTextNode(letter),
      ]),
      el("h3", { className: "direction__name", textContent: dir.name || dir.id }),
      el("p", { className: "direction__summary", textContent: dir.summary || "" }),
    ]));
    const cells = el("div", { className: "cells" });
    cells.style.setProperty("--cols", Math.min(skills.length, 4));
    skills.forEach((skill) => cells.append(makeCell(r, dir, skill)));
    block.append(cells);
    stage.append(block);
  });
}

function renderSelection(stage, keys) {
  if (!keys.length) {
    stage.append(el("div", { className: "empty", textContent: "Select variations (＋) in Grid view to compare them here." }));
    return;
  }
  const grid = el("div", { className: "compare-grid" });
  keys.forEach((k) => {
    const { dir, skill } = resolveKey(k); if (!dir) return;
    grid.append(makeCell(state.run, dir, skill, true));
  });
  stage.append(grid);
}

function authorOf(skill) {
  if (skill.id === "none") return null;
  const known = state.presets.find((p) => p.id === skill.id);
  return known ? (known.author ? `by ${known.author}` : null) : "from your Claude";
}

function makeCell(run, dir, skill, big = false) {
  const k = keyOf(run, dir, skill);
  const path = pathOf(run, dir, skill);
  const inCmp = state.compare.has(k);
  const author = authorOf(skill);

  const cmpBtn = el("button", { className: "cmp" + (inCmp ? " is-on" : ""), title: "Add to compare", innerHTML: icon("plus", 16) });
  cmpBtn.onclick = (e) => { e.stopPropagation(); state.compare.has(k) ? state.compare.delete(k) : state.compare.add(k); render(); };

  /* tabindex -1: these are thumbnails, not documents. Without it, Tab walks into
     every preview and the user traverses nine whole landing pages. */
  const preview = el("iframe", { src: path, loading: "lazy", title: `${dir.name} — ${skill.label}` });
  preview.setAttribute("tabindex", "-1");
  const frame = el("div", { className: "cell__frame" }, [preview]);
  frame.onclick = () => openModal(run, dir, skill);

  const cell = el("article", { className: "cell" + (inCmp ? " is-selected" : "") + (big ? " cell--big" : "") }, [
    el("div", { className: "cell__bar" }, [
      el("div", { className: "skill-badge" }, [
        el("span", { className: "skill-badge__name", textContent: skill.label }),
        author ? el("span", { className: "skill-badge__author", textContent: author }) : null,
      ]),
      el("div", { className: "cell__actions" }, [cmpBtn]),
    ]),
    frame,
  ]);
  return cell;
}

/* ---------- iframe scaling (keeps previews interactive, not screenshots) ---------- */
function sizeAllFrames() {
  document.querySelectorAll(".cell__frame").forEach((fr) => {
    const iframe = fr.querySelector("iframe"); if (!iframe) return;
    const w = fr.clientWidth, h = fr.clientHeight;
    const scale = w / BASE_W;
    iframe.style.width = BASE_W + "px";
    iframe.style.height = h / scale + "px";
    iframe.style.transform = `scale(${scale})`;
    iframe.style.transformOrigin = "top left";
  });
}

/* ---------- modal (1:1 interactive, with device widths) ---------- */
let modalPath = "";
function openModal(run, dir, skill) {
  modalPath = pathOf(run, dir, skill);
  modalCtx = { run, dir, skill };
  $("#modal-title").textContent = `${dir.name || dir.id} — ${skill.label}`;
  $("#modal-open").href = modalPath;
  setDevice(0);
  $("#modal").hidden = false;
  document.body.style.overflow = "hidden";
  // The seg can only be measured once the modal is on screen; until then every
  // offsetWidth is 0 and the thumb would sit collapsed at the origin.
  const deviceSeg = $("#device-toggle");
  deviceSeg._thumb?.classList.add("is-idle");
  paintSeg(deviceSeg);
  window.DLEditor?.onModalOpen(modalPath);
}
function closeModal() {
  if (window.DLEditor?.blockClose()) return;
  $("#modal").hidden = true; $("#modal-stage").innerHTML = ""; document.body.style.overflow = "";
  window.DLEditor?.exit();
}
$("#device-toggle").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setDevice(+b.dataset.w, b); });
function setDevice(w, btn) {
  $("#device-toggle").querySelectorAll("button").forEach((c) => c.classList.toggle("is-active", btn ? c === btn : +c.dataset.w === w));
  paintSeg($("#device-toggle"));
  const stage = $("#modal-stage"); stage.innerHTML = "";
  const wrap = el("div", { className: "device-wrap" });
  wrap.style.width = w ? w + "px" : "100%";
  wrap.style.maxWidth = "100%";
  const frame = el("iframe", { title: "preview" });
  if (!window.DLEditor?.mountFrame(frame)) frame.src = modalPath;
  wrap.append(frame);
  stage.append(wrap);
}

/* ---------- apply to project ---------- */
let modalCtx = null;

/* Aspects reaching into markup are the only ones that need a target, so the "where"
   question stays hidden until one is picked. */
const marksUpFrom = (list) => list.some((id) => (state.aspects.find((a) => a.id === id) || {}).markup);
const pickedAspects = () => [...document.querySelectorAll("#aspects-list input[data-aspect]")]
  .filter((i) => i.checked).map((i) => i.dataset.aspect);

function renderAspects() {
  const list = $("#aspects-list");
  list.innerHTML = "";

  const row = (id, label, note, cls) => {
    const l = document.createElement("label");
    l.className = "aspect" + (cls ? " " + cls : "");
    const box = document.createElement("input");
    box.type = "checkbox"; box.checked = true;
    if (id) box.dataset.aspect = id; else box.id = "aspect-full";
    const text = document.createElement("span");
    text.className = "aspect__label"; text.textContent = label;
    l.append(box, text);
    if (note) {
      const n = document.createElement("span");
      n.className = "aspect__note"; n.textContent = note;
      l.append(n);
    }
    list.append(l);
    return box;
  };

  const full = row(null, "Full design", "", "aspect--full");
  state.aspects.forEach((a) => row(a.id, a.label, a.note, "aspect--child"));

  full.onchange = () => {
    document.querySelectorAll("#aspects-list input[data-aspect]").forEach((i) => (i.checked = full.checked));
    syncApplyForm();
  };
  list.querySelectorAll("input[data-aspect]").forEach((i) => (i.onchange = syncApplyForm));
  syncApplyForm();
}

/* Full is a summary of the children, never an independent choice. */
function syncApplyForm() {
  const picked = pickedAspects();
  const full = $("#aspect-full");
  full.checked = picked.length === state.aspects.length;
  full.indeterminate = picked.length > 0 && !full.checked;

  const needsTarget = !state.project.empty && marksUpFrom(picked);
  $("#target-row").hidden = !needsTarget;
  $("#plan-note").hidden = !needsTarget;
  $("#apply-stage").disabled = picked.length === 0;
}

function openApplyScope() {
  if (!modalCtx) return;
  $("#apply-scope-sub").textContent = `${modalCtx.dir.name} · ${modalCtx.skill.label}`;
  $("#apply-target").value = "";
  renderAspects();
  if (state.project.empty) {
    $("#apply-stage").textContent = "Scaffold this design";
    $("#target-row").hidden = true;
    $("#plan-note").hidden = true;
  } else {
    $("#apply-stage").textContent = "Stage for Claude";
  }
  $("#apply-scope-sheet").hidden = false;
}

async function applyToProject() {
  if (!modalCtx) return;
  const btn = $("#apply-stage");
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Staging…";
  try {
    const res = await fetch("/api/apply", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: modalPath, run: modalCtx.run, direction: modalCtx.dir,
        skill: { id: modalCtx.skill.id, label: modalCtx.skill.label },
        aspects: pickedAspects(),
        target: $("#target-row").hidden ? null : $("#apply-target").value,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "failed");
    $("#apply-scope-sheet").hidden = true;
    $("#apply-sub").textContent = `${modalCtx.dir.name} — ${modalCtx.skill.label}  ·  brief written to ${data.briefPath}`;
    $("#apply-prompt").textContent = "Apply the design in .design-lab/APPLY.md to this project.";
    $("#apply-sheet").hidden = false;
  } catch (e) {
    toast("Couldn't stage this design. Is the Design Lab server still running?");
  } finally {
    btn.disabled = false; btn.textContent = label;
  }
}

/* Bridge for the editor module. */
window.DL = {
  toast,
  get modalPath() { return modalPath; },
  remountStage: () => setDevice(+($("#device-toggle .is-active")?.dataset.w || 0)),
  refreshPreviews: () => render(),
};

/* ---------- helpers ---------- */
function resolveKey(k) {
  const [slug, dirId, skillId] = k.split("|");
  const run = (state.manifest.runs || []).find((r) => r.slug === slug) || state.run;
  const dir = (run.directions || []).find((d) => d.id === dirId);
  const skill = skillsOf(run).find((s) => s.id === skillId);
  return { run, dir, skill };
}
function updateCompareBar() {
  const bar = $("#compare-bar"); const n = state.compare.size;
  bar.hidden = n === 0 || state.view !== "grid";
  $("#compare-count").textContent = `${n} selected`;
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
