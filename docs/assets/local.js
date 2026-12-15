// Read screenshots straight from the user's disk. Nothing is uploaded: files are
// read in the browser and shown through object URLs.
//
// - Drag & drop a folder (any browser) or pick one.
// - Chromium browsers also give us a FileSystemDirectoryHandle, which we keep in
//   IndexedDB so the folder can be re-scanned on the next visit (one click to
//   re-grant permission, or none if the user chose "allow on every visit").
// - Thumbnails are generated on demand and cached in IndexedDB, keyed by
//   path + size + mtime, so later visits don't decode the 3 MB PNGs again.
// - The list of screenshots is saved too, so after a reload (or in browsers
//   that can't remember folders, like Firefox and Safari) the dashboard and
//   gallery come back from that saved copy. Only full-size images need the
//   folder again; until then the lightbox shows the cached thumbnail.

// ---------- Tiny IndexedDB wrapper ----------
const DB = "osrs-gallery";
let dbp;
function db() {
  return (dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("kv"); r.result.createObjectStore("thumbs"); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  }));
}
async function idb(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tx = d.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => res(req?.result);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
const kvGet = (k) => idb("kv", "readonly", (s) => s.get(k)).catch(() => undefined);
const kvSet = (k, v) => idb("kv", "readwrite", (s) => s.put(v, k)).catch(() => {});
const kvDel = (k) => idb("kv", "readwrite", (s) => s.delete(k)).catch(() => {});

// ---------- Remembered folder (Chromium only) ----------
export const canRemember = "showDirectoryPicker" in window;
export const saveHandle = (h) => kvSet("dir", h);
export const forgetHandle = () => kvDel("dir");
export async function storedHandle() {
  const h = await kvGet("dir");
  if (!h) return null;
  const perm = await h.queryPermission?.({ mode: "read" }).catch(() => "denied");
  return { handle: h, granted: perm === "granted" };
}
export async function regrant(h) {
  return (await h.requestPermission({ mode: "read" })) === "granted";
}
export async function pickDirectory() {
  return window.showDirectoryPicker({ id: "osrs-screenshots", mode: "read" });
}

// ---------- Saved copy of the last folder ----------
// Items are the parsed fields (account, category, subject, value, ts, id, key).
export async function saveIndex(name, items) {
  await kvSet("index", { name, savedAt: Date.now(), items: items.map(({ getFile, ...rest }) => rest) });
}
export const loadIndex = () => kvGet("index");
export const clearIndex = () => kvDel("index");

// path -> thumbnail cache key, so a saved copy can find thumbnails without the file.
let thumbKeys, thumbKeysTimer;
const getThumbKeys = async () => (thumbKeys ??= new Map(Object.entries((await kvGet("thumbKeys")) || {})));
function rememberThumb(key, ck) {
  if (thumbKeys.get(key) === ck) return;
  thumbKeys.set(key, ck);
  clearTimeout(thumbKeysTimer);
  thumbKeysTimer = setTimeout(() => kvSet("thumbKeys", Object.fromEntries(thumbKeys)), 1000);
}

// ---------- Collecting files ----------
// Each entry: { segments: [..dirs, filename], getFile: () => Promise<File> }
const isPng = (n) => /\.png$/i.test(n) && !n.startsWith(".");

async function walkHandle(dir, prefix, out) {
  for await (const h of dir.values()) {
    if (h.name.startsWith(".")) continue;
    if (h.kind === "directory") await walkHandle(h, [...prefix, h.name], out);
    else if (isPng(h.name)) out.push({ segments: [...prefix, h.name], getFile: () => h.getFile() });
  }
}
export async function filesFromHandle(dir) {
  const out = [];
  await walkHandle(dir, [dir.name], out);
  return out;
}

async function walkEntry(entry, prefix, out) {
  if (entry.isFile) {
    if (isPng(entry.name)) out.push({ segments: [...prefix, entry.name], getFile: () => new Promise((r, j) => entry.file(r, j)) });
    return;
  }
  if (entry.name.startsWith(".")) return;
  const reader = entry.createReader();
  for (;;) {
    const batch = await new Promise((r, j) => reader.readEntries(r, j));
    if (!batch.length) break;
    for (const e of batch) await walkEntry(e, [...prefix, entry.name], out);
  }
}

// Must be called synchronously inside the drop handler: the DataTransfer is
// emptied as soon as the event handler yields.
export function takeDrop(dt) {
  const items = [...(dt.items || [])].filter((i) => i.kind === "file");
  const handles = items.map((i) => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle() : null));
  const entries = items.map((i) => i.webkitGetAsEntry?.());
  const files = [...(dt.files || [])];
  return async () => {
    const hs = (await Promise.all(handles.map((p) => p?.catch(() => null)))).filter(Boolean);
    // A single dropped folder in Chromium: use the handle so it can be remembered.
    if (hs.length === 1 && hs[0].kind === "directory") return { files: await filesFromHandle(hs[0]), handle: hs[0], name: hs[0].name };
    const out = [];
    if (entries.some(Boolean)) {
      for (const e of entries) if (e) await walkEntry(e, [], out);
    } else {
      for (const f of files) if (isPng(f.name)) out.push({ segments: [f.name], getFile: async () => f });
    }
    const dirs = entries.filter((e) => e?.isDirectory);
    return { files: out, handle: null, name: dirs.length === 1 ? dirs[0].name : "Dropped files" };
  };
}

