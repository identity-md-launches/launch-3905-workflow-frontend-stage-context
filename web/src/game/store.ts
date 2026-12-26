/** Game state lives outside React so the wallet code can load late, or not at all, without disturbing play. */
import { useSyncExternalStore } from "react";
import { MAX_TILES } from "../geo/codec";
import { rot, rad, type Pose, type Pt, type Ring } from "../geo/poly";
import { DEFAULT_THEME, parseTheme, themeJson, tidy, type Theme } from "../theme";
import { BUILD_MODES, MODES, SETS, aligned, asRegion, covered, deal, hands, loadSet, mk, neighbours, openRef, puzzle, refTile, sameGroup, snaps, spreadFrom, tileAt, type Hand, type Mode, type Region, type Tile } from "./engine";
import { VOICES, play, type Voice } from "./sound";

export interface Follow { order: number[]; at: number; lit: number; phase: "watch" | "play" | "missed"; round: number }
export interface State {
  setIndex: number; mode: Mode; tiles: Tile[]; hand: Hand; erase: boolean; region: Region | null; levelId: string | null; solved: boolean; taps: number;
  follow: Follow | null; theme: Theme; turning: boolean; voice: Voice; muted: boolean; status: string; cursor: number; camera: { x: number; y: number; w: number } | null;
  shards: { tiles: Tile[]; key: number } | null; fresh: number; blocked: boolean;
}
interface Snap { setIndex: number; tiles: Tile[]; taps: number; hand: Hand; solved: boolean }
const KEY = "tiled-planes-v1", MAX_PLAY = 360;
let past: Snap[] = [], future: Snap[] = [], stash: { setIndex: number; tiles: Tile[] } | null = null, run = 0;
const subs = new Set<() => void>();
const firstHand = (): Hand => ({ proto: 0, deg: 0, flip: false });
const grown = (i: number, n: number) => { const s = loadSet(i); return spreadFrom(s, 0, n).map((k) => refTile(s, k)); };

function restore(): Partial<State> {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) ?? "null") as Record<string, unknown> | null;
    if (!j) return {};
    const out: Partial<State> = {};
    if (Number.isInteger(j.setIndex) && (j.setIndex as number) >= 1 && (j.setIndex as number) <= SETS.length) {
      out.setIndex = j.setIndex as number;
      const tiles = readTiles(out.setIndex, j.tiles);
      if (tiles.length) out.tiles = tiles;
    }
    if (BUILD_MODES.includes(j.mode as Mode)) out.mode = j.mode as Mode;
    if (VOICES.includes(j.voice as Voice)) out.voice = j.voice as Voice;
    out.muted = j.muted === true;
    if (j.theme) out.theme = parseTheme(j.theme);
    return out;
  } catch { return {}; }
}
export function readTiles(setIndex: number, raw: unknown): Tile[] {
  const set = loadSet(setIndex);
  if (!Array.isArray(raw) || raw.length > MAX_PLAY) return [];
  const ok = raw.every((t) => t && Number.isInteger(t.proto) && t.proto >= 0 && t.proto < set.outlines.length && [t.x, t.y, t.deg].every((n: unknown) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 30000));
  if (!ok) return [];
  return (raw as (Pose & { ref?: number })[]).map((t) => {
    // Only trust a stored link to the reference tiling when the tile really sits there.
    const r = Number.isInteger(t.ref) ? set.ref[t.ref!] : undefined, same = r && r.proto === t.proto && Math.hypot(r.x - t.x, r.y - t.y) < 0.01;
    return mk({ proto: t.proto, x: t.x, y: t.y, deg: t.deg, flip: t.flip === true }, same ? t.ref! : -1);
  });
}
const saved = typeof localStorage === "undefined" ? {} : restore();
const at0 = saved.setIndex ?? 1;
let state: State = {
  setIndex: at0, mode: "Grow", tiles: saved.tiles ?? grown(at0, 14), hand: firstHand(), erase: false, region: null, levelId: null, solved: false, taps: 0, follow: null, theme: DEFAULT_THEME, turning: false,
  voice: "Wood", muted: false, status: "", cursor: -1, camera: null, shards: null, fresh: -1, blocked: false, ...saved,
};
export const get = () => state;
export const useGame = <T,>(pick: (s: State) => T): T => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => pick(state));
let saveTimer = 0;
export function set(p: Partial<State>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
  if (typeof window === "undefined") return;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    const plane = building() ? state : stash ?? { setIndex: state.setIndex, tiles: [] };
    try {
      localStorage.setItem(KEY, JSON.stringify({ setIndex: plane.setIndex, mode: state.mode, voice: state.voice, muted: state.muted, theme: themeJson(state.theme), tiles: plane.tiles.map(({ proto, x, y, deg, flip, ref }) => ({ proto, x, y, deg, flip, ref })) }));
    } catch { /* Private browsing: play goes on without saving. */ }
  }, 300);
}
/** In a build mode the board is the visitor's own plane; the other modes deal a board and keep that plane in the stash. */
const building = () => BUILD_MODES.includes(state.mode);
const snapNow = (): Snap => ({ setIndex: state.setIndex, tiles: state.tiles, taps: state.taps, hand: state.hand, solved: state.solved });
const remember = () => { past.push(snapNow()); if (past.length > 200) past.shift(); future = []; };
const sound = (note: number, kind?: "lay" | "lift" | "miss" | "win") => { if (!state.muted) play(state.voice, note, kind); };
export const tileSet = () => loadSet(state.setIndex);
const noteOf = (t: Pose) => t.proto * 3 + Math.round(t.deg / 30) + (t.flip ? 5 : 0);
const calm = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;

