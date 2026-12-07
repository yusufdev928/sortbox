import {
  getDatabases, saveDatabases, getSettings, saveSettings, getAllNotes, updateNote, deleteNote,
  moveAllNotes, clearAndImport, blobToDataUrl, dataUrlToBlob, newId
} from "./store.js";

const $ = (id) => document.getElementById(id);
const state = { databases: [], settings: null, notes: [], view: "all", query: "", expanded: new Set(), editing: null };

// ---------- helpers ----------

let toastTimer;
function toast(msg, isError = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (isError ? " error" : "");
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2400);
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "style") n.setAttribute("style", v);
    else if (k.startsWith("on")) n[k] = v;
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k instanceof Node ? k : String(k));
  return n;
}

const dbById = (id) => state.databases.find((d) => d.id === id);

function fmtDate(ts) {
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleString([], { month: "short", day: "numeric", year: sameYear ? undefined : "numeric", hour: "numeric", minute: "2-digit" });
}

function download(filename, blob) {
  const a = el("a", { href: URL.createObjectURL(blob), download: filename });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function visibleNotes() {
  const q = state.query.trim().toLowerCase();
  return state.notes.filter((n) => {
    if (state.view !== "all" && n.db !== state.view) return false;
    if (!q) return true;
    return [n.title, n.text, n.summary, (n.tags || []).join(" "), n.source?.title, n.source?.url]
      .filter(Boolean).join("\n").toLowerCase().includes(q);
  });
}

// ---------- routing ----------

function route() {
  const h = location.hash.replace(/^#/, "");
  if (h === "settings") state.view = "settings";
  else if (h.startsWith("db-") && dbById(h.slice(3))) state.view = h.slice(3);
  else state.view = "all";
  render();
}
window.addEventListener("hashchange", route);

// ---------- sidebar ----------

function renderNav() {
  const nav = $("nav");
  nav.innerHTML = "";
  const counts = {};
  for (const n of state.notes) counts[n.db] = (counts[n.db] || 0) + 1;

  const item = (id, label, color, count, hash) =>
    el("button", {
      class: "nav", style: `--c:${color}`, "aria-current": String(state.view === id),
      onclick: () => (location.hash = hash)
    }, color !== "transparent" ? el("span", { class: "dot" }) : null, label, el("span", { class: "count" }, count));

  nav.append(item("all", "All notes", "transparent", state.notes.length, ""));
  for (const d of state.databases) nav.append(item(d.id, d.name, d.color, counts[d.id] || 0, "db-" + d.id));
  $("navSettings").setAttribute("aria-current", String(state.view === "settings"));
}
$("navSettings").onclick = () => (location.hash = "settings");

// ---------- library ----------

function noteCard(n) {
  const d = dbById(n.db) || { name: n.db, color: "#7a8691" };
  if (state.editing === n.id) return editCard(n, d);

  const expanded = state.expanded.has(n.id);
  const longText = (n.text || "").length > 420 || (n.text || "").split("\n").length > 6;

  const moveSel = el("select", { class: "select", "aria-label": "Move to database" },
    state.databases.map((x) => el("option", { value: x.id, selected: x.id === n.db }, x.name)));
  moveSel.onchange = async () => {
    await updateNote(n.id, { db: moveSel.value });
    toast("Moved to " + dbById(moveSel.value).name);
    await reload();
  };

  const del = el("button", { class: "btn small danger" }, "Delete");
  let armTimer;
  del.onclick = async () => {
    if (!del.classList.contains("armed")) {
      del.classList.add("armed");
      del.textContent = "Click again to delete";
      armTimer = setTimeout(() => { del.classList.remove("armed"); del.textContent = "Delete"; }, 3000);
      return;
    }
    clearTimeout(armTimer);
    await deleteNote(n.id);
    toast("Deleted");
    await reload();
  };

  const copy = el("button", { class: "btn small" }, "Copy");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText((n.title ? n.title + "\n\n" : "") + (n.text || ""));
      toast("Copied");
    } catch { toast("Copy failed", true); }
  };

  const edit = el("button", { class: "btn small" }, "Edit");
  edit.onclick = () => { state.editing = n.id; renderList(); };

  const imgs = (n.images || []).map((b, i) => {
    const img = el("img", { alt: "Screenshot " + (i + 1), loading: "lazy" });
    img.src = URL.createObjectURL(b);
    img.onclick = () => { $("lightboxImg").src = img.src; $("lightbox").hidden = false; };
    return img;
  });

  return el("article", { class: "card" },
    el("div", { class: "card-top" },
      el("span", { class: "pill", style: `--c:${d.color}` }, d.name),
      el("h2", {}, n.title || "Untitled")),
    el("div", { class: "meta" },
      el("span", {}, fmtDate(n.created)),
      n.source?.url ? el("a", { href: n.source.url, target: "_blank", rel: "noopener", title: n.source.url }, n.source.title || n.source.url) : null),
    n.summary ? el("div", { class: "summary" }, n.summary) : null,
    n.text ? el("div", { class: "body" + (longText && !expanded ? " clamp" : "") }, n.text) : null,
    longText ? el("button", { class: "more", onclick: () => { expanded ? state.expanded.delete(n.id) : state.expanded.add(n.id); renderList(); } }, expanded ? "Show less" : "Show more") : null,
    imgs.length ? el("div", { class: "imgs" }, imgs) : null,
    (n.tags || []).length ? el("div", { class: "tags" }, n.tags.map((t) => el("span", { class: "tag" }, t))) : null,
    el("div", { class: "card-actions" }, moveSel, edit, copy, del)
  );
}

