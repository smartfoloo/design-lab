/* Design Lab dashboard — reads designs/manifest.json and renders live previews.
   The dashboard never needs editing: new runs appear by being added to the manifest. */

const SKILLS = [
  { id: "impeccable", label: "Impeccable"},
  { id: "design-taste-frontend", label: "Taste"},
  { id: "hallmark", label: "Hallmark"},
];
const DIR_LETTERS = ["A", "B", "C", "D", "E", "F"];
const BASE_W = 1280; // virtual desktop width every thumbnail is rendered at

const state = {
  manifest: null,
  run: null,
  view: "grid",
  compare: new Set(), // keys "slug|dirId|skillId"
};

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
  wireChrome();
  try {
    const res = await fetch("designs/manifest.json", { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    state.manifest = await res.json();
  } catch (e) {
    $("#empty").textContent =
      "Could not load designs/manifest.json. Serve this folder over HTTP (e.g. `python3 -m http.server`) and reload.";
    return;
  }
  const runs = state.manifest.runs || [];
  if (!runs.length) { $("#empty").textContent = "No runs yet. Ask Claude Code for a design to generate one."; return; }

  const last = localStorage.getItem("dl:run");
  state.run = runs.find((r) => r.slug === last) || runs[0];
  buildRunPicker(runs);
  render();
}

/* ---------- run picker ---------- */
function fmtDate(iso) {
  if (!iso) return "";
  const [y, m, d] = String(iso).split("-").map(Number);
  if (!y || !m || !d) return String(iso);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
const runMeta = (r) => [fmtDate(r.createdAt), `${(r.directions || []).length * SKILLS.length} variations`].filter(Boolean).join(" · ");

function buildRunPicker(runs) {
  const btn = $("#run-btn"), menu = $("#run-menu");
  const paint = () => {
    $("#run-btn-title").textContent = state.run.title || state.run.slug;
    $("#run-btn-meta").textContent = runMeta(state.run);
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

/* ---------- chrome wiring ---------- */
function wireChrome() {
  $("#view-toggle").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    state.view = b.dataset.view;
    [...$("#view-toggle").children].forEach((c) => c.classList.toggle("is-active", c === b));
    render();
  });
  $("#compare-clear").onclick = () => { state.compare.clear(); render(); };
  $("#compare-open").onclick = () => { state.view = "compare"; syncViewButtons(); render(); };
  $("#modal-close").onclick = closeModal;
  $("#modal").addEventListener("click", (e) => { if (e.target.id === "modal") closeModal(); });
  $("#apply-btn").onclick = applyToProject;
  $("#apply-done").onclick = () => { $("#apply-sheet").hidden = true; };
  $("#apply-copy").onclick = async (e) => {
    try { await navigator.clipboard.writeText($("#apply-prompt").textContent); e.target.textContent = "Copied"; }
    catch { e.target.textContent = "Select & copy"; }
    setTimeout(() => (e.target.textContent = "Copy"), 1600);
  };
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!$("#apply-sheet").hidden) { $("#apply-sheet").hidden = true; return; }
    closeModal();
  });
  window.addEventListener("resize", debounce(sizeAllFrames, 120));
}
function syncViewButtons() { [...$("#view-toggle").children].forEach((c) => c.classList.toggle("is-active", c.dataset.view === state.view)); }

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
  $("#run-meta").innerHTML = "";
  const card = el("div", { className: "card" }, [
    el("h2", { textContent: r.title || r.slug }),
    el("p", { className: "prompt", textContent: r.prompt || "" }),
    el("div", { className: "stamp", textContent: [r.createdAt, `${(r.directions || []).length} directions × ${SKILLS.length} skills = ${(r.directions || []).length * SKILLS.length} variations`].filter(Boolean).join("  ·  ") }),
  ]);
  $("#run-meta").append(card);
}

function renderGrid(stage) {
  const r = state.run;
  (r.directions || []).forEach((dir, i) => {
    const block = el("section", { className: "direction" });
    block.append(el("div", { className: "direction__head" }, [
      el("span", { className: "direction__badge", textContent: `Direction ${DIR_LETTERS[i] || i + 1}` }),
      el("h3", { className: "direction__name", textContent: dir.name || dir.id }),
      el("p", { className: "direction__summary", textContent: dir.summary || "" }),
    ]));
    const cells = el("div", { className: "cells" });
    SKILLS.forEach((skill) => cells.append(makeCell(r, dir, skill)));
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

function makeCell(run, dir, skill, big = false) {
  const k = keyOf(run, dir, skill);
  const path = pathOf(run, dir, skill);
  const inCmp = state.compare.has(k);

  const cmpBtn = el("button", { className: "cmp" + (inCmp ? " is-on" : ""), title: "Add to compare", textContent: "＋" });
  cmpBtn.onclick = (e) => { e.stopPropagation(); state.compare.has(k) ? state.compare.delete(k) : state.compare.add(k); render(); };

  const frame = el("div", { className: "cell__frame" }, [
    el("iframe", { src: path, loading: "lazy", title: `${dir.name} — ${skill.label}` }),
  ]);
  frame.onclick = () => openModal(run, dir, skill);

  const cell = el("article", { className: "cell" + (inCmp ? " is-selected" : "") + (big ? " cell--big" : "") }, [
    el("div", { className: "cell__bar" }, [
      el("div", { className: "skill-badge", innerHTML: `${skill.label}` }),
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
  window.DLEditor?.onModalOpen(modalPath);
}
function closeModal() {
  if (window.DLEditor?.blockClose()) return;
  $("#modal").hidden = true; $("#modal-stage").innerHTML = ""; document.body.style.overflow = "";
  window.DLEditor?.exit();
}
$("#device-toggle").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setDevice(+b.dataset.w, b); });
function setDevice(w, btn) {
  [...$("#device-toggle").children].forEach((c) => c.classList.toggle("is-active", btn ? c === btn : +c.dataset.w === w));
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
async function applyToProject() {
  if (!modalCtx) return;
  const btn = $("#apply-btn");
  btn.disabled = true; btn.textContent = "Staging…";
  try {
    const res = await fetch("/api/apply", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        path: modalPath, run: modalCtx.run, direction: modalCtx.dir,
        skill: { id: modalCtx.skill.id, label: modalCtx.skill.label },
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "failed");
    $("#apply-sub").textContent = `${modalCtx.dir.name} — ${modalCtx.skill.label}  ·  brief written to ${data.briefPath}`;
    $("#apply-prompt").textContent = "Apply the design in .design-lab/APPLY.md to this project.";
    $("#apply-sheet").hidden = false;
  } catch (e) {
    alert("Could not stage this design: " + e.message);
  } finally {
    btn.disabled = false; btn.textContent = "Apply to Project";
  }
}

/* Bridge for the editor module. */
window.DL = {
  get modalPath() { return modalPath; },
  remountStage: () => setDevice(+($("#device-toggle .is-active")?.dataset.w || 0)),
  refreshPreviews: () => render(),
};

/* ---------- helpers ---------- */
function resolveKey(k) {
  const [slug, dirId, skillId] = k.split("|");
  const run = (state.manifest.runs || []).find((r) => r.slug === slug) || state.run;
  const dir = (run.directions || []).find((d) => d.id === dirId);
  const skill = SKILLS.find((s) => s.id === skillId);
  return { run, dir, skill };
}
function updateCompareBar() {
  const bar = $("#compare-bar"); const n = state.compare.size;
  bar.hidden = n === 0 || state.view !== "grid";
  $("#compare-count").textContent = `${n} selected`;
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
