// Shared by the browser app and scripts/build.mjs: turns a RuneLite screenshot
// path into structured data. Paths look like
//   [<root>/]<account>/<Category>/<Label> 2026-12-05_15-13-36.png
//   [<root>/]<account>/2025-01-11_21-52-11.png            (no category)

// Folder names RuneLite's screenshot plugin (and the bank plugin) write.
export const KNOWN_CATEGORIES = new Set([
  "Boss Kills", "Levels", "Collection Log", "Combat Achievements", "Chest Loot",
  "Clue Scroll Rewards", "Trades", "Pets", "Quests", "Kingdom Rewards", "League Tasks",
  "Deaths", "Duels", "Valuable Drops", "Untradeable Drops", "Friend Deaths", "Clan Deaths",
  "Wilderness Loot Chest", "PvP Kills", "Camera", "bank", "Combat Tasks", "Raids",
]);

const TS_RE = /\s*(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})\.png$/i;

// "Barrows(733)"                  -> subject Barrows, value 733
// "Collection log (Ancient mask)" -> subject Ancient mask
// "Quest(Crab)"                   -> subject Crab
// "Kingdom 2025-10-12"            -> subject Kingdom
// "The Gauntlet" / "Pet"          -> as-is
export function parseName(file) {
  const ts = file.match(TS_RE);
  if (!ts) return null;
  const [, y, mo, d, h, mi, s] = ts;
  const head = file.slice(0, ts.index).trim();
  let subject = head, value = null;
  const m = head.match(/^(.*?)\s*\((.+)\)$/);
  if (m && /^\d+$/.test(m[2])) { subject = m[1]; value = Number(m[2]); }
  else if (m) subject = m[2];
  else subject = head.replace(/\s\d{4}-\d{2}-\d{2}$/, "");
  return { subject: subject || "Screenshot", value, ts: `${y}-${mo}-${d}T${h}:${mi}:${s}` };
}

// segments: path split on "/", filename last. Returns null for non-screenshots.
export function parsePath(segments) {
  const file = segments.at(-1);
  const parsed = parseName(file);
  if (!parsed) return null;
  const parent = segments.at(-2), grand = segments.at(-3);
  let account, category;
  if (parent && KNOWN_CATEGORIES.has(parent)) { category = parent; account = grand || "local"; }
  else { category = "Uncategorized"; account = parent || "local"; }
  return { account, category, ...parsed };
}

// Stable short id from the path (FNV-1a, 48 bits) so links survive rescans.
export function idFor(key) {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
    h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 12);
}