/** A camera set on one tile set means nothing on another. */
const back = (s: Snap): Partial<State> => (s.setIndex === state.setIndex ? s : { ...s, camera: null });
export function undo() { const s = past.pop(); if (!s) return; run++; future.push(snapNow()); set({ ...back(s), cursor: -1, fresh: -1, shards: null, blocked: false, status: "Undone." }); sound(0, "lift"); }
export function redo() { const s = future.pop(); if (!s) return; run++; past.push(snapNow()); set({ ...back(s), cursor: -1, fresh: -1, shards: null, status: "Redone." }); sound(2); }

function begin(mode: Mode, setIndex: number, keep: Tile[] | null) {
  run++; past = []; future = [];
  const s = loadSet(setIndex), base: Partial<State> = { mode, setIndex, hand: firstHand(), erase: false, region: null, levelId: null, solved: false, taps: 0, follow: null, cursor: -1, camera: null, shards: null, fresh: -1, blocked: false, status: "" };
  switch (mode) {
    case "Grow": set({ ...base, tiles: keep ?? grown(setIndex, 14) }); break;
    case "Fill": case "Stepped": case "Free-Lay": set({ ...base, tiles: keep ?? grown(setIndex, 1) }); break;
    case "Bound": set({ ...base, tiles: [], region: puzzle(s, 6 + Math.floor(Math.random() * 6), Math.random) }); break;
    case "Clear": case "Shatter": set({ ...base, tiles: grown(setIndex, 48) }); break;
    case "Locked": { const tiles = grown(setIndex, 1); set({ ...base, tiles, hand: deal(s, tiles, Math.random) ?? firstHand() }); break; }
    case "Follow": set({ ...base, tiles: grown(setIndex, 9) }); nextRound(1, []); break;
  }
}
export function setMode(m: Mode) {
  if (building()) stash = state;
  const kept = BUILD_MODES.includes(m) ? stash : null, fits = kept?.setIndex === state.setIndex;
  begin(m, state.setIndex, fits ? kept!.tiles : null);
  if (kept && !fits) { past = [{ ...snapNow(), setIndex: kept.setIndex, tiles: kept.tiles }]; set({ status: "A new board for this tile set. Undo brings your last one back." }); }
}
/** Start a new board. In a build mode the one it replaces stays in the undo history. */
function replace(mode: Mode, setIndex: number, keep: Tile[] | null = null) {
  if (!building()) return begin(mode, setIndex, keep);
  remember();
  const kept = past;
  begin(mode, setIndex, keep);
  past = kept;
  set({ status: "Board replaced. Undo brings it back." });
}
export function setSet(i: number) { replace(building() || state.levelId === null ? state.mode : "Bound", i); }
export function restart() { replace(state.mode, state.setIndex); }
export function clearBoard() { remember(); set({ tiles: [], cursor: -1, camera: null, status: "Board emptied. Undo brings it back." }); sound(0, "lift"); }
export function loadLevel(id: string, setIndex: number, ring: Ring) {
  if (building()) stash = state;
  begin("Bound", setIndex, null);
  set({ region: asRegion(ring), levelId: id, status: `Level ${id} is on the board. Fill the silhouette.` });
}
export function loadPlane(setIndex: number, tiles: Tile[], theme?: Theme) {
  replace("Free-Lay", setIndex, tiles);
  set({ status: `Loaded ${tiles.length} tiles.`, ...(theme ? { theme } : {}) });
}

