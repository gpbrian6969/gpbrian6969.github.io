// Saves in the cloud, for the website. The record is sealed on the phone with a key made from the save code; public relays (Nostr, NIP-78) in several
// parts of the world each keep a copy. They see neither what it is nor whose it is, and whoever has the code has the save. Nothing to sign up for.
import { schnorr, qr } from '../lib/seal.min.js';
// Relays that took such a record, gave it back, let go of the version before, and still had records of others that were more than two years old.
// Tried out from the site on 2026-12-30.
const HOSTS = ['relay.primal.net', 'offchain.pub', 'relay.nostr.net', 'nostr-01.yakihonne.com', 'relay.nostr.wirednet.jp', 'x.kojira.io', 'relay.notoshi.win', 'nostr.data.haus', 'purplerelay.com', 'nostr.stakey.net'].map(h => 'wss://' + h);
const KIND = 30078, NAME = 'race-save', SALT = 'gpbrian6969.github.io/race save 1', TURNS = 200000, te = new TextEncoder(), hex = b => [...b].map(v => v.toString(16).padStart(2, '0')).join(''), b64 = b => { let s = ''; for (const v of b) s += String.fromCharCode(v); return btoa(s); }, nap = ms => new Promise(r => setTimeout(r, ms));

// ---- the code: eleven random characters, and one that gives a slip of the finger away. No I, L, O or U, they look like others
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', last = L => { let s = 0; for (let i = L.length - 1, f = 2; i >= 0; i--, f ^= 3) { const q = L[i] * f; s += (q >> 5) + (q & 31); } return (32 - s % 32) % 32; };
export const newCode = () => { const L = [...crypto.getRandomValues(new Uint8Array(11))].map(v => v & 31); return [...L, last(L)].map(v => ABC[v]).join(''); };
// the code in what somebody typed or pasted, a link included: { code }, or { n } characters when there are too few or too many, or { wrong }
export function readCode(text) {
  const u = String(text).normalize('NFKC').toUpperCase(), t = (/SAVE=([^&\s]+)/.exec(u)?.[1] ?? u).replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'); if (t.length !== 12) return { n: t.length };
  const L = [...t].map(c => ABC.indexOf(c)); return L.includes(-1) || last(L.slice(0, 11)) !== L[11] ? { wrong: true } : { code: t };
}
export const link = (code, far) => { const u = new URL('./', location.href); u.search = far ? '?openExternalBrowser=1' : ''; u.hash = 'save=' + code; return u.href; }; // far: sent by a messenger. LINE then uses the real browser
export function picture(text) { const c = qr(text), n = c.size; let d = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (c.get(x, y)) { let w = 1; while (c.get(x + w, y)) w++; d += `M${x} ${y}h${w}v1h-${w}z`; x += w; } return `<svg viewBox="-3 -3 ${n + 6} ${n + 6}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path fill="#fff" d="M-3-3h${n + 6}v${n + 6}h-${n + 6}z"/><path fill="#101112" d="${d}"/></svg>`; }

// ---- keys. The slow step makes guessing codes hopeless
const ring = new Map();
const keys = code => { if (!ring.has(code)) ring.set(code, (async () => { const k = await crypto.subtle.importKey('raw', te.encode(code), 'PBKDF2', false, ['deriveBits']), b = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(SALT), iterations: TURNS }, k, 512)), sk = b.slice(0, 32); return { sk, pk: hex(schnorr.getPublicKey(sk)), box: await crypto.subtle.importKey('raw', b.slice(32), 'AES-GCM', false, ['encrypt', 'decrypt']), at: 0 }; })()); return ring.get(code); };
const seal = async (K, b) => { const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, K.box, b)), o = new Uint8Array(12 + c.length); o.set(iv); o.set(c, 12); return b64(o); };
const open = async (K, t) => { try { const b = Uint8Array.from(atob(t), c => c.charCodeAt(0)); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, K.box, b.subarray(12))); } catch { return null; } }; // nobody else can make one that opens
async function sign(K, content) { const at = K.at = Math.max(Math.floor(Date.now() / 1000), K.at + 1), tags = [['d', NAME]], id = new Uint8Array(await crypto.subtle.digest('SHA-256', te.encode(JSON.stringify([0, K.pk, at, KIND, tags, content])))); return { id: hex(id), pubkey: K.pk, created_at: at, kind: KIND, tags, content, sig: hex(await schnorr.signAsync(id, K.sk)) }; }

