// DOM side of the game: menu rows, sheets, HUD text, minimap, pit board.
const $ = id => document.getElementById(id);
export const fmt = (t, d = 3) => { if (t == null || !isFinite(t)) return '–'; const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(d).padStart(d ? d + 3 : 2, '0')}`; };
export const sec = t => (t < 60 ? t.toFixed(2) : fmt(t, 2)); // short times
export const sgn = (d, n = 2) => (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(n);

export class UI {
  constructor() {
    this.el = {}; for (const e of document.querySelectorAll('[id]')) this.el[e.id] = e; this.txt = new Map();
    this.el.revs.innerHTML = Array.from({ length: 14 }, () => '<i></i>').join(''); this.revs = [...this.el.revs.children]; this.revN = -1; this.map = this.el.map.getContext('2d');
  }
  set(id, t) { if (this.txt.get(id) === t) return; this.txt.set(id, t); this.el[id].textContent = t; }
  cls(id, c, on) { const k = id + '.' + c; if (this.txt.get(k) === on) return; this.txt.set(k, on); this.el[id].classList.toggle(c, on); }
  show(id, on) { if (this.el[id].hidden === !on) return; this.el[id].hidden = !on; }
  toast(t, ms = 1700) { this.set('toast', t); this.cls('toast', 'on', true); clearTimeout(this.tt); this.tt = setTimeout(() => this.cls('toast', 'on', false), ms); }
  corner(t) { this.set('corner', t); this.cls('corner', 'on', true); clearTimeout(this.ct); this.ct = setTimeout(() => this.cls('corner', 'on', false), 1900); }
  // the mark for a corner that has just been driven
  mark(name, v) { this.txt.delete('corner'); const e = this.el.corner; e.textContent = name; const i = document.createElement('i'); i.textContent = v.toFixed(1); i.className = v >= 8 ? 'g' : v < 5 ? 'r' : ''; e.append(i); this.cls('corner', 'on', true); clearTimeout(this.ct); this.ct = setTimeout(() => this.cls('corner', 'on', false), 2300); }
  board(a, b, c, tone, ms = 5200) { this.set('b1', a); this.set('b2', b); this.set('b3', c); this.cls('b3', 'up', tone === 'up'); this.cls('b3', 'dn', tone === 'dn'); this.cls('board', 'on', true); clearTimeout(this.bt); this.bt = setTimeout(() => this.cls('board', 'on', false), ms); }
  rev(share) { const n = share < .55 ? 0 : Math.min(14, Math.floor((share - .55) / .43 * 14 + .5)); if (n === this.revN) return; this.revN = n; this.revs.forEach((e, i) => { e.className = i < n ? (i < 6 ? 'a' : i < 11 ? 'b' : 'c') : ''; }); }
  sectors(list) { const k = list.join(); if (this.sk === k) return; this.sk = k;[...this.el.secs.children].forEach((e, i) => (e.className = list[i] || '')); }
  // the outline of the circuit; one that is wider than tall is turned so that it fills the space
  use(track) { this.track = track; this.drawMapBase(); }
  drawMapBase() { const T = this.track, c = document.createElement('canvas'), W = c.width = 220, H = c.height = 330, w = T.maxX - T.minX, h = T.maxZ - T.minZ, turn = w > h * 1.1, A = turn ? h : w, B = turn ? w : h, k = Math.min((W - 22) / A, (H - 22) / B), ox = (W - k * A) / 2, oz = (H - k * B) / 2; this.mp = turn ? (x, z) => [ox + (T.maxZ - z) * k, oz + (x - T.minX) * k] : (x, z) => [ox + (x - T.minX) * k, oz + (z - T.minZ) * k]; const g = c.getContext('2d'); g.lineJoin = 'round'; for (const [w, s] of [[11, 'rgba(16,17,18,.75)'], [6, '#f4f2ea']]) { g.lineWidth = w; g.strokeStyle = s; g.beginPath(); for (let i = 0; i < T.N; i += 12) { const p = this.mp(T.x[i], T.z[i]); i ? g.lineTo(...p) : g.moveTo(...p); } g.closePath(); g.stroke(); } { const p = this.mp(T.x[0], T.z[0]), e = this.mp(T.x[0] + T.tz[0] * 100, T.z[0] - T.tx[0] * 100), l = Math.hypot(e[0] - p[0], e[1] - p[1]), t = (e[0] - p[0]) / l, q = (e[1] - p[1]) / l; g.lineWidth = 5; g.strokeStyle = '#d8281c'; g.beginPath(); g.moveTo(p[0] - t * 10, p[1] - q * 10); g.lineTo(p[0] + t * 10, p[1] + q * 10); g.stroke(); } this.base = c; }
  drawMap(cars, player, colors, ghost, gate) { const g = this.map; g.clearRect(0, 0, 220, 330); g.drawImage(this.base, 0, 0); const dot = (x, z, r, c) => { const p = this.mp(x, z); g.beginPath(); g.arc(p[0], p[1], r + 2.5, 0, 7); g.fillStyle = '#101112'; g.fill(); g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fillStyle = c; g.fill(); }; if (gate) { const p = this.mp(gate.x, gate.z); g.save(); g.translate(p[0], p[1]); g.rotate(Math.PI / 4); g.fillStyle = '#101112'; g.fillRect(-10, -10, 20, 20); g.fillStyle = '#ffd91a'; g.fillRect(-7, -7, 14, 14); g.restore(); } if (ghost) dot(ghost.x, ghost.z, 6, '#a9dcea'); for (const c of cars) if (c !== player) dot(c.x, c.z, 6.5, colors[c.meta.livery]); if (player) dot(player.x, player.z, 9, '#ffd91a'); }
}
