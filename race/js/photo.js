// Taking pictures: the race stands still, one finger turns the camera round the car, two fingers move it closer and further away or shift it.
import * as THREE from '../lib/three.module.min.js';
const $ = id => document.getElementById(id), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export class Photo {
  constructor(G) {
    this.G = G; this.P = new Map(); const e = $('photo'), at = q => G.local(q); e.addEventListener('pointerdown', q => { if (q.target.closest('button')) return; e.setPointerCapture?.(q.pointerId); this.P.set(q.pointerId, at(q)); });
    e.addEventListener('pointermove', q => { const a = this.P.get(q.pointerId); if (!a) return; const b = at(q), L = [...this.P.values()], c = this.c; if (L.length === 1) this.turn(b.x - a.x, b.y - a.y); else if (L.length === 2) { const o = L.find(v => v !== a), d0 = Math.hypot(a.x - o.x, a.y - o.y), d1 = Math.hypot(b.x - o.x, b.y - o.y); if (d0 > 20 && d1 > 20) c.d = clamp(c.d * d0 / d1, 1.7, 45); this.shift((b.x - a.x) / 2, (b.y - a.y) / 2); } this.P.set(q.pointerId, b); });
    for (const t of ['pointerup', 'pointercancel']) e.addEventListener(t, q => this.P.delete(q.pointerId)); e.addEventListener('wheel', q => { this.c.d = clamp(this.c.d * Math.exp(q.deltaY * .0011), 1.7, 45); q.preventDefault(); }, { passive: false }); $('phshot').addEventListener('click', () => this.shoot()); $('phdone').addEventListener('click', () => this.leave());
  }
  turn(x, y) { const c = this.c; c.a -= x * .0062; c.e = clamp(c.e + y * .0045, -.04, 1.45); }
  shift(x, y) { const c = this.c, k = c.d * .0016; c.x = clamp(c.x - Math.cos(c.a) * x * k, -9, 9); c.z = clamp(c.z + Math.sin(c.a) * x * k, -9, 9); c.y = clamp(c.y + y * k, -.2, 5); }
  open(booth) { const G = this.G, p = G.sim.player, tall = G.vp.w < G.vp.h; this.booth = !!booth; G.close(); G.state = 'photo'; this.P.clear(); this.c = { a: p.yaw + (booth ? .62 : 2.5), e: booth ? .26 : .20, d: tall ? (booth ? 12.2 : 9) : booth ? 7.4 : 6.6, x: 0, y: booth ? (tall ? -.1 : -.32) : .42, z: 0 }; $('app').classList.add('snap'); $('app').classList.toggle('booth', this.booth); G.ui.show('photo', true); G.last = performance.now(); }
  leave() { const G = this.G; if (this.booth) return G.booth.leave(); $('app').classList.remove('snap'); G.ui.show('photo', false); G.rig.cut(); G.state = G.was; G.pause(); }
  // the camera of this moment
  drive(aspect) { const G = this.G, p = G.sim.player, c = this.c, k = G.cam, h = Math.cos(c.e) * c.d; k.position.set(p.x + c.x + Math.sin(c.a) * h, Math.max(p.hz + c.y + Math.sin(c.e) * c.d, p.hz + .16), p.z + c.z + Math.cos(c.a) * h); k.up.set(0, 1, 0); k.lookAt(p.x + c.x, p.hz + c.y, p.z + c.z); if (k.fov !== 38 || k.aspect !== aspect) { k.fov = 38; k.aspect = aspect; k.updateProjectionMatrix(); } k.updateMatrixWorld(); G.prevVP = null; }
  shoot() {
    const G = this.G, was = G.apart; G.apart = false; G.frame(0); const url = $('gl').toDataURL('image/jpeg', .93); G.apart = was; G.sound.shot(3200, .05, .3); const file = (() => { try { const b = atob(url.split(',')[1]), a = new Uint8Array(b.length); for (let i = 0; i < a.length; i++) a[i] = b.charCodeAt(i); return new File([a], 'race.jpg', { type: 'image/jpeg' }); } catch { return null; } })();
    const again = () => { G.close(); G.state = 'photo'; $('app').classList.add('snap'); G.ui.show('photo', true); }, share = file && navigator.canShare?.({ files: [file] }) ? [['分享或存檔', () => navigator.share({ files: [file] }).catch(() => { }), 1]] : []; $('app').classList.remove('snap'); G.ui.show('photo', false); G.state = 'pause';
    G.sheet('照片', `<img class="shotp" alt="剛拍的照片" src="${url}"><p>長按圖片，可以存到手機的照片裡。</p>`, [...share, ['再拍一張', again, !share.length], ['完成', () => { G.rig.cut(); G.state = G.was; G.pause(); }]], true); G.sheetBack = again;
  }
}
