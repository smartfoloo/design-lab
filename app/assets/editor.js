/* Design Lab editor — retune a design's colors and write the result back to its file.
   Colors only by design: the palette is what makes a direction comparable. */

const ed = {
  active: false, path: "", src: "", frame: null, doc: null,
  tokens: {}, dirty: false, edited: false, discovered: [],
};

const stripScripts = (html) => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
const pretty = (name) =>
  name.replace(/^--color-/, "").replace(/^--/, "").replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

/* Resolve any CSS color to #rrggbb so <input type=color> can show it. */
function toHex(doc, value) {
  try {
    const probe = doc.createElement("span");
    probe.style.color = "";
    probe.style.color = value;
    if (!probe.style.color) return null;
    doc.body.appendChild(probe);
    const rgb = doc.defaultView.getComputedStyle(probe).color;
    probe.remove();
    const m = rgb.match(/\d+/g);
    if (!m) return null;
    return "#" + m.slice(0, 3).map((x) => (+x).toString(16).padStart(2, "0")).join("");
  } catch { return null; }
}

/* Every custom property declared on :root / html that resolves to a color. */
function discoverColors(doc) {
  const found = new Map();
  for (const sheet of doc.styleSheets) {
    let rules; try { rules = sheet.cssRules; } catch { continue; }
    for (const rule of rules || []) {
      if (!rule.style || !rule.selectorText) continue;
      if (!/(^|,)\s*(:root|html)\s*($|,)/.test(rule.selectorText)) continue;
      for (const prop of rule.style) {
        if (prop.startsWith("--")) found.set(prop, rule.style.getPropertyValue(prop).trim());
      }
    }
  }
  const out = [];
  for (const [name, raw] of found) {
    if (/font|family/i.test(name) || /serif|sans|monospace/i.test(raw)) continue;
    const hex = toHex(doc, raw);
    if (hex) out.push({ name, raw, hex });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

function setDirty() { ed.dirty = true; renderFooter(); }

/* ---------- iframe mounting ---------- */
function mountFrame(frame) {
  if (!ed.active || !ed.src) return false;
  ed.frame = frame;
  frame.srcdoc = stripScripts(ed.src);
  frame.addEventListener("load", () => bindDoc(frame), { once: true });
  return true;
}

function bindDoc(frame) {
  const doc = frame.contentDocument; if (!doc) return;
  ed.doc = doc;
  doc.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); }, true);
  ed.discovered = discoverColors(doc);
  for (const [k, v] of Object.entries(ed.tokens)) doc.documentElement.style.setProperty(k, v);
  renderInspector();
}

/* ---------- inspector ---------- */
function renderInspector() {
  const box = $("#inspector");
  box.innerHTML = "";
  box.hidden = !ed.active;
  if (!ed.active) return;

  box.append(el("div", { className: "insp__head" }, [
    el("strong", { textContent: "Colors" }),
    el("span", { textContent: `${ed.discovered.length} variables` }),
  ]));

  const body = el("div", { className: "insp__body" });
  if (!ed.discovered.length) {
    body.append(el("p", { className: "insp__hint", textContent: "No color variables found. Designs must declare their palette on :root to be editable." }));
  } else {
    const group = el("div", { className: "group group--tight" });
    ed.discovered.forEach((t) => {
      const current = ed.tokens[t.name] || t.hex;
      const input = el("input", { type: "color", value: current });
      const hex = el("code", { className: "insp__hex", textContent: current });
      input.oninput = () => {
        ed.tokens[t.name] = input.value;
        hex.textContent = input.value;
        ed.doc?.documentElement.style.setProperty(t.name, input.value);
        setDirty();
      };
      group.append(el("div", { className: "group__row" }, [
        el("span", { className: "group__label", textContent: pretty(t.name) }),
        el("span", { className: "group__control" }, [hex, input]),
      ]));
    });
    body.append(group);
    const reset = el("button", { className: "ghost", textContent: "Reset unsaved changes" });
    reset.onclick = () => {
      ed.tokens = {};
      ed.discovered.forEach((t) => ed.doc?.documentElement.style.removeProperty(t.name));
      ed.dirty = false; renderInspector();
    };
    body.append(reset);
  }
  box.append(body);
  box.append(footerEl());
}

