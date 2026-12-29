// Online rooms on the website. Nothing of ours runs on a server: public relays (Nostr) introduce the phones to each other,
// encrypted, and from then on everything travels directly from phone to phone (WebRTC, by way of Trystero).
// The interface is the one the game knows from its other home: everyone in a room keeps a small object that all the others see.
import { joinRoom, getRelaySockets } from '../lib/peers.min.js';
const APP = 'gpbrian6969.github.io/race/3', FAST = new Set(['c', 'a']); // where the cars are: only the newest report counts, a lost one is not sent again
// Public relays in several parts of the world; one that answers is enough. Tried out from the site on 2026-12-26.
const URLS = ['yabu.me', 'relay.notoshi.win', 'nostr-01.yakihonne.com', 'relay.primal.net', 'relay.snort.social', 'relay.ditto.pub', 'nostr.data.haus', 'bucket.coracle.social'].map(h => 'wss://' + h);
const KEYS = new Set(['rm', 'j', 'n', 't', 'y', 'w', 's', 'p', 'e', 'o', 'g', 'x', 'k', 'c', 'a', 'f', 'b', 'u']), sleep = ms => new Promise(r => setTimeout(r, ms));

class Lobby {
  constructor() {
    this.no = 0; this.room = null; this.me = ''; this.mine = {}; this.n = 0; this.them = new Map(); this.hs = new Set(); this.cs = new Set(); this.up = null; this.turn = 0; this.trouble = '';
    addEventListener('pagehide', () => { this.room?.leave().catch(() => { }); }); addEventListener('pageshow', e => { if (e.persisted && this.no) this.go(this.no); });
  }
  // every room is a meeting point of its own; 0 leaves
  go(no) { return this.move(no).catch(e => { console.error(e); this.link(false); }); }
  async move(no) {
    const tk = ++this.turn, old = this.room; this.room = null; this.no = no; for (const p of this.them.values()) p.ch?.close(); this.them.clear(); this.trouble = ''; clearInterval(this.poll); this.up = null; this.link(false); this.tell();
    if (old) await Promise.race([old.leave().catch(() => { }), sleep(700)]); if (!no || tk !== this.turn) return;
    const room = this.room = joinRoom({ appId: APP, identity: 'none', maxUsers: 8, maxReceiveBytes: 1 << 18, relayConfig: { urls: globalThis.RELAYS?.urls ?? URLS, warnOnRelayFailure: false } }, 'room-' + no), say = this.say = room.makeAction('state'), live = f => (...a) => { if (tk === this.turn) f(...a); };
    say.onMessage(live((m, { peerId }) => this.take(peerId, m)));
    room.onPeerJoin(live(({ peerId }) => this.meet(room, peerId)), { replay: true }); room.onPeerLeave(live(({ peerId }) => { this.them.get(peerId)?.ch?.close(); this.them.delete(peerId); this.tell(); }));
    room.onError(live(e => { if (e.code === 'peer-connect-failed') this.trouble = 'net'; else if (e.code === 'room-full' && !this.them.size) this.trouble = 'full'; else return; this.tell(); }));
    this.poll = setInterval(() => this.link(this.them.size > 0 || Object.values(getRelaySockets()).some(s => s?.readyState === 1)), 200);
    const id = (await room.getSelf()).peerId; if (tk === this.turn) { this.me = id; this.tell(); }
  }
  link(up) { if (up === this.up) return; this.up = up; for (const f of this.cs) f(up); }
  // a direct line to someone is open: say who you are, and add a second line that does not wait for lost packets
  meet(room, id) {
    const p = { id, d: {}, v: {}, ch: null, at: 0 }; this.them.set(id, p); this.trouble = ''; this.say.send({ n: this.n, all: 1, d: this.mine }, { target: id }).catch(() => { });
    try { const c = p.ch = room.getPeers()[id].connection.createDataChannel('fast', { negotiated: true, id: 40, ordered: false, maxRetransmits: 0 }); c.onmessage = e => { if (typeof e.data !== 'string' || e.data.length > 4096) return; let m; try { m = JSON.parse(e.data); } catch { return; } if (this.them.get(id) === p) this.take(id, m); }; } catch { p.ch = null; }
  }
  take(id, m) {
    const p = this.them.get(id); if (!p || typeof m?.n !== 'number' || !m.d || typeof m.d !== 'object') return; const d = { ...p.d };
    for (const k of KEYS) { const has = Object.hasOwn(m.d, k); if (!has && !m.all) continue; if ((p.v[k] ?? -1) > m.n) continue; p.v[k] = m.n; if (has && m.d[k] !== null) d[k] = m.d[k]; else delete d[k]; } // the two lines can overtake each other: the higher number wins
    p.d = d; p.at = Date.now(); this.tell();
  }
  async presence(patch) {
    const n = ++this.n, slow = {}, fast = {}; let s = 0, f = 0;
    for (const k in patch) { const v = patch[k] ?? null; if (v === null) { if (!(k in this.mine)) continue; delete this.mine[k]; slow[k] = null; s++; } else { this.mine[k] = v; if (FAST.has(k)) { fast[k] = v; f++; } else { slow[k] = v; s++; } } }
    this.tell(); if (!this.room || !this.them.size) return; if (s) this.say.send({ n, d: slow }).catch(() => { }); if (!f) return; const t = JSON.stringify({ n, d: fast });
    for (const p of this.them.values()) { if (p.ch?.readyState === 'open') { if (p.ch.bufferedAmount < 6000) try { p.ch.send(t); continue; } catch { } else continue; } this.say.send({ n, d: fast }, { target: p.id }).catch(() => { }); }
  }
  who(id, d, me, at) { return { peer: id, by: id, isMe: me, sameTab: me, kind: 'viewer', guest: false, presence: d, updatedAt: at }; }
  peers() { return this.snap ??= this.me ? [this.who(this.me, this.mine, true, Date.now()), ...[...this.them.values()].filter(p => p.at).map(p => this.who(p.id, p.d, false, p.at))] : []; }
  tell() { this.snap = null; this.q ??= setTimeout(() => { this.q = null; for (const f of this.hs) f({ peers: this.peers(), joined: [], left: [], updated: [] }); }, 0); }
  onPeers(f) { this.hs.add(f); this.tell(); return () => this.hs.delete(f); }
  onConnection(f) { this.cs.add(f); if (this.up !== null) queueMicrotask(() => f(this.up)); return () => this.cs.delete(f); }
  connected() { return !!this.up; }
}
export const lobby = async () => (window.RTCPeerConnection && window.crypto?.subtle && window.WebSocket ? new Lobby() : null);