/* Pieces in hand */
export function rotate() {
  if (state.mode === "Locked") return;
  const as = [...new Set(tileSet().angles[state.hand.proto]!.flatMap((a) => [a, (a + 180) % 360]))].sort((a, b) => a - b), i = as.findIndex((a) => a > state.hand.deg + 0.01);
  set({ hand: { ...state.hand, deg: as[i < 0 ? 0 : i]! }, cursor: -1 });
}
export function flip() { if (tileSet().mirrors && state.mode !== "Locked") set({ hand: { ...state.hand, flip: !state.hand.flip }, cursor: -1 }); }
export function pick(proto: number) { if (state.mode !== "Locked") set({ hand: { ...state.hand, proto, deg: 0 }, erase: false, cursor: -1 }); }
export function skipPiece() { const h = deal(tileSet(), state.tiles, Math.random); if (h) set({ hand: h, taps: state.taps + 1, status: "A new piece is ready." }); }

/* What a tap at a point, or the keyboard cursor, would do */
export type Target = { kind: "add"; pose: Pose; ref: number } | { kind: "tile"; index: number };
const adding = () => state.mode === "Free-Lay" ? !state.erase : ["Grow", "Bound", "Locked", "Fill"].includes(state.mode);
export function aim(p: Pt): Target | null {
  const s = tileSet();
  if (!adding()) { const i = tileAt(s, state.tiles, p); return i < 0 ? null : { kind: "tile", index: i }; }
  if (state.mode === "Grow" || state.mode === "Fill") {
    if (aligned(state.tiles)) {
      let best = -1, d = 90;
      for (const i of openRef(s, state.tiles)) { const q = s.ref[i]!, e = Math.hypot(q.x - p[0], q.y - p[1]); if (e < d) { d = e; best = i; } }
      return best < 0 ? null : { kind: "add", pose: s.ref[best]!, ref: best };
    }
    if (!state.tiles.length) return { kind: "add", pose: s.ref[0]!, ref: 0 };
    const all = hands(s).flatMap((h) => snaps(s, state.tiles, h, { near: p, edges: 8 })).sort((a, b) => Math.hypot(a.x - p[0], a.y - p[1]) - Math.hypot(b.x - p[0], b.y - p[1]));
    return all[0] ? { kind: "add", pose: all[0], ref: -1 } : null;
  }
  if (!state.tiles.length && !state.region) return { kind: "add", pose: { ...state.hand, x: p[0], y: p[1] }, ref: -1 };
  const q = snaps(s, state.tiles, state.hand, { near: p, region: state.region, fixed: state.mode === "Locked" })[0];
  return q && Math.hypot(q.x - p[0], q.y - p[1]) < 160 ? { kind: "add", pose: q, ref: -1 } : null;
}
/** Everything the arrow keys can walk through. */
export function targets(): Target[] {
  const s = tileSet();
  if (!adding()) return state.tiles.map((_, index) => ({ kind: "tile", index }));
  if ((state.mode === "Grow" || state.mode === "Fill") && aligned(state.tiles)) {
    return openRef(s, state.tiles).map((ref) => ({ kind: "add" as const, pose: s.ref[ref]!, ref })).sort((a, b) => Math.atan2(a.pose.y, a.pose.x) - Math.atan2(b.pose.y, b.pose.x));
  }
  if (!state.tiles.length && !state.region) return [{ kind: "add", pose: { ...state.hand, x: 0, y: 0 }, ref: -1 }];
  return snaps(s, state.tiles, state.hand, { region: state.region, fixed: state.mode === "Locked", limit: 40, edges: 120 }).map((pose) => ({ kind: "add", pose, ref: -1 }));
}
export function moveCursor(d: number) { const n = targets().length; set({ cursor: n ? (state.cursor + d + (state.cursor < 0 && d < 0 ? 1 : 0) + n) % n : -1, status: n ? "" : "This piece does not fit. Rotate it or pick another." }); }
export function act(t: Target | null) {
  const s = tileSet();
  if (!t) {
    if (adding()) { sound(0, "miss"); set({ status: state.mode === "Free-Lay" || state.mode === "Bound" ? "No side there takes this piece. Rotate it or pick another." : "Nothing fits there. Try closer to a side." }); }
    return;
  }
  if (t.kind === "add") {
    if (state.mode === "Fill") return spill(t);
    if (state.tiles.length >= MAX_PLAY) return set({ status: "The board is full." });
    remember();
    const tile = mk(t.pose, t.ref), tiles = [...state.tiles, tile];
    sound(noteOf(tile));
    const next: Partial<State> = { tiles, fresh: tile.id, cursor: -1, status: tiles.length === MAX_TILES + 1 ? "A minted plane holds up to 128 tiles. You can keep playing past that." : "" };
    if (state.mode === "Bound" && state.region) {
      const done = covered(s, tiles, state.region) > 0.985;
      if (done) { next.solved = true; next.status = `Silhouette filled with ${tiles.length} tiles.`; window.setTimeout(() => sound(0, "win"), 160); }
    }
    if (state.mode === "Locked") {
      const h = deal(s, tiles, Math.random);
      if (h) next.hand = h; else { next.blocked = true; next.status = `No piece fits any more. You locked ${tiles.length} tiles.`; }
    }
    return set(next);
  }
  const tile = state.tiles[t.index];
  if (!tile) return;
  if (state.mode === "Follow") return answer(t.index);
  if (state.mode === "Grow" || state.mode === "Bound" || state.mode === "Fill" || state.mode === "Locked") return;
  if (state.mode === "Stepped") return;
  remember();
  const gone = state.mode === "Clear" ? sameGroup(s, state.tiles, t.index) : state.mode === "Shatter" ? new Set([t.index, ...neighbours(s, state.tiles, t.index)]) : new Set([t.index]);
  const tiles = state.tiles.filter((_, i) => !gone.has(i)), taps = state.taps + 1, game = state.mode !== "Free-Lay";
  sound(noteOf(tile), state.mode === "Free-Lay" ? "lift" : "lay");
  if (game && !tiles.length) window.setTimeout(() => sound(0, "win"), 160);
  set({ tiles, taps, cursor: -1, solved: game && !tiles.length, status: game && !tiles.length ? `Board cleared in ${taps} ${taps === 1 ? "tap" : "taps"}.` : `${gone.size} ${gone.size === 1 ? "tile" : "tiles"} removed, ${tiles.length} left.`, shards: state.mode === "Shatter" && !calm() ? { tiles: [...gone].map((i) => state.tiles[i]!), key: Date.now() } : null });
}
export const tap = (p: Pt) => act(aim(p));

