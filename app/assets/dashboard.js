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
  skills: LEGACY_SKILLS,   // configured for the next run
  presets: [],
  max: 6,
  directions: 3,           // configured for the next run
  maxDirections: 6,
  subagents: true,         // one subagent per skill on the next run
  selection: null,         // the design the user picked, for Claude to act on
  onboarding: false,       // this machine has never had defaults saved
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

const pathOf = (run, dir, skill) =>
  `designs/${run.slug}/${dir.id}/${skill.id}/index.html`;

/* ---------- boot ---------- */
init();
async function init() {
  paintStaticIcons();
  wireChrome();
  await Promise.all([loadConfig(), loadSelection()]);
  if (state.onboarding) openOnboarding();
  try {
    const res = await fetch("designs/manifest.json", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    state.manifest = await res.json();
  } catch (e) {
    $("#empty").textContent = "Could not load designs. Start the dashboard with: npx design-lab";
    $("#status").textContent = "The Design Lab server isn't running. Start it with: npx design-lab";
    return;
  }
  const runs = state.manifest.runs || [];
  if (!runs.length) {
    $("#empty").textContent = "No runs yet. Ask Claude Code or Codex for a design to generate one.";
    paintStatus();
    return;
  }

  const last = localStorage.getItem("dl:run");
  state.run = runs.find((r) => r.slug === last) || runs[0];
  buildRunPicker(runs);
  render();
}

/* ---------- static icons ---------- */
/* One size for every icon, everywhere — the icon() default. Where a control is
   too small to take a 22px glyph at face value (the stepper's arrow
   compartment), CSS scales the rendered size down; the source size stays
   consistent so the glyphs are never stretched or squashed relative to their
   own viewBox. */
function paintStaticIcons() {
  $("#skills-btn").innerHTML = icon("settings");
  $(".run-picker__chev").innerHTML = icon("chevron");
  $("#edit-toggle").innerHTML = icon("edit");
  $("#modal-open").innerHTML = icon("open");
  $("#modal-close").innerHTML = icon("close");
  $("#skills-close").innerHTML = icon("close");
  $("#picked-close").innerHTML = icon("close");
  $("#directions-plus").innerHTML = icon("chevron");   // rotated up in CSS
  $("#directions-minus").innerHTML = icon("chevron");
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
    state.onboarding = !!cfg.onboarding;
  } catch { /* offline preview: keep defaults */ }
}

