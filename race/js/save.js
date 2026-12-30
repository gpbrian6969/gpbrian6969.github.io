// What a player has reached, as one small record: read from the store, written back into it, and two of them made into one.
// Points and experience are counted for every device by itself, so that what was earned on two phones adds up and nothing counts twice.
// Of best results the better one stays, of everything else the younger one. So it does not matter who saves first, or how often.
import { CIRCUITS } from './circuits.js';
import { clean } from './paint.js';
import { SEASONS, whole } from './cup.js';
import { PARTS, TUNE, COST, START, levelOf } from './garage.js';
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), int = (v, lo, hi, d = lo) => (Number.isFinite(v) ? clamp(Math.round(v), lo, hi) : d), obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}), sum = m => Object.values(m).reduce((a, b) => a + b, 0), sorted = o => Object.keys(o).sort();
export const neat = s => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').trim().slice(0, 12);
const LANES = new Map(CIRCUITS.map((c, i) => [i ? c.id : 'f1', c])), DRILL = new Map(CIRCUITS.map(c => [c.id, c.drills])), RUNS = /^(pass|rush[0-3]|chase[0-3])\.(.+)$/, WHOLE = ['me', 'gear', 'cup', 'like'], LATE = 4e9;
const fast = (id, t) => t > Number(LANES.get(id).km) * 11.5 && t < 3600, quick = (id, i, t) => t > DRILL.get(id)[i][3] * .7 && t < 600; // what a car can do at all
export const spent = parts => PARTS.reduce((s, p) => { for (let i = 1; i <= parts[p.k]; i++) s += COST[i]; return s; }, 0);
const left = s => Math.max(0, START + sum(s.cr) - spent(s.parts)); // points to spend
// how the player likes to drive: what there is to choose from, the usual choice first. Only taken over by a device on which he plays for the first time
const LIKE = { ez: [2, 1, 0], sa: [2, 1, 0], ba: [1, 0], tc: [1, 0], abs: [1, 0], esc: [1, 0], line: [1, 2, 0], gear: ['auto', 'hand'], level: [1, 0, 2, 3], laps: [2, 1, 3, 5, 8], season: [4, 8, 12], mir: [1, 0], pos: [5, 0, 1, 2, 3, 4, 6, 7] }, like = c => Object.fromEntries(Object.keys(LIKE).map(k => [k, LIKE[k].includes(c[k]) ? c[k] : LIKE[k][0]]));

// a record from outside: only what makes sense is kept, always in the same order. null if it is none at all
export function tidy(q) {
  if (!q || typeof q !== 'object' || q.v !== 1) return null; const o = { v: 1, at: int(q.at, 0, LATE) }, per = m => { const r = {}; for (const k of sorted(obj(m)).slice(0, 300)) if (/^[a-z0-9]{4,12}$/.test(k)) r[k] = int(m[k], 0, 1e7); return r; };
  const me = obj(q.me), g = obj(q.gear), c = obj(q.cup), T = obj(g.tune), P = obj(q.parts), B = obj(q.best), N = obj(q.n), D = obj(q.drill), K = obj(q.like);
  o.me = { t: int(me.t, 0, LATE), name: neat(me.name), team: int(me.team, 0, 5) }; o.like = { t: int(K.t, 0, LATE), ...like(K) };
  o.gear = { t: int(g.t, 0, LATE), tune: Object.fromEntries(TUNE.map(t => [t.k, int(T[t.k], -2, 2, 0)])), paint: clean(g.paint) }; o.cup = { t: int(c.t, 0, LATE), q: whole(c.q) }; o.parts = Object.fromEntries(PARTS.map(p => [p.k, int(P[p.k], 0, 3)])); o.cr = per(q.cr); o.xp = per(q.xp);
  o.best = {}; for (const k of sorted(B)) if (LANES.has(k) && Array.isArray(B[k]) && fast(k, B[k][0])) o.best[k] = [B[k][0], ...[1, 2, 3].map(i => (B[k][i] > 0 && B[k][i] < 3600 ? B[k][i] : 0))];
  o.n = {}; for (const k of sorted(N)) if (LANES.has(RUNS.exec(k)?.[2]) && N[k] > 0) o.n[k] = int(N[k], 0, 9999);
  o.drill = {}; for (const k of sorted(D)) { const [, id, i] = /^(\w+)\.(\d+)$/.exec(k) || []; if (DRILL.get(id)?.[i] && quick(id, i, D[k])) o.drill[k] = D[k]; }
  o.top = {}; for (const n of sorted(SEASONS)) if (q.top?.[n] > 0) o.top[n] = int(q.top[n], 1, 8); return o;
}
// without the date, to see whether there is anything new
export const print = s => JSON.stringify({ ...s, at: 0 });