/* Fill and Stepped */
function grow(from: Target & { kind: "add" }, count: number, pace: number) {
  const s = tileSet(), token = ++run;
  remember();
  if (from.ref >= 0 && (aligned(state.tiles) || !state.tiles.length)) {
    const have = new Set(state.tiles.map((t) => t.ref)), ids = spreadFrom(s, from.ref, count, have);
    const add = (n: number) => { const more = ids.splice(0, n).map((i) => refTile(s, i)); if (more[0]) sound(noteOf(more[0])); set({ tiles: [...state.tiles, ...more], fresh: more.at(-1)?.id ?? -1, status: "" }); };
    if (!pace || calm()) { add(ids.length); return finish(); }
    const go = () => { if (token !== run) return; add(3); if (ids.length) window.setTimeout(go, pace); else finish(); };
    return go();
  }
  const go = (n: number) => {
    if (token !== run) return;
    const c: Pt = [from.pose.x, from.pose.y], best = hands(s).flatMap((h) => snaps(s, state.tiles, h, { near: c, edges: 16 })).sort((a, b) => Math.hypot(a.x - c[0], a.y - c[1]) - Math.hypot(b.x - c[0], b.y - c[1]))[0];
    if (!best) { set({ status: "No more tiles fit here. Undo a few, or start over for a seamless plane." }); return; }
    const t = mk(best); sound(noteOf(t)); set({ tiles: [...state.tiles, t], fresh: t.id });
    if (n > 1) window.setTimeout(() => go(n - 1), pace); else finish();
  };
  go(count);
}
const finish = () => set({ status: `${state.tiles.length} tiles on the board.` });
function spill(t: Target & { kind: "add" }) {
  const room = MAX_TILES - state.tiles.length;
  if (room <= 0) return set({ status: "The plane already holds 128 tiles, the most a token can store." });
  grow(t, room, 45);
}
/** Back retraces tiles laid on this board. It never jumps to a board that this one replaced; that is what Undo is for. */
const laidLast = () => { const s = past.at(-1); return !!s && s.setIndex === state.setIndex && s.tiles.length < state.tiles.length; };
export const canStepBack = () => state.tiles.length > 1 || laidLast();
export function step(n: number) {
  if (n < 0) { if (laidLast()) undo(); else if (state.tiles.length > 1) { set({ tiles: state.tiles.slice(0, -1), fresh: -1 }); sound(0, "lift"); } return; }
  const room = Math.min(n, MAX_TILES - state.tiles.length);
  if (room <= 0) return set({ status: "The plane already holds 128 tiles, the most a token can store." });
  const s = tileSet();
  if (aligned(state.tiles) || !state.tiles.length) {
    const near = state.tiles.length ? openRef(s, state.tiles)[0] : 0;
    if (near !== undefined) grow({ kind: "add", pose: s.ref[near]!, ref: near }, room, n > 1 ? 45 : 0);
  } else grow({ kind: "add", pose: { proto: 0, x: 0, y: 0, deg: 0, flip: false }, ref: -1 }, room, 45);
}