function editCard(n, d) {
  const title = el("input", { class: "input", id: "edit-title-" + n.id, value: n.title || "" });
  const text = el("textarea", { class: "textarea", id: "edit-text-" + n.id, rows: 10 });
  text.value = n.text || "";
  const tags = el("input", { class: "input", id: "edit-tags-" + n.id, value: (n.tags || []).join(", "), placeholder: "comma, separated" });
  const save = el("button", { class: "btn primary small" }, "Save");
  save.onclick = async () => {
    await updateNote(n.id, {
      title: title.value.trim() || "Untitled",
      text: text.value,
      tags: tags.value.split(",").map((t) => t.trim()).filter(Boolean)
    });
    state.editing = null;
    toast("Saved");
    await reload();
  };
  const cancel = el("button", { class: "btn small" }, "Cancel");
  cancel.onclick = () => { state.editing = null; renderList(); };
  return el("article", { class: "card" },
    el("div", { class: "card-top" }, el("span", { class: "pill", style: `--c:${d.color}` }, d.name)),
    el("div", { class: "field" }, el("label", { class: "label", for: title.id }, "Title"), title),
    el("div", { class: "field" }, el("label", { class: "label", for: text.id }, "Note"), text),
    el("div", { class: "field" }, el("label", { class: "label", for: tags.id }, "Tags"), tags),
    el("div", { class: "card-actions" }, save, cancel)
  );
}

function renderList() {
  const list = $("list");
  list.innerHTML = "";
  const notes = visibleNotes();
  if (!notes.length) {
    const msg = state.notes.length === 0
      ? "No notes yet. Click the Sortbox icon in your toolbar (or press Ctrl+Shift+Y), paste text or a screenshot, and hit Save. You can also highlight text on any page, right-click, and choose Send to Sortbox."
      : state.query ? "Nothing matches that search." : "Nothing filed here yet.";
    list.append(el("p", { class: "empty" }, msg));
    return;
  }
  for (const n of notes) list.append(noteCard(n));
}

$("search").addEventListener("input", (e) => { state.query = e.target.value; renderList(); });
$("lightbox").onclick = () => ($("lightbox").hidden = true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("lightbox").hidden = true; });

$("exportMd").onclick = () => {
  const notes = visibleNotes();
  if (!notes.length) return toast("Nothing to export", true);
  const viewName = state.view === "all" ? "All notes" : dbById(state.view).name;
  const lines = [`# ${viewName}`, ""];
  for (const n of notes) {
    lines.push(`## ${n.title || "Untitled"}`);
    const meta = [`*${fmtDate(n.created)}*`, `Database: ${dbById(n.db)?.name || n.db}`];
    if (n.tags?.length) meta.push("Tags: " + n.tags.join(", "));
    lines.push(meta.join(" · "));
    if (n.source?.url) lines.push(`Source: [${n.source.title || n.source.url}](${n.source.url})`);
    if (n.summary) lines.push("", "> " + n.summary);
    if (n.text) lines.push("", n.text);
    if (n.images?.length) lines.push("", `(${n.images.length} screenshot${n.images.length > 1 ? "s" : ""} in Sortbox)`);
    lines.push("", "---", "");
  }
  const stamp = new Date().toISOString().slice(0, 10);
  download(`sortbox-${viewName.toLowerCase().replace(/\s+/g, "-")}-${stamp}.md`, new Blob([lines.join("\n")], { type: "text/markdown" }));
};

// ---------- settings ----------

let draftDbs = [];