/* The design the user last picked, so a pick survives a reload. */
async function loadSelection() {
  try {
    const res = await fetch("/api/selection", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    state.selection = (await res.json()).selection || null;
  } catch { /* offline preview: keep defaults */ }
}

/* ---------- the status line ---------- */
/* One line that always answers "what do I do now". Every state has an answer, so
   there is nothing to teach and nothing to dismiss. */
function paintStatus() {
  const node = $("#status");
  if (!node) return;
  const runs = state.manifest?.runs || [];

  if (!runs.length) {
    node.textContent = 'Ask Claude Code or Codex for a design, try "landing page for a running-shoe brand"';
    return;
  }
  const { done, total } = buildCounts();
  if (total && done < total) {
    node.textContent = `Building ${done} of ${total}...`;
    return;
  }
  const s = state.selection;
  node.textContent = s
    ? `${s.direction.name}, ${s.skill.label} is picked. Now say "apply this" or "make it denser"`
    : "Click a design, then Use this design";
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
/* Only the explicit close button and finishing onboarding may hide this sheet.
   While onboarding, that button is itself hidden, so there's nothing left to
   click that closes it early — the machine has to leave with a saved default. */
function closeSkillsSheet() { if (!state.onboarding) $("#skills-sheet").hidden = true; }

/* Same sheet, first-run framing: the picker is exactly what Settings shows,
   because there's nothing to teach that isn't already on screen — just no way
   out except saving a choice. */
function openOnboarding() {
  $("#skills-sheet-title").textContent = "Welcome to Design Lab";
  $("#skills-sheet-intro").hidden = false;
  $("#skills-close").hidden = true;
  $("#onboarding-done").hidden = false;
  openSkillsSheet();
}
function exitOnboarding() {
  state.onboarding = false;
  $("#skills-sheet-title").textContent = "Settings";
  $("#skills-sheet-intro").hidden = true;
  $("#skills-close").hidden = false;
  $("#onboarding-done").hidden = true;
}

async function finishOnboarding() {
  const btn = $("#onboarding-done");
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Saving…";
  try {
    const res = await fetch("/api/onboard", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ skills: draft, directions: directionsDraft, subagents: state.subagents }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "failed");
    state.skills = data.skills; state.directions = data.directions; state.subagents = data.subagents;
    exitOnboarding();
    $("#skills-sheet").hidden = true;
    toast("Saved as your default for every project");
  } catch (e) {
    toast("Could not save: " + e.message);
  } finally {
    btn.disabled = false; btn.textContent = label;
  }
}

function renderSkillsSheet() {
  const list = $("#skills-list");
  list.innerHTML = "";

  const inDraft = (id) => draft.some((d) => d.id === id);

  const known = new Set(state.presets.map((p) => p.id));
  const custom = draft.filter((d) => !known.has(d.id));

  [...state.presets, ...custom.map((c) => ({ ...c, blurb: "Installed in your Claude Code or Codex setup." }))]
    .forEach((entry) => {
      const on = inDraft(entry.id);
      const isCustom = !known.has(entry.id);
      const authorText = isCustom ? "from your setup" : (entry.author ? `by ${entry.author}` : null);
      const box = el("input", { type: "checkbox", checked: on, className: "sr-only" });
      const row = el("label", { className: "group__row" }, [
        el("span", { className: "group__text" }, [
          el("span", { className: "group__label" }, [
            document.createTextNode(entry.label + " "),
            authorText ? el("span", { className: "group__author", textContent: authorText }) : null,
          ]),
          el("span", { className: "group__desc", textContent: entry.blurb || "" }),
          weightOf(entry, isCustom),
        ]),
        el("div", { className: "group__control" }, [box, el("span", { className: "check", "aria-hidden": "true" })]),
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

  renderAddSkill();
  paintSkillsCount();
}

/* How much instruction the skill actually loads. Its own line under the blurb
   rather than a suffix on it: the blurb is a sentence, and hanging a second
   clause off its full stop read as one run-on. Rough on purpose — the point is
   the order of magnitude, since that's what separates a light skill from one
   that dominates the subagent's context. */
function weightOf(entry, isCustom) {
  if (isCustom || entry.id === "none") return null;
  if (!entry.size) {
    return el("span", { className: "group__meta is-danger", textContent: "Not installed in Claude Code or Codex" });
  }
  const k = entry.size / 1000;
  const shown = k >= 10 ? `${Math.round(k)}k` : `${k.toFixed(1)}k`;
  return el("span", { className: "group__meta", textContent: `~${shown} characters of instructions` });
}

/* Deliberately outside the group: this isn't one more option in the list, it's
   how you add options to it. The Add button only appears once there's
   something to submit, so the resting state is just an input. */
function renderAddSkill() {
  const host = $("#skills-add");
  host.innerHTML = "";
  const input = el("input", { id: "skills-custom", type: "text", placeholder: "Add a skill by name, e.g. frontend-design" });
  const btn = el("button", { id: "skills-add-btn", className: "ghost", textContent: "Add", hidden: true });
  btn.onclick = addCustomSkill;
  input.addEventListener("input", () => { btn.hidden = !input.value.trim(); });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCustomSkill(); } });
  host.append(input, btn);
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
    : `The agent builds all ${nd * ns} design${nd * ns === 1 ? "" : "s"} in one context. Cheaper, but later designs drift toward earlier ones.`;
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
  $("#directions-value").value = directionsDraft;
  $("#directions-minus").disabled = directionsDraft <= 1;
  $("#directions-plus").disabled = directionsDraft >= state.maxDirections;
  paintSubagents(); // the note quotes the direction count
}

/* Typed input, so it needs its own clamp — the buttons can only ever land on
   an in-range value, but a keyboard can type anything, including nothing.
   An empty or non-numeric field reverts to the last committed value rather
   than falling through to Number("") === 0 and jumping to the floor. */
function commitDirectionsInput(raw) {
  const trimmed = raw.trim();
  const n = trimmed === "" ? NaN : Math.round(Number(trimmed));
  directionsDraft = Number.isFinite(n) ? Math.min(state.maxDirections, Math.max(1, n)) : directionsDraft;
  paintDirectionsControl();
  scheduleSaveDirections();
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
  initSeg($("#device-toggle"));
  $("#modal-close").onclick = closeModal;
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
  $("#apply-btn").onclick = selectDesign;
  $("#skills-btn").onclick = openSkillsSheet;
  $("#skills-close").onclick = closeSkillsSheet;
  $("#skills-sheet").addEventListener("click", (e) => { if (e.target.id === "skills-sheet") closeSkillsSheet(); });
  $("#onboarding-done").onclick = finishOnboarding;
  $("#picked-close").onclick = closePickedSheet;
  $("#picked-done").onclick = closePickedSheet;
  $("#picked-sheet").addEventListener("click", (e) => { if (e.target.id === "picked-sheet") closePickedSheet(); });
  $("#subagents-toggle").onchange = (e) => { state.subagents = e.target.checked; paintSubagents(); scheduleSaveSubagents(); };
  $("#directions-minus").onclick = () => {
    if (directionsDraft <= 1) return;
    directionsDraft--; paintDirectionsControl(); scheduleSaveDirections();
  };
  $("#directions-plus").onclick = () => {
    if (directionsDraft >= state.maxDirections) return;
    directionsDraft++; paintDirectionsControl(); scheduleSaveDirections();
  };
  $("#directions-value").addEventListener("input", (e) => {
    e.target.value = e.target.value.replace(/[^0-9]/g, "");
  });
  $("#directions-value").addEventListener("blur", (e) => commitDirectionsInput(e.target.value));
  $("#directions-value").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); e.target.blur(); }
  });
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#picked-sheet").hidden) { closePickedSheet(); return; }
    if (!$("#skills-sheet").hidden) { closeSkillsSheet(); return; }
    closeModal();
  });
  window.addEventListener("resize", debounce(() => { sizeAllFrames(); paintAllSegs(); }, 120));
}
/* ---------- render ---------- */
function render() {
  renderMeta();
  const stage = $("#stage"); stage.innerHTML = "";
  renderGrid(stage);
  markPicked();
  requestAnimationFrame(sizeAllFrames);
  if (isBuilding(state.run)) { startPolling(); fillPending(); }
  else stopPolling();
  paintStatus();
}