let statusMsg = "";
function footerEl() {
  const foot = el("div", { className: "insp__foot" });
  const save = el("button", { className: "primary", textContent: ed.dirty ? "Save to file" : "Saved" });
  save.disabled = !ed.dirty;
  save.onclick = doSave;
  const revert = el("button", { className: "ghost", textContent: "Reset to original" });
  revert.disabled = !ed.edited;
  revert.onclick = doRevert;
  foot.append(el("div", { className: "insp__status", textContent: statusMsg }), el("div", { className: "insp__btns" }, [revert, save]));
  return foot;
}
function renderFooter() { const old = $(".insp__foot"); if (old) old.replaceWith(footerEl()); }

/* ---------- persistence ---------- */
function buildHTML() {
  const doc = new DOMParser().parseFromString(ed.src, "text/html");
  doc.querySelectorAll("#dl-overrides").forEach((n) => n.remove());
  const toks = Object.entries(ed.tokens);
  if (toks.length) {
    const style = doc.createElement("style");
    style.id = "dl-overrides";
    style.textContent = `\n:root{${toks.map(([k, v]) => `${k}:${v}`).join(";")}}\n`;
    doc.head.appendChild(style);
  }
  return "<!doctype html>\n" + doc.documentElement.outerHTML + "\n";
}

async function post(endpoint, payload) {
  const res = await fetch(`/api/${endpoint}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "request failed");
  return data;
}

async function doSave() {
  statusMsg = "Saving…"; renderFooter();
  try {
    const html = buildHTML();
    await post("save", { path: ed.path, html });
    ed.src = html; ed.dirty = false; ed.edited = true;
    statusMsg = "Saved to file";
    renderFooter();
    window.DL.refreshPreviews();
  } catch (e) { statusMsg = "Save failed: " + e.message; renderFooter(); }
}

async function doRevert() {
  if (!confirm("Discard saved color edits and restore the original design?")) return;
  try {
    await post("revert", { path: ed.path });
    ed.tokens = {};
    ed.src = await (await fetch(ed.path + "?t=" + Date.now())).text();
    /* The original snapshot survives a reset, so resetting again stays available.
       Losing it would make the first reset the only one you ever get. */
    ed.dirty = false;
    statusMsg = "Reset to original";
    window.DL.remountStage();
    window.DL.refreshPreviews();
  } catch (e) { statusMsg = "Revert failed: " + e.message; renderFooter(); }
}

/* ---------- lifecycle ---------- */
async function enter() {
  ed.path = window.DL.modalPath;
  ed.tokens = {}; ed.dirty = false; statusMsg = "";
  try {
    ed.src = await (await fetch(ed.path + "?t=" + Date.now())).text();
    ed.edited = (await post("status", { path: ed.path })).edited;
  } catch {
    window.DL.toast("Editing needs the Design Lab server — run: npx design-lab");
    return;
  }
  ed.active = true;
  $("#edit-toggle").classList.add("is-on");
  $("#modal").classList.add("is-editing");
  window.DL.remountStage();
}

function exit() {
  if (!ed.active) return;
  ed.active = false; ed.doc = null; ed.tokens = {}; ed.dirty = false;
  $("#edit-toggle").classList.remove("is-on");
  $("#modal").classList.remove("is-editing");
  $("#inspector").hidden = true;
}

window.DLEditor = {
  mountFrame, exit,
  onModalOpen() { if (ed.active) exit(); },
  blockClose() {
    if (ed.active && ed.dirty) return !confirm("You have unsaved color changes. Close anyway?");
    return false;
  },
};

$("#edit-toggle").onclick = () => {
  if (ed.active) { if (!window.DLEditor.blockClose()) { exit(); window.DL.remountStage(); } }
  else enter();
};
