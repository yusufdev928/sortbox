import { getDatabases, getSettings, addNote, blobToDataUrl, dataUrlToBlob } from "./store.js";
import { keywordSort, makeTitle, smartSort } from "./classify.js";

const $ = (id) => document.getElementById(id);
const els = {
  text: $("text"), drop: $("drop"), thumbs: $("thumbs"), dbs: $("dbs"), why: $("why"),
  title: $("title"), tags: $("tags"), summary: $("summary"), srcRow: $("srcRow"),
  includeSrc: $("includeSrc"), srcLabel: $("srcLabel"), err: $("err"), save: $("save"),
  smart: $("smartSort"), capture: $("captureTab"), pick: $("pickImage"), file: $("fileInput"),
  clear: $("clear"), toast: $("toast")
};

const state = {
  databases: [],
  settings: null,
  images: [], // Blob[]
  db: null,
  dbLocked: false,
  summary: "",
  source: null // {url, title}
};

// ---------- rendering ----------

function renderDbs() {
  els.dbs.innerHTML = "";
  for (const d of state.databases) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "dbchip";
    b.role = "radio";
    b.style.setProperty("--c", d.color);
    b.textContent = d.name;
    b.setAttribute("aria-checked", String(d.id === state.db));
    b.onclick = () => {
      state.db = d.id;
      state.dbLocked = true;
      renderDbs();
      els.why.textContent = "You picked this.";
      persistDraft();
    };
    els.dbs.append(b);
  }
}

function renderThumbs() {
  els.thumbs.innerHTML = "";
  els.thumbs.hidden = state.images.length === 0;
  state.images.forEach((blob, i) => {
    const wrap = document.createElement("div");
    wrap.className = "thumb";
    const img = document.createElement("img");
    img.src = URL.createObjectURL(blob);
    img.alt = "Screenshot " + (i + 1);
    const x = document.createElement("button");
    x.type = "button";
    x.textContent = "×";
    x.title = "Remove";
    x.onclick = () => {
      state.images.splice(i, 1);
      renderThumbs();
      suggest();
      persistDraft();
    };
    wrap.append(img, x);
    els.thumbs.append(wrap);
  });
}

function renderSummary() {
  els.summary.hidden = !state.summary;
  els.summary.textContent = state.summary;
}

function showError(msg) {
  els.err.hidden = !msg;
  els.err.textContent = msg || "";
}

let toastTimer;
function toast(msg, isError = false) {
  els.toast.textContent = msg;
  els.toast.className = "toast" + (isError ? " error" : "");
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (els.toast.hidden = true), 2200);
}

// ---------- suggestion ----------

function autoTitle() {
  return makeTitle(els.text.value, state.source?.title, state.images.length > 0);
}

function suggest() {
  els.title.placeholder = autoTitle();
  if (state.dbLocked) return;
  const hay = [els.text.value, els.title.value, els.tags.value, state.source?.title].filter(Boolean).join("\n");
  const r = keywordSort(hay, state.databases, state.settings.fallbackDb);
  state.db = r.db;
  renderDbs();
  const hits = r.matched[r.db] || [];
  if (!hay.trim() && !state.images.length) els.why.textContent = "";
  else if (hits.length) els.why.textContent = "Matched: " + hits.slice(0, 5).join(", ");
  else els.why.textContent = "No keywords matched. Pick one, or use Sort with Claude.";
}

let suggestTimer;
function suggestSoon() {
  clearTimeout(suggestTimer);
  suggestTimer = setTimeout(suggest, 120);
}

// ---------- draft (survives the popup closing) ----------

let draftTimer;
function persistDraft() {
  clearTimeout(draftTimer);
  draftTimer = setTimeout(async () => {
    const base = {
      text: els.text.value, title: els.title.value, tags: els.tags.value,
      db: state.db, dbLocked: state.dbLocked, summary: state.summary,
      includeSrc: els.includeSrc.checked
    };
    try {
      const images = await Promise.all(state.images.map(blobToDataUrl));
      await chrome.storage.session.set({ draft: { ...base, images } });
    } catch {
      // Session storage is limited; keep at least the text.
      try { await chrome.storage.session.set({ draft: { ...base, images: [] } }); } catch {}
    }
  }, 250);
}

async function restoreDraft() {
  const { draft, pending } = await chrome.storage.session.get(["draft", "pending"]);
  if (draft) {
    els.text.value = draft.text || "";
    els.title.value = draft.title || "";
    els.tags.value = draft.tags || "";
    state.db = draft.db;
    state.dbLocked = !!draft.dbLocked;
    state.summary = draft.summary || "";
    els.includeSrc.checked = draft.includeSrc !== false;
    for (const d of draft.images || []) {
      try { state.images.push(await dataUrlToBlob(d)); } catch {}
    }
  }
  if (pending) {
    const add = (pending.text || "").trim();
    if (add) els.text.value = els.text.value ? els.text.value.trimEnd() + "\n\n" + add : add;
    if (pending.source) state.source = pending.source;
    await chrome.storage.session.remove("pending");
    chrome.action.setBadgeText({ text: "" });
  }
}

async function clearDraft() {
  els.text.value = "";
  els.title.value = "";
  els.tags.value = "";
  state.images = [];
  state.summary = "";
  state.dbLocked = false;
  renderThumbs();
  renderSummary();
  showError("");
  await chrome.storage.session.remove("draft");
  suggest();
}