/* ---------- live fill-in while a run builds ---------- */
/* The workflow registers the run before spawning subagents, so the grid can show
   its real shape immediately and swap each tile in as its file lands. */
const isBuilding = (run) => run?.status === "generating";
const shapeOf = (r) => `${r?.slug}:${(r?.directions || []).length}x${skillsOf(r).length}`;
const buildCounts = () => ({
  done: document.querySelectorAll(".cell").length - document.querySelectorAll(".cell--pending").length,
  total: document.querySelectorAll(".cell").length,
});

let pollTimer = null;
function startPolling() { if (!pollTimer) pollTimer = setInterval(poll, 2000); }
function stopPolling() { clearInterval(pollTimer); pollTimer = null; }

async function poll() {
  try {
    const res = await fetch("designs/manifest.json", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    state.manifest = await res.json();
  } catch { return; }

  const fresh = (state.manifest.runs || []).find((r) => r.slug === state.run?.slug);
  if (!fresh) return;
  /* Only a change of shape justifies a full re-render — anything else would reload
     every iframe on the page every two seconds. */
  const reshaped = shapeOf(fresh) !== shapeOf(state.run);
  state.run = fresh;
  if (reshaped) return render();

  const pending = await fillPending();
  paintStatus();
  if (!isBuilding(fresh) && !pending) stopPolling();
}

/* Swap each skeleton for its live preview once the file exists. Returns how many
   tiles are still waiting. */
async function fillPending() {
  await Promise.all([...document.querySelectorAll(".cell--pending")].map(async (cell) => {
    try {
      const res = await fetch(cell.dataset.path, { method: "HEAD", cache: "no-store" });
      if (res.ok) fillCell(cell);
    } catch { /* not there yet */ }
  }));
  const left = document.querySelectorAll(".cell--pending").length;
  paintStatus();
  return left;
}

function fillCell(cell) {
  const frame = cell.querySelector(".cell__frame");
  frame.innerHTML = "";
  frame.append(previewFrame(cell.dataset.path, cell.dataset.title));
  cell.classList.remove("cell--pending");
  const open = cell.querySelector(".cell__open");
  if (open) open.hidden = false;
  requestAnimationFrame(sizeAllFrames);
}

/* ---------- the picked design ---------- */
function markPicked() {
  const s = state.selection;
  const key = s && s.run.slug === state.run?.slug ? `${s.direction.id}/${s.skill.id}` : null;
  document.querySelectorAll(".cell").forEach((c) => {
    c.classList.toggle("is-picked", !!key && c.dataset.cell === key);
  });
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

function authorOf(skill) {
  if (skill.id === "none") return null;
  const known = state.presets.find((p) => p.id === skill.id);
  return known ? (known.author ? `by ${known.author}` : null) : "from your setup";
}

/* tabindex -1: these are thumbnails, not documents. Without it, Tab walks into
   every preview and the user traverses nine whole landing pages. */
function previewFrame(path, title) {
  const preview = el("iframe", { src: path, loading: "lazy", title });
  preview.setAttribute("tabindex", "-1");
  return preview;
}

function makeCell(run, dir, skill) {
  const path = pathOf(run, dir, skill);
  const author = authorOf(skill);
  const title = `${dir.name} — ${skill.label}`;
  const pending = isBuilding(run);

  const openBtn = el("a", {
    className: "cell__open", href: path, target: "_blank", rel: "noopener",
    title: "Open in new tab", "aria-label": "Open in new tab", innerHTML: icon("open"),
    hidden: pending,
  });
  openBtn.onclick = (e) => e.stopPropagation(); // don't also trigger the modal underneath

  const frame = el("div", { className: "cell__frame" }, [
    pending ? el("div", { className: "cell__skeleton" }) : previewFrame(path, title),
  ]);
  // Read the state at click time, not render time: a pending tile becomes clickable
  // the moment its file lands, without being rebuilt.
  frame.onclick = () => { if (!cell.classList.contains("cell--pending")) openModal(run, dir, skill); };

  const cell = el("article", { className: "cell" + (pending ? " cell--pending" : "") }, [
    el("div", { className: "cell__bar" }, [
      el("div", { className: "skill-badge" }, [
        el("span", { className: "skill-badge__name", textContent: skill.label }),
        author ? el("span", { className: "skill-badge__author", textContent: author }) : null,
      ]),
      el("div", { className: "cell__actions" }, [openBtn]),
    ]),
    frame,
  ]);
  cell.dataset.path = path;
  cell.dataset.title = title;
  cell.dataset.cell = `${dir.id}/${skill.id}`;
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

/* ---------- picking a design ---------- */
let modalCtx = null;

/* The dashboard's whole job. It knows which design the user is looking at; the
   scope questions, the plan and the edits all belong to Claude, which asks for
   what it needs and reads the file itself. */
async function selectDesign() {
  if (!modalCtx) return;
  const btn = $("#apply-btn");
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = "Picking…";
  try {
    const res = await fetch("/api/select", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: modalPath, run: modalCtx.run, direction: modalCtx.dir,
        skill: { id: modalCtx.skill.id, label: modalCtx.skill.label },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "failed");
    state.selection = data.selection;
    closeModal();
    markPicked();
    paintStatus();
    openPickedSheet(data.selection);
  } catch (e) {
    toast("Couldn't pick this design. Is the Design Lab server still running?");
  } finally {
    btn.disabled = false; btn.textContent = label;
  }
}

/* The moment the pick actually lands, not a toast that's gone before it's
   read. Nothing in this sheet is a control — it exists to hand the user back
   to the conversation with Claude, with a few real example phrasings instead
   of "figure out what to say next" as homework. */
function openPickedSheet(selection) {
  $("#picked-sub").textContent =
    `${selection.direction.name}, ${selection.skill.label} — saved. Nothing in your project has changed yet.`;
  $("#picked-sheet").hidden = false;
}
function closePickedSheet() { $("#picked-sheet").hidden = true; }

/* Bridge for the editor module. */
window.DL = {
  toast,
  get modalPath() { return modalPath; },
  remountStage: () => setDevice(+($("#device-toggle .is-active")?.dataset.w || 0)),
  refreshPreviews: () => render(),
};

/* ---------- helpers ---------- */
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