// ---- a line to one relay: opened when it is needed, closed after a while without use
class Line {
  constructor(url) { this.url = url; this.wait = new Map(); this.n = 0; }
  up() {
    clearTimeout(this.rest); this.rest = setTimeout(() => this.ws?.close(), 40000); if (this.ws?.readyState < 2) return this.ready; const ws = this.ws = new WebSocket(this.url); let T;
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } if (!Array.isArray(m)) return; const f = this.wait.get(m[1]); if (f && ['EVENT', 'EOSE', 'CLOSED', 'OK'].includes(m[0])) f(m); };
    this.ready = new Promise((ok, no) => { T = setTimeout(() => ws.close(), 8000); ws.onopen = () => { clearTimeout(T); ok(ws); }; ws.onclose = ws.onerror = () => { clearTimeout(T); no(new Error('closed')); if (this.ws === ws) { for (const f of [...this.wait.values()]) f(null); this.wait.clear(); } }; }); this.ready.catch(() => { }); return this.ready;
  }
  // sends one message and gathers what comes back under that name until take(message) is happy. null: no answer
  async talk(key, message, take) { let ws; try { ws = await this.up(); } catch { return null; } return new Promise(res => { const end = v => { clearTimeout(T); this.wait.delete(key); res(v); }, T = setTimeout(() => end(null), 7000); this.wait.set(key, m => { if (!m) return end(null); const v = take(m); if (v !== undefined) end(v); }); try { ws.send(JSON.stringify(message)); } catch { end(null); } }); }
  async ask(filter) { const id = 's' + ++this.n, L = [], v = await this.talk(id, ['REQ', id, filter], m => (m[0] === 'EVENT' ? void L.push(m[2]) : m[0] === 'EOSE' ? L : null)); if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(['CLOSE', id])); return v; }
  give(ev) { return this.talk(ev.id, ['EVENT', ev], m => (m[0] === 'OK' ? m[2] === true || /^duplicate/.test(m[3] || '') : undefined)); }
}
let lines = null; const all = () => (lines ??= (globalThis.RELAYS?.saves ?? HOSTS).map(u => new Line(u)));
// runs f for every relay; done when all have answered, or some time after enough of them have
const round = (L, f, enough, more) => new Promise(done => { let left = L.length, n = 0; const T = setTimeout(done, 16000), fin = () => { clearTimeout(T); done(); }; if (!left) return fin(); for (const l of L) f(l).then(ok => { if (ok && ++n === enough) setTimeout(fin, more); }, () => { }).finally(() => { if (!--left) fin(); }); });

// ---- what the game uses
// what the relays have: { up: [relays that answered], got: [{ at, bytes, urls }], newest first }. bytes is null where a save was given up. Looks longer when nothing turns up
export async function load(code) {
  const K = await keys(code), up = [], got = new Map(); let found = 0;
  await round(all(), async l => { const E = await l.ask({ kinds: [KIND], authors: [K.pk], '#d': [NAME], limit: 3 }); if (!E) return false; up.push(l.url); for (const e of E.slice(0, 8)) { if (e?.kind !== KIND || e.pubkey !== K.pk || typeof e.content !== 'string' || !Number.isInteger(e.created_at)) continue; const old = got.get(e.content); if (old) { old.urls.push(l.url); continue; } const o = { at: e.created_at, bytes: undefined, urls: [l.url] }; got.set(e.content, o); o.bytes = e.content ? await open(K, e.content) ?? undefined : null; if (o.bytes !== undefined) found++; } return found > 0; }, 4, 1200);
  const L = [...got.values()].filter(o => o.bytes !== undefined).sort((a, b) => b.at - a.at); if (L.length) K.at = Math.max(K.at, Math.min(L[0].at, Math.floor(Date.now() / 1000) + 86400)); return { up, got: L };
}
// gives the relays a new version (bytes: null takes the save away). Returns those that have taken it
export async function save(code, bytes, urls) { const K = await keys(code), ev = await sign(K, bytes ? await seal(K, bytes) : ''), ok = []; await round(all().filter(l => !urls || urls.includes(l.url)), async l => { const v = await l.give(ev); if (v) ok.push(l.url); return v; }, 6, 900); return ok; }
export const places = () => all().map(l => l.url);