/* Follow */
function nextRound(round: number, order: number[]) {
  const o = [...order];
  while (o.length < round + 2) { const n = Math.floor(Math.random() * state.tiles.length); if (n !== o.at(-1)) o.push(n); }
  set({ follow: { order: o, at: 0, lit: -1, phase: "watch", round }, status: `Round ${round}. Watch.`, cursor: -1 });
  showOrder();
}
export function showOrder() {
  const token = ++run, f = state.follow;
  if (!f) return;
  set({ follow: { ...f, at: 0, lit: -1, phase: "watch" }, status: `Round ${f.round}. Watch.` });
  let k = 0;
  const on = () => {
    if (token !== run || !state.follow) return;
    if (k >= f.order.length) return set({ follow: { ...state.follow, lit: -1, phase: "play" }, status: `Round ${f.round}. Your turn: ${f.order.length} tiles.` });
    set({ follow: { ...state.follow, lit: f.order[k]! } }); sound(f.order[k]!); k++;
    window.setTimeout(() => { if (token === run && state.follow) { set({ follow: { ...state.follow, lit: -1 } }); window.setTimeout(on, 160); } }, 430);
  };
  window.setTimeout(on, 500);
}
function answer(i: number) {
  const f = state.follow, token = run;
  if (!f || f.phase !== "play") return;
  if (f.order[f.at] !== i) { sound(0, "miss"); return set({ follow: { ...f, phase: "missed", lit: f.order[f.at]! }, status: `That was not the next tile. You finished ${f.round - 1} ${f.round === 2 ? "round" : "rounds"}.` }); }
  sound(i);
  set({ follow: { ...f, at: f.at + 1, lit: i }, status: `${f.at + 1} of ${f.order.length}` });
  window.setTimeout(() => { if (token === run && state.follow?.lit === i) set({ follow: { ...state.follow, lit: -1 } }); }, 220);
  if (f.at + 1 === f.order.length) window.setTimeout(() => { if (token === run && state.mode === "Follow") nextRound(f.round + 1, f.order); }, 900);
}

/* Theme, voice, epoch */
export const setTheme = (p: Partial<Theme>) => set({ theme: tidy({ ...state.theme, ...p }) });
let clock = 0;
export function turn(on: boolean) {
  clearInterval(clock);
  set({ turning: on });
  if (on) clock = window.setInterval(() => set({ theme: { ...state.theme, epoch: state.theme.epoch + 1n } }), 120);
}
export function chooseVoice(v: Voice) { set({ voice: v, muted: false }); play(v, 0); window.setTimeout(() => play(v, 2), 160); window.setTimeout(() => play(v, 4), 320); }
export const toggleMute = () => { set({ muted: !state.muted }); if (!state.muted) play(state.voice, 2); };
export const worldTurn = (p: Pt, d: number) => rot(p, rad(d));
export { MODES };