function renderSettings() {
  const rows = $("dbRows");
  rows.innerHTML = "";
  draftDbs.forEach((d, i) => {
    const color = el("input", { type: "color", value: d.color, "aria-label": "Color", id: "c-" + d.id });
    color.oninput = () => (d.color = color.value);
    const name = el("input", { class: "input", value: d.name, "aria-label": "Name", id: "n-" + d.id });
    name.oninput = () => { d.name = name.value; renderFallback(); };
    const kw = el("textarea", { class: "textarea", "aria-label": "Keywords", id: "k-" + d.id, placeholder: "Keywords, comma separated" });
    kw.value = (d.keywords || []).join(", ");
    kw.oninput = () => (d.keywords = kw.value.split(",").map((s) => s.trim()).filter(Boolean));
    const del = el("button", { class: "btn small danger", disabled: draftDbs.length <= 1 }, "Delete");
    let armTimer;
    del.onclick = async () => {
      const count = state.notes.filter((n) => n.db === d.id).length;
      if (!del.classList.contains("armed")) {
        del.classList.add("armed");
        del.textContent = count ? `Move ${count} note${count > 1 ? "s" : ""} and delete` : "Click to confirm";
        armTimer = setTimeout(() => { del.classList.remove("armed"); del.textContent = "Delete"; }, 3500);
        return;
      }
      clearTimeout(armTimer);
      draftDbs.splice(i, 1);
      let fb = $("fallback").value;
      if (fb === d.id || !draftDbs.some((x) => x.id === fb)) fb = draftDbs[0].id;
      await moveAllNotes(d.id, fb);
      await saveDatabases(draftDbs);
      await saveSettings({ fallbackDb: fb });
      toast(`Deleted ${d.name}${count ? "; notes moved to " + dbById(fb)?.name : ""}`);
      await reload();
    };
    rows.append(el("div", { class: "dbrow" }, color, name, kw, del));
  });
  renderFallback();
  $("aiEnabled").checked = !!state.settings.aiEnabled;
  $("apiKey").value = state.settings.apiKey || "";
  $("model").value = state.settings.model || "";
}

function renderFallback() {
  const sel = $("fallback");
  const cur = sel.value || state.settings.fallbackDb;
  sel.innerHTML = "";
  for (const d of draftDbs) sel.append(el("option", { value: d.id, selected: d.id === cur }, d.name || "(unnamed)"));
}

$("addDb").onclick = () => {
  const palette = ["#b8486a", "#2f8f9d", "#8a5cc2", "#5f8f2f", "#c25a2f"];
  draftDbs.push({ id: "db" + newId(), name: "New database", color: palette[draftDbs.length % palette.length], keywords: [] });
  renderSettings();
  const last = $("dbRows").lastElementChild?.querySelector("input.input");
  last?.focus();
  last?.select();
};

$("saveSettings").onclick = async () => {
  if (draftDbs.some((d) => !d.name.trim())) return toast("Every database needs a name", true);
  draftDbs.forEach((d) => (d.name = d.name.trim()));
  await saveDatabases(draftDbs);
  const key = $("apiKey").value.trim();
  const aiEnabled = $("aiEnabled").checked;
  if (aiEnabled && !key) toast("Add an API key to use Sort with Claude", true);
  state.settings = await saveSettings({
    fallbackDb: $("fallback").value,
    aiEnabled,
    apiKey: key,
    model: $("model").value.trim() || "claude-haiku-5-5"
  });
  if (!(aiEnabled && !key)) toast("Settings saved");
  await reload();
};

$("backup").onclick = async () => {
  const notes = await getAllNotes();
  const out = [];
  for (const n of notes) out.push({ ...n, images: await Promise.all((n.images || []).map(blobToDataUrl)) });
  const { apiKey, ...safeSettings } = state.settings;
  const payload = { app: "sortbox", version: 1, exported: new Date().toISOString(), databases: state.databases, settings: safeSettings, notes: out };
  download(`sortbox-backup-${new Date().toISOString().slice(0, 10)}.json`, new Blob([JSON.stringify(payload)], { type: "application/json" }));
};

const restoreBtn = $("restoreBtn");
restoreBtn.onclick = () => $("restoreFile").click();
$("restoreFile").onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== "sortbox" || !Array.isArray(data.notes)) throw new Error("That file isn't a Sortbox backup.");
    const notes = [];
    for (const n of data.notes) notes.push({ ...n, images: await Promise.all((n.images || []).map(dataUrlToBlob)) });
    await clearAndImport(notes);
    if (Array.isArray(data.databases) && data.databases.length) await saveDatabases(data.databases);
    if (data.settings) await saveSettings({ fallbackDb: data.settings.fallbackDb, model: data.settings.model });
    toast(`Restored ${notes.length} notes`);
    await reload();
  } catch (err) {
    toast(err.message || "Restore failed", true);
  }
};

// ---------- main ----------

function render() {
  renderNav();
  const settings = state.view === "settings";
  $("libraryView").hidden = settings;
  $("settingsView").hidden = !settings;
  if (settings) {
    draftDbs = structuredClone(state.databases);
    renderSettings();
    document.title = "Sortbox Settings";
  } else {
    const d = dbById(state.view);
    $("viewTitle").textContent = d ? d.name : "All notes";
    document.title = d ? `${d.name} · Sortbox` : "Sortbox Library";
    renderList();
  }
}

async function reload() {
  state.databases = await getDatabases();
  state.settings = await getSettings();
  state.notes = await getAllNotes();
  route();
}

// Pick up notes saved from the popup while this tab is open.
function refreshIfIdle() {
  if (document.visibilityState === "visible" && state.view !== "settings" && !state.editing) reload();
}
document.addEventListener("visibilitychange", refreshIfIdle);
window.addEventListener("focus", refreshIfIdle);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.databases && state.view !== "settings") reload();
});

reload();