export function merge(a, b) {
  const o = { v: 1, at: Math.max(a.at, b.at), parts: {}, cr: {}, xp: {}, best: { ...a.best }, n: { ...a.n }, drill: { ...a.drill }, top: { ...a.top } };
  for (const k of WHOLE) o[k] = a[k].t === b[k].t ? (JSON.stringify(a[k]) >= JSON.stringify(b[k]) ? a[k] : b[k]) : a[k].t > b[k].t ? a[k] : b[k];
  for (const k of ['cr', 'xp']) for (const s of [a, b]) for (const d in s[k]) o[k][d] = Math.max(o[k][d] ?? 0, s[k][d]); for (const p of PARTS) o.parts[p.k] = Math.max(a.parts[p.k], b.parts[p.k]);
  for (const k in b.best) { const x = o.best[k], y = b.best[k]; if (!x || y[0] < x[0] || (y[0] === x[0] && String(y) > String(x))) o.best[k] = y; }
  for (const k in b.n) o.n[k] = Math.max(o.n[k] ?? 0, b.n[k]); for (const k of ['drill', 'top']) for (const i in b[k]) o[k][i] = Math.min(o[k][i] ?? 1e9, b[k][i]);
  const owe = spent(o.parts) - START - sum(o.cr); if (owe > 0) o.cr.grace = (o.cr.grace ?? 0) + owe; return tidy(o); // the same points were spent on two devices: nobody has to pay that back
}