// ---------- input ----------

function addImageFiles(files) {
  let added = 0;
  for (const f of files) {
    if (f && f.type && f.type.startsWith("image/")) {
      state.images.push(f);
      added++;
    }
  }
  if (added) {
    renderThumbs();
    suggest();
    persistDraft();
  }
  return added;
}

els.text.addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.items || [])]
    .filter((it) => it.kind === "file")
    .map((it) => it.getAsFile());
  const added = addImageFiles(files);
  const hasText = (e.clipboardData?.getData("text/plain") || "").length > 0;
  if (added && !hasText) e.preventDefault();
});

els.text.addEventListener("input", () => { suggestSoon(); persistDraft(); });
els.title.addEventListener("input", () => { suggestSoon(); persistDraft(); });
els.tags.addEventListener("input", () => { suggestSoon(); persistDraft(); });
els.includeSrc.addEventListener("change", persistDraft);

["dragenter", "dragover"].forEach((t) =>
  els.drop.addEventListener(t, (e) => { e.preventDefault(); els.drop.classList.add("over"); })
);
["dragleave", "drop"].forEach((t) =>
  els.drop.addEventListener(t, () => els.drop.classList.remove("over"))
);
els.drop.addEventListener("drop", (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (files.length) {
    e.preventDefault();
    addImageFiles(files);
  }
});

els.pick.onclick = () => els.file.click();
els.file.onchange = () => { addImageFiles([...els.file.files]); els.file.value = ""; };

els.capture.onclick = async () => {
  try {
    const dataUrl = await chrome.tabs.captureVisibleTab(undefined, { format: "png" });
    addImageFiles([new File([await dataUrlToBlob(dataUrl)], "tab.png", { type: "image/png" })]);
  } catch (e) {
    toast("This page can't be captured.", true);
  }
};

els.clear.onclick = () => clearDraft().then(() => els.text.focus());

// ---------- smart sort ----------

let sorting = false;
els.smart.onclick = async () => {
  if (sorting) return;
  if (!els.text.value.trim() && !state.images.length) {
    toast("Paste something first.", true);
    return;
  }
  sorting = true;
  showError("");
  els.smart.disabled = true;
  els.smart.textContent = "Sorting...";
  try {
    const r = await smartSort({
      text: els.text.value,
      images: state.images,
      source: els.includeSrc.checked ? state.source : null,
      databases: state.databases,
      settings: state.settings
    });
    state.db = r.db;
    state.dbLocked = true;
    renderDbs();
    els.why.textContent = "Sorted by Claude.";
    if (r.title) els.title.value = r.title;
    if (r.tags.length) els.tags.value = r.tags.join(", ");
    state.summary = r.summary;
    renderSummary();
    if (r.imageText && !els.text.value.includes(r.imageText.slice(0, 40))) {
      const cur = els.text.value.trimEnd();
      els.text.value = (cur ? cur + "\n\n" : "") + "From screenshot:\n" + r.imageText;
    }
    els.title.placeholder = autoTitle();
    persistDraft();
  } catch (e) {
    showError(e.message || String(e));
  } finally {
    sorting = false;
    els.smart.disabled = false;
    els.smart.textContent = "Sort with Claude";
  }
};

// ---------- save ----------

async function save() {
  const text = els.text.value.trim();
  if (!text && !state.images.length) {
    toast("Nothing to save yet.", true);
    els.text.focus();
    return;
  }
  els.save.disabled = true;
  try {
    const tags = els.tags.value.split(",").map((t) => t.trim()).filter(Boolean);
    const db = state.db || state.settings.fallbackDb;
    await addNote({
      db,
      title: els.title.value.trim() || autoTitle(),
      text,
      tags,
      summary: state.summary,
      images: state.images.slice(),
      source: els.includeSrc.checked && state.source ? state.source : null
    });
    const name = state.databases.find((d) => d.id === db)?.name || db;
    await clearDraft();
    toast("Saved to " + name);
    els.text.focus();
  } catch (e) {
    toast("Couldn't save: " + (e.message || e), true);
  } finally {
    els.save.disabled = false;
  }
}

els.save.onclick = save;
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
    e.preventDefault();
    save();
  }
});

// ---------- navigation ----------

$("openLibrary").onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("notes.html") });
$("openSettings").onclick = () => chrome.tabs.create({ url: chrome.runtime.getURL("notes.html#settings") });

// ---------- boot ----------

async function boot() {
  state.databases = await getDatabases();
  state.settings = await getSettings();
  els.smart.hidden = !(state.settings.aiEnabled && state.settings.apiKey);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url && /^https?:/.test(tab.url)) state.source = { url: tab.url, title: tab.title || tab.url };
  } catch {}

  await restoreDraft();

  if (state.source) {
    els.srcRow.hidden = false;
    els.srcLabel.textContent = "Save link: " + (state.source.title || state.source.url);
    els.srcLabel.title = state.source.url;
  }

  renderThumbs();
  renderSummary();
  if (!state.db || !state.databases.some((d) => d.id === state.db)) {
    state.db = null;
    state.dbLocked = false;
  }
  suggest();
  if (state.dbLocked) els.why.textContent = "You picked this.";
  els.text.focus();
}

boot();