// <input type="file" webkitdirectory> fallback.
export function filesFromInput(fileList) {
  const out = [];
  for (const f of fileList) if (isPng(f.name)) out.push({ segments: (f.webkitRelativePath || f.name).split("/"), getFile: async () => f });
  const top = out[0]?.segments.length > 1 ? out[0].segments[0] : "Dropped files";
  return { files: out, handle: null, name: top };
}

// ---------- Images ----------
const THUMB_W = 480;
const thumbUrls = new Map(); // key -> object URL
const pending = new Map();   // key -> Promise<url>
let active = 0;
const queue = [];
const slot = () => (active < 4 ? (active++, Promise.resolve()) : new Promise((r) => queue.push(r)));
const release = () => { const n = queue.shift(); n ? n() : active--; };

async function encodeThumb(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { resizeWidth: THUMB_W, resizeQuality: "medium" }); }
  catch { bmp = await createImageBitmap(file); }
  const w = Math.min(THUMB_W, bmp.width), h = Math.round((bmp.height * w) / bmp.width);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  c.getContext("2d").drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
}

export function thumbURL(item) {
  if (thumbUrls.has(item.key)) return Promise.resolve(thumbUrls.get(item.key));
  if (pending.has(item.key)) return pending.get(item.key);
  const p = (async () => {
    await getThumbKeys();
    let blob, ck;
    if (!item.getFile) { // saved copy: cached thumbnail or nothing
      ck = thumbKeys.get(item.key);
      blob = ck && (await idb("thumbs", "readonly", (s) => s.get(ck)).catch(() => null));
      if (!blob) { pending.delete(item.key); throw new Error("not cached"); }
    }
    const file = blob ? null : await item.getFile();
    ck ??= `${item.key}|${file.size}|${file.lastModified}`;
    blob ??= await idb("thumbs", "readonly", (s) => s.get(ck)).catch(() => null);
    rememberThumb(item.key, ck);
    if (!blob) {
      await slot();
      try { blob = await encodeThumb(file); } finally { release(); }
      idb("thumbs", "readwrite", (s) => s.put(blob, ck)).catch(() => {});
    }
    const url = URL.createObjectURL(blob);
    thumbUrls.set(item.key, url);
    pending.delete(item.key);
    return url;
  })();
  pending.set(item.key, p);
  return p;
}

// Full-size originals: keep a handful of object URLs alive, revoke the rest.
const fullUrls = new Map();
export async function fullURL(item) {
  if (!item.getFile) return thumbURL(item); // saved copy: best we have
  if (fullUrls.has(item.key)) {
    const u = fullUrls.get(item.key);
    fullUrls.delete(item.key); fullUrls.set(item.key, u);
    return u;
  }
  const url = URL.createObjectURL(await item.getFile());
  fullUrls.set(item.key, url);
  while (fullUrls.size > 8) {
    const [k, u] = fullUrls.entries().next().value;
    URL.revokeObjectURL(u); fullUrls.delete(k);
  }
  return url;
}

export function resetImages() {
  for (const u of thumbUrls.values()) URL.revokeObjectURL(u);
  for (const u of fullUrls.values()) URL.revokeObjectURL(u);
  thumbUrls.clear(); fullUrls.clear(); pending.clear();
}

export const thumbCacheCount = () => idb("thumbs", "readonly", (s) => s.count()).catch(() => 0);
export async function clearThumbCache() {
  await idb("thumbs", "readwrite", (s) => s.clear()).catch(() => {});
  thumbKeys = new Map(); await kvDel("thumbKeys");
}