// ---- the store. side: what is needed besides: the name of this device, what the other devices have earned, when things were changed
export const freshSide = () => ({ dev: [...crypto.getRandomValues(new Uint8Array(6))].map(v => (v % 36).toString(36)).join(''), cr: {}, xp: {}, t: {}, h: {} });
const gear = g => ({ tune: Object.fromEntries(TUNE.map(t => [t.k, int(g.tune?.[t.k], -2, 2, 0)])), paint: clean(g.paint) });
const parts = (S, c = S.get('cfg', {}), g = S.get('garage', null) || {}) => ({ me: { name: neat(S.get('name', '')), team: int(c.team, 0, 5) }, gear: gear(g), cup: { q: whole(S.get('cup', null)) }, like: like(c) }), BLANK = { me: { name: '', team: 0 }, gear: gear({}), cup: { q: null }, like: like({}) };
// notes when something was changed; what still is as on the first day has no date and never wins
export function stamp(S, side, now) { const q = parts(S); let any = false; for (const k of WHOLE) { const t = JSON.stringify(q[k]); if (t !== (side.h[k] ?? JSON.stringify(BLANK[k]))) { side.t[k] = Math.max(now, (side.t[k] || 0) + 1, k === 'like' ? (side.like?.t || 0) + 1 : 0); any = true; } side.h[k] = t; } return any; }
export function pack(S, side, now) {
  stamp(S, side, now); const q = parts(S), g = S.get('garage', null) || {}, P = Object.fromEntries(PARTS.map(p => [p.k, int(g.parts?.[p.k], 0, 3)])), xp = int(g.xp, 0, 1e7) - sum(side.xp), cr = int(g.cr, 0, 1e7, START) + spent(P) - START - sum(side.cr), o = { v: 1, at: now, parts: P, cr: { ...side.cr }, xp: { ...side.xp }, best: {}, n: {}, drill: {}, top: {} };
  if (cr > 0) o.cr[side.dev] = cr; if (xp > 0) o.xp[side.dev] = xp; for (const k of WHOLE) o[k] = { t: side.t[k] || 0, ...q[k] }; if (side.like?.t >= o.like.t) o.like = side.like;
  for (const k of S.keys()) { const v = S.get(k, null); if (!v) continue; if (k.startsWith('best.')) o.best[k.slice(5)] = [v.t, ...(v.s || [])]; else if (RUNS.test(k)) o.n[k] = v.n; else if (k.startsWith('drill.')) o.drill[k.slice(6)] = v.t; else if (k.startsWith('cupbest')) o.top[k.slice(7)] = v; } return tidy(o);
}
// a record becomes what the game works with. first: this player has never played on this device
export function unpack(S, s, side, first) {
  const put = (k, v) => S.put(k, JSON.stringify(v)), without = m => Object.fromEntries(Object.entries(m).filter(([d]) => d !== side.dev)); side.cr = without(s.cr); side.xp = without(s.xp); side.like = s.like; // another device may be driven in another way: its choice is passed on, not used
  put('garage', { cr: left(s), xp: sum(s.xp), parts: s.parts, tune: s.gear.tune, paint: s.gear.paint }); put('cup', s.cup.q); put('name', s.me.name); put('cfg', { ...S.get('cfg', {}), ...(first ? like(s.like) : {}), team: s.me.team });
  for (const k in s.best) { const old = S.get('best.' + k, null), [t, ...q] = s.best[k]; if (!old || t < old.t || !fast(k, old.t)) put('best.' + k, { t, s: q }); } for (const k in s.n) if (!(S.get(k, null)?.n >= s.n[k])) put(k, { n: s.n[k] }); for (const k in s.top) put('cupbest' + k, s.top[k]);
  for (const k in s.drill) { const old = S.get('drill.' + k, null), t = s.drill[k], [id, i] = k.split('.'); if (!old || t < old.t || !quick(id, i, old.t)) put('drill.' + k, old?.d ? { ...old, t, g: old.g ?? old.t } : { t }); } // the shadow car stays the one driven here
  const q = parts(S); side.t = { me: s.me.t, gear: s.gear.t, cup: s.cup.t, like: first ? s.like.t : side.t.like || 0 }; side.h = Object.fromEntries(WHOLE.map(k => [k, JSON.stringify(q[k])]));
}
// is there anything worth keeping?
export const empty = s => !sum(s.xp) && !sum(s.cr) && !Object.keys(s.best).length && !Object.keys(s.drill).length && !Object.keys(s.n).length && !s.cup.q;
export const brief = s => ({ name: s.me.name, level: levelOf(sum(s.xp)), points: left(s), laps: Object.keys(s.best).length, medals: Object.keys(s.drill).length, at: s.at });

// ---- as bytes, as text that can be copied
const pump = async (b, S) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(S)).arrayBuffer());
export async function toBytes(s) { const b = new TextEncoder().encode(JSON.stringify(s)); let z = b, k = 0; if (globalThis.CompressionStream) try { z = await pump(b, new CompressionStream('deflate-raw')); k = 1; } catch { z = b; } const o = new Uint8Array(z.length + 1); o[0] = k; o.set(z, 1); return o; }
export async function fromBytes(b) { if (b.length > 60000 || b[0] > 1) return null; const t = b[0] ? await pump(b.subarray(1), new DecompressionStream('deflate-raw')) : b.subarray(1); return t.length > 400000 ? null : tidy(JSON.parse(new TextDecoder().decode(t))); }
export const b64 = b => { let s = ''; for (const v of b) s += String.fromCharCode(v); return btoa(s); }, unb64 = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
const crc = b => { let c = -1; for (const v of b) { c ^= v; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (c ^ -1) >>> 0; };
const MARK = 'gp5891:';
export async function toText(s) { const b = await toBytes(s); return MARK + b64(b).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '') + '.' + crc(b).toString(36); }
export const isText = t => t.includes(MARK);
// null if a part is missing or something was changed on the way
export async function fromText(t) { const m = /gp5891:([\w-]+)\.([0-9a-z]+)/.exec(t.replace(/\s+/g, '')); if (!m) return null; try { const b = unb64(m[1].replaceAll('-', '+').replaceAll('_', '/')); return crc(b).toString(36) === m[2] ? await fromBytes(b) : null; } catch { return null; } }
