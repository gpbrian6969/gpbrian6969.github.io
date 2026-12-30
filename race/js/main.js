// Boot, game flow and frame loop.
import * as THREE from '../lib/three.module.min.js';
import { Track } from './track.js';
import { Ground } from './surface.js';
import { World } from './world.js';
import { Sim, POINTS } from './sim.js';
import { Driver, skillProfile } from './driver.js';
import { Input } from './input.js';
import { Aid } from './aid.js';
import { Pad } from './pad.js';
import { Sound } from './audio.js';
import { UI, fmt, sgn, sec } from './ui.js';
import { Net, cleanName } from './net.js';
import { loadData } from './data.js';
import { buildSky, loadImage, texture, U, mat, dropImages, fetchImages } from './gfx/light.js';
import { Post, STORE, slim } from './gfx/post.js';
import { CIRCUITS, fetchCircuit } from './circuits.js';
import { Scenery, SceneryKit } from './gfx/scenery.js';
import { Pieces } from './gfx/pieces.js';
import { CarKit } from './gfx/carmesh.js';
import { CarField } from './gfx/cars.js';
import { CarShadow } from './gfx/shadow.js';
import { Effects } from './gfx/effects.js';
import { Rig, VIEWS } from './gfx/camera.js';
import { TEXT, setup, asked } from './place.js';
import { Pace, Gauge } from './pace.js';
import { MODE, RULES, TYPES, STANDING, ARCADE, RUN, MEDALS, goalOf, medalOf, chip, circuitList, modeList, drillList } from './modes.js';
import { Cup, POINTS as PRIZE } from './cup.js';
import { Gate } from './gfx/gate.js';
import { Crew } from './gfx/crew.js';
import { Air } from './gfx/air.js';
import { TYRES, pick } from './tyres.js';
import { Sky, SKIES } from './weather.js';
import { Wall, brief, ring } from './wall.js';
import { Rewind, STEP } from './rewind.js';
import { Marks } from './score.js';
import { Garage, PARTS, TUNE, reward } from './garage.js';
import { Photo } from './photo.js';
import { Paint, coat } from './paint.js';
import { store } from './store.js';
import { Saves } from './saves.js';

const $ = id => document.getElementById(id), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), Q = new URLSearchParams(location.search);
export const TEAMS = [
  { name: 'Seven', a: '#eceae4', b: '#0c4152', c: '#ff5230', style: 0, dot: '#f4f1e8', num: 27 },
  { name: 'Carmine', a: '#9c1322', b: '#f1ede2', c: '#d8a531', style: 1, dot: '#e0303f', num: 8 },
  { name: 'Halden', a: '#1f3da8', b: '#e4e8ec', c: '#e2f04a', style: 2, dot: '#5d7bff', num: 44 },
  { name: 'Orrery', a: '#24272c', b: '#e9e4d8', c: '#f0a63a', style: 0, dot: '#f0a63a', num: 61 },
  { name: 'Terrane', a: '#14614f', b: '#f3ead2', c: '#e8543a', style: 1, dot: '#2bb394', num: 15 },
]; // a sixth one is the player's own, from the garage
const crewOf = (t, i) => [i ? t.a : t.b, i === 1 || i === 3 ? t.c : t.b === t.c ? t.a : i ? t.b : t.c];
const RIVALS = ['Ashby', 'Okafor', 'Reyes', 'Lindqvist', 'Moreau', 'Tanaka', 'Valente', 'Novak'], NUMS = [3, 19, 72, 36, 90, 11, 54, 66];
const EASE = [{ sa: 0, ba: 0, tc: 1, abs: 1, esc: 1 }, { sa: 1, ba: 1, tc: 1, abs: 1, esc: 1 }, { sa: 2, ba: 1, tc: 1, abs: 1, esc: 1 }]; // what each level of difficulty of the controls switches on
const LEVELS = [['新手', .10, .32], ['標準', .34, .58], ['高手', .62, .82], ['極限', .86, 1]], SLOW = [[.10, .72], [.30, .77], [.46, .81], [.62, .85]], PREY = [.10, .40, .58, .80]; // SLOW: skill and pace of the cars to overtake. PREY: skill of the first car to chase
const SIDES = [['紅隊', 1], ['藍隊', 2]], FOE = [1, 2, 1, 0, 1, 1]; // online teams and their liveries; livery of the other side in a solo team race
const esc = t => String(t).replace(/[&<>"']/g, m => `&#${m.charCodeAt(0)};`), OPT = { track: CIRCUITS.map((_, i) => i), mode: Object.keys(MODE), type: [0, 1, 2], side: [0, 1], season: [4, 8, 12], ghost: ['own', 'pole'], room: [1, 2, 3, 4, 5, 6], ai: [-1, 0, 1, 2, 3], laps: [1, 2, 3, 5, 8], level: [0, 1, 2, 3], team: [0, 1, 2, 3, 4, 5], hold: ['land', 'port'], sky: [0, 1, 2, 3, 4], wear: [0, 1, 2], must: [0, 1], pos: [0, 1, 2, 3, 4, 5, 6, 7], tyre: [-1, 0, 1, 2, 3, 4] };

class Game {
  get racing() { return STANDING.includes(this.cfg.mode); } // standing start under the lights
  get rule() { const m = this.cfg.mode; return m === 'net' ? ['', 'team', 'elim'][this.net.race?.ty || 0] : ['team', 'elim', 'pass', 'rush', 'chase', 'drill'].includes(m) ? m : ''; }
  key(k, i = this.place.i) { return k + '.' + (i ? CIRCUITS[i].id : 'f1'); } // records are kept for every circuit
  get online() { return !!this.net.race; }
  get arcade() { return ARCADE[this.sim.rule]; } // rules that count something until the clock has run out
  tally(m = this.cfg.mode, i = this.place.i) { return this.key(m === 'pass' ? m : m + this.cfg.level, i); } // such records are kept for every level
  get corner() { const L = CIRCUITS[this.cfg.track].drills; return L[this.cfg.drill] ?? L[0]; }
  // the stored best lap; one that no car could have driven came from an old counting error
  bestLap(i = this.place.i) { const b = store.get(this.key('best', i), null); return b && b.t > CIRCUITS[i].km * 11.5 ? b : null; }
  constructor() {
    this.cfg = { track: 0, mode: 'race', laps: 2, level: 1, team: 0, hold: 'land', steer: 'slide', sens: 1, gas: 'hand', ez: 2, sa: 2, ba: 1, tc: 1, abs: 1, esc: 1, line: 1, gear: 'auto', sound: 1, quality: 'auto', fps: 0, meter: 0, trig: 'bin', rum: 1, mir: 1, view: 0, season: 4, ghost: 'own', drill: 0, sky: 0, wear: 1, must: 1, pos: 5, tyre: -1, ...store.get('cfg', {}) }; for (const [k, d] of [['sky', 0], ['wear', 1], ['must', 1], ['pos', 5], ['tyre', -1]]) if (!OPT[k].includes(this.cfg[k])) this.cfg[k] = d; const c = this.cfg; if (store.get('cfg', { ez: 2 }).ez === undefined) Object.assign(c, EASE[2]); if (!OPT.track.includes(c.track)) c.track = 0; if (!MODE[c.mode]) c.mode = 'race'; this.cup = new Cup(store); if (c.mode === 'cup') Q.has('t') ? c.mode = 'race' : c.track = this.cup.next(c.season); if (Q.has('t')) c.track = Math.max(0, CIRCUITS.findIndex(q => q.id === Q.get('t')));
    this.state = 'load'; this.vp = { w: 1, h: 1, rot: false }; this.pace = new Pace(); this.time = 0; this.sound = new Sound(); this.net = new Net(); this.pad = new Pad(); this.padOn = false; this.pick = null; this.garage = new Garage(store); this.saves = new Saves(this); this.past = new Rewind(); this.lamps = [...document.querySelectorAll('.lamps i')];
  }
  save() { store.set('cfg', this.cfg); }
  lamp(p) { this.lamps.forEach((e, i) => e.classList.toggle('on', p >= (i + 1) / 5 - .001)); }

  async boot() {
    this.layout(); const again = () => this.mind(); for (const t of ['resize', 'pageshow', 'fullscreenchange']) addEventListener(t, again); addEventListener('orientationchange', () => { for (const q of [60, 250, 600, 1200, 2500]) setTimeout(again, q); }); for (const t of ['resize', 'scroll']) window.visualViewport?.addEventListener(t, again); if (window.ResizeObserver) new ResizeObserver(again).observe($('insets'));
    addEventListener('focusout', () => setTimeout(() => this.heal(), 260)); document.addEventListener('touchmove', e => { if (e.cancelable && !e.target.closest?.('#sheet .in')) e.preventDefault(); }, { passive: false }); // nothing but a sheet can be pushed about
    const cv = $('gl'); let r; try { const gl = cv.getContext('webgl2', { alpha: false, depth: false, stencil: false, antialias: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('webgl2'); r = new THREE.WebGLRenderer({ canvas: cv, context: gl, antialias: false, stencil: false, depth: false }); } catch (e) { return this.fail('這個瀏覽器沒有開啟 WebGL 2，無法顯示 3D 畫面。請換一個瀏覽器，或更新系統後再試。'); }
    this.r = r; r.toneMapping = THREE.NoToneMapping; r.outputColorSpace = THREE.LinearSRGBColorSpace; r.autoClear = false; r.info.autoReset = false; const gone = () => this.fail('顯示晶片被系統收回了。重新開啟這一頁就能繼續。'); cv.addEventListener('webglcontextlost', e => { e.preventDefault(); if (!window.ready) return gone(); this.lost = true; if (['run', 'lights', 'intro'].includes(this.state)) this.pause(); this.lostT = setTimeout(gone, 12000); }); cv.addEventListener('webglcontextrestored', () => { if (this.dead) return; this.regain().then(() => clearTimeout(this.lostT)).catch(e => { console.error(e); gone(); }); });
    let pc = 0; const part = [0, 0], prog = () => this.lamp(part[0] * .86 + part[1] * .14 - .001);
    const J = u => fetch(u).then(x => { if (!x.ok) throw new Error(u); return x.json(); }); $('load').querySelector('h1').textContent = CIRCUITS[this.cfg.track].km;
    const [files, first, bin, head, decal, decalImg, contact] = await Promise.all([SceneryKit.load(p => { part[0] = p * .3 + (part[2] || 0) * .7; prog(); }), fetchCircuit(this.cfg.track, p => { part[2] = p; part[0] = Math.max(part[0], p * .7); prog(); }), loadData('assets/car.data.json'), J('assets/car.json'), J('assets/decal.json'), loadImage('assets/decal.webp'), loadImage('assets/contact.png')]); part[1] = .4; prog(); await Promise.race([Promise.all(['700 40px Board', '800 92px Board'].map(f => document.fonts?.load(f))), new Promise(r => setTimeout(r, 1500))]).catch(() => { });
    this.ui = new UI(); this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(50, 1, .15, 9000); this.cam.layers.enable(1); this.rig = new Rig(this.cam); this.shadow = new CarShadow(r); this.scene.add(buildSky(r, files.sky)); await this.breathe();
    this.skit = new SceneryKit(r, files); this.skit.contact.value = texture(contact, { wrap: THREE.ClampToEdgeWrapping }); this.buildLine(); this.buildLamps(); this.gate = new Gate(); this.scene.add(this.gate.frame); this.settle(first); part[1] = .7; prog(); await this.breathe();
    TEAMS[5] = coat(this.garage.paint); const kit = this.kit = new CarKit(bin, head); TEAMS.forEach((l, i) => kit.setLivery(i, l)); this.makeTyreTexture(); this.makeWheelScreen(); this.field = new CarField(kit, decal, texture(decalImg, { aniso: 8 }), 8); this.scene.add(this.field.group); this.fx = new Effects(this.skit.T.noise); this.scene.add(this.fx.group); this.air = new Air(); this.scene.add(this.air.mesh); this.crew = new Crew(TEAMS.map(crewOf)); this.scene.add(this.crew.group); this.wall = new Wall(this); this.shots = new Photo(this); this.booth = new Paint(this);
    this.post = new Post(r); this.watchChip(); this.pace.onSize = () => { this.resize(); this.keepPace(); }; this.pace.onLevel = () => { this.applyLevel(); this.keepPace(); }; this.pace.onRate = () => this.keepPace(); this.applyQuality(); this.input = new Input(this, { steer: $('steer'), rail: document.querySelector('.rail'), knob: $('knob'), left: $('aleft'), right: $('aright'), pedals: $('pedals'), brake: $('brake'), gas: $('gas') }, this.pad); this.bind(); this.layout();
    const N = this.net; N.name = cleanName(store.get('name', '')); N.team = this.cfg.team % 5; N.opt = { laps: 3, ai: 1, ty: 0, sky: 0, wear: 1, must: 1, ...store.get('netopt', {}), tr: this.cfg.track }; N.side = this.cfg.side ?? 0; N.place = this.place.i; N.onChange = () => { if (this.state === 'menu') { clearTimeout(this.menuQ); this.menuQ = setTimeout(() => this.state === 'menu' && this.drawMenu(), 30); } }; N.onRace = R => this.beginNet(R); N.onTeam = t => { if (this.cfg.team < 5) this.cfg.team = t; }; $('myname').addEventListener('input', e => this.rename(e.target.value)); $('myname').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); }); setup(this, store);
    this.toMenu(true); if (this.cfg.mode === 'net') N.open(); this.frame(0, true); this.warm(); this.frame(0, true); this.tryDraws(); dropImages(); part[1] = 1; prog(); await this.breathe(); $('load').classList.add('off'); setTimeout(() => $('load').remove(), 700); this.again(); if (!Q.has('still')) requestAnimationFrame(t => this.loop(t)); window.ready = 1; this.saves.start(asked());
  }
  // ---- circuits
  // put a loaded circuit in place of the present one
  settle(F) {
    const T = new Track(F.data), H = F.head, rd = o => new Uint16Array(F.bin, o, T.N), W = new World(T, { L: H.zonesL.map(rd), R: H.zonesR.map(rd) }, new Float32Array(F.bin, H.seg.o, H.seg.n * 5)), old = this.scenery;
    this.gate.hide(); this.place = { i: F.i, C: F.C, pole: F.data.pole }; this.track = T; this.world = W; this.sim = new Sim(T, new Ground(T, W), W); this.scenery = new Scenery(this.skit, T, F); if (old) this.scene.remove(old.group); this.scene.add(this.scenery.group); this.scenery.activate(); this.ui.use(T); this.rig.use(T, W); this.layLine(); this.hangLamps(H.gantry.s); document.documentElement.style.setProperty('--edge', F.C.edge); document.querySelector('meta[name=theme-color]').content = F.C.edge; store.set('edge', F.C.edge);
    // how loud the crowd is at every metre
    this.crowd = new Float32Array(T.N).fill(.1); for (const [a, b] of H.stands) { const L = T.wrapS(b - a); for (let i = -160; i < L + 160; i++) { const k = Math.floor(T.wrapS(a + i)), v = 1 - Math.max(0, -i, i - L) / 160; if (v > this.crowd[k]) this.crowd[k] = v; } } return old;
  }
  // fetch another circuit while the menu stays on the present one
  async openCircuit(i) {
    if (this.place.i === i && !this.coming) return; const tk = this.openN = (this.openN || 0) + 1; if (this.place.i === i) { this.coming = null; return this.drawMenu(); } this.coming = { i, p: 0 }; this.missed = null; this.drawMenu();
    try {
      const F = await fetchCircuit(i, p => { if (tk === this.openN) { this.coming.p = p; if (this.state === 'menu') this.drawStart(); } }); if (tk !== this.openN || this.state !== 'menu') { if (tk === this.openN) this.coming = null; return; }
      const cl = $('gl').classList; cl.add('dim'); await new Promise(r => setTimeout(r, 180)); if (tk !== this.openN || this.state !== 'menu') { if (tk === this.openN) this.coming = null; cl.remove('dim'); return; }
      const old = this.settle(F); this.coming = null; this.crewKey = ''; this.net.place = i; this.net.put({ w: i }); this.stage(); this.menuT = 1; this.frame(0, true); this.warm(); old.dispose(); this.frame(0, true); dropImages(); this.again(); cl.remove('dim'); this.drawMenu();
    } catch (e) { $('gl').classList.remove('dim'); if (tk !== this.openN) return; console.error(e); this.coming = null; this.missed = i; if (this.state === 'menu') this.drawMenu(); }
  }
  breathe() { return new Promise(r => setTimeout(r, 0)); }
  watchChip() { const P = this.pace; this.gauge = new Gauge(this.r.getContext(), ms => P.measured(ms), () => P.hasty); P.wall = this.gauge.wall; P.serial = P.wall && /Apple/.test(navigator.vendor); }
  fail(m) { $('lmsg') ? ($('lmsg').textContent = m, $('load')?.classList.remove('off')) : this.ui?.toast(m, 60000); this.dead = true; }

  // ---- page geometry. The whole app can be turned by 90 degrees so that a portrait-locked phone can be held sideways.
  // How much room the page has. iPhones report that late, too small or not at all: after turning the phone, after the keyboard, when Safari folds
  // its bars away, in an app opened from the Home Screen. So the largest of three readings counts, and they are taken again and again (see mind).
  area() { const p = $('insets').getBoundingClientRect(), V = window.visualViewport, z = V?.scale || 1, L = [[innerWidth, innerHeight], [p.width, p.height], V ? [V.width * z, V.height * z] : [0, 0]].filter(([w, h], i) => !i || w > h === innerWidth > innerHeight); return [0, 1].map(k => Math.round(Math.max(...L.map(q => q[k])))); }
  mind() {
    if (this.state !== 'load' && (scrollX || scrollY) && !document.activeElement?.matches?.('input')) scrollTo(0, 0); const c = getComputedStyle($('insets')), k = [...this.area(), c.paddingTop, c.paddingRight, c.paddingBottom, c.paddingLeft].join(); if (k !== this.areaKey) this.layout();
    const gap = this.gap(); if (gap < 16) this.gapT = 0; else this.gapT ||= performance.now(); $('rim').hidden = !(this.gapT && performance.now() - this.gapT > 2500);
  }
  // points of the screen that iOS keeps from an app opened from the Home Screen
  gap() { if (!navigator.standalone || !screen.width) return 0; const a = Math.max(screen.width, screen.height), b = a === screen.width ? screen.height : screen.width, v = this.vp; return (v.sw > v.sh ? b : a) - v.sh; }
  // such an app can stay short once the keyboard has been up. Taking the page out and putting it back makes iOS measure again
  heal() { if (document.activeElement?.matches?.('input')) return; scrollTo(0, 0); if (navigator.standalone && this.tall?.[innerWidth > innerHeight ? 1 : 0] - innerHeight > 4) { const s = document.body.style; s.display = 'none'; void document.body.offsetHeight; s.display = ''; } this.mind(); }
  layout() {
    const [w, h] = this.area(), driving = !['load', 'menu'].includes(this.state) && !(this.state === 'photo' && this.shots.booth), rot = h > w && this.cfg.hold === 'land' && driving, W = rot ? h : w, Hh = rot ? w : h; this.vp = { w: W, h: Hh, rot, sw: w, sh: h }; const a = $('app'), s = a.style; s.width = W + 'px'; s.height = Hh + 'px'; s.setProperty('--w', W + 'px'); s.transform = rot ? `translateX(${w}px) rotate(90deg)` : ''; a.classList.toggle('ls', W >= Hh); a.classList.toggle('pt', W < Hh);
    const c = getComputedStyle($('insets')), g = k => parseFloat(c['padding' + k]) || 0, I = [g('Top'), g('Right'), g('Bottom'), g('Left')]; this.areaKey = [w, h, c.paddingTop, c.paddingRight, c.paddingBottom, c.paddingLeft].join(); const T = this.tall || (this.tall = [0, 0]), oz = innerWidth > innerHeight ? 1 : 0; T[oz] = Math.max(T[oz], innerHeight); const o = rot ? [I[1], I[2], I[3], I[0]] : I;['--t', '--r', '--b', '--l'].forEach((k, i) => s.setProperty(k, o[i] + 'px')); if (this.state === 'menu') document.querySelector('.hold').hidden = this.cfg.mode === 'net' || w >= h; this.reach = 0; this.mbox = null; if (this.post) this.suit();
  }
  local(e) { const v = this.vp; return v.rot ? { x: e.clientY, y: v.sw - e.clientX } : { x: e.clientX, y: e.clientY }; }
  box(el) { const r = el.getBoundingClientRect(), v = this.vp; return v.rot ? { x: r.top, y: v.sw - r.right, w: r.height, h: r.width } : { x: r.left, y: r.top, w: r.width, h: r.height }; }
  // how large the scene may be drawn on this screen
  suit() { const q = this.cfg.quality, P = this.pace; P.fits(Math.min(window.devicePixelRatio || 1, 3) * (Q.has('dpr') ? +Q.get('dpr') : 1), this.vp.w * this.vp.h); if (q !== 'auto') P.size = q === 'high' ? P.top : q === 'mid' ? P.start * .86 : P.low * .85; this.resize(); }
  // what the setting asks for. 'auto' starts where this device ended up last time
  applyQuality() {
    const q = this.cfg.quality, P = this.pace, kept = store.get('pace', null); this.suit(); P.auto = !Q.has('still'); P.free = q === 'auto'; P.brisk = this.cfg.fps !== 60; P.cap = 9; P.capN = 0; if (kept?.dpr === P.dpr) { P.boost = kept.boost ?? .6; if (kept.run) P.wait = 0; }
    if (q === 'auto') P.size = kept && kept.dpr === P.dpr ? clamp(kept.size, P.floor, P.top) : P.start; P.level = q === 'low' ? 0 : q === 'auto' && kept && kept.dpr === P.dpr ? clamp(kept.level | 0, 0, 2) : 2; this.applyLevel(); P.pause(60);
  }
  // 2 everything, 1 a shorter view, 0 also without motion blur and with coarser edges
  applyLevel() { this.drawn = null; const l = this.lv = this.pace.level; this.post.configure({ samples: l && !this.pace.lean ? 4 : 2, blur: l > 0, bloom: true }); this.setReach(l); this.resize(); }
  // all pictures that the screen can show, or an even sixty
  applyRate() { const P = this.pace; P.brisk = this.cfg.fps !== 60; P.wait = 0; P.waitN = 4; if (!P.brisk && P.fast) { P.calm(); P.wait = 0; P.waitN = 4; } this.keepPace(); }
  resize() { this.sized = false; }
  // The picture on the page always has the pixels of the screen. What changes with the load is the size the scene is drawn at before it is fitted to them.
  fit() {
    this.sized = true; if (!this.r || !this.post) return; const P = this.pace, v = this.vp, d = Math.min(P.dpr, this.lv ? 3 : 2, Math.sqrt(4.4e6 / (v.w * v.h))), w = Math.round(v.w * d), h = Math.round(v.h * d); if (w !== this.rw || h !== this.rh) { this.rw = w; this.rh = h; this.r.setPixelRatio(1); this.r.setSize(w, h, false); }
    const z = Math.abs(P.size - d) < d * .03 ? d : P.size; this.post.setSize(v.w * z, v.h * z, w, h); this.post.uni.uSharp.value = this.lv && z >= d ? .12 : 0;
  }
  // how far away small things are still drawn: 2 all of them, 1 and 0 progressively nearer
  setReach(n) { this.scenery?.setReach(n); }
  // after anything that took long: go on from now, and do not judge the device by it
  again() { this.last = this.pace.raf = this.pace.last = performance.now(); this.pace.pause(60); }
  // draw every kind of object once behind the loading screen, so that nothing has to be prepared mid-race
  warm() {
    const keep = [], fx = this.fx.g; this.scene.traverse(o => { if (!o.isMesh) return; keep.push([o, o.visible, o.frustumCulled, o.count]); o.visible = true; o.frustumCulled = false; if (o.isBatchedMesh) o.all = true; if (o.isInstancedMesh && !o.count) o.count = 1; }); const n = fx.instanceCount; fx.instanceCount = 1; const r = this.r; r.setRenderTarget(this.post.rt); r.compile(this.scene, this.cam); r.render(this.scene, this.cam); r.setRenderTarget(null); fx.instanceCount = n; for (const [o, v, c, k] of keep) { o.visible = v; o.frustumCulled = c; if (o.isBatchedMesh) o.all = false; if (o.isInstancedMesh) o.count = k; }
    this.post.warm(); if (this.sim.player) { this.mirrors(this.sim, this.cam.position, false); this.post.inset(this.rrt.texture, { x: 0, y: 0, w: 8, h: 4 }, 1, this.rw, this.rh); }
  }

  // The scenery goes to the graphics chip in combined commands. Whether this device's driver carries them out properly is tried once, on
  // a stamp-sized picture: drawn piece by piece it has to cover the same places. If not, piece by piece it stays.
  tryDraws() {
    const r = this.r, X = r.extensions, get = X.get; if (!X.get('WEBGL_multi_draw')) return; const w = 96, h = 48, t = new THREE.WebGLRenderTarget(w, h), shot = () => { const b = new Uint8Array(w * h * 4); r.setRenderTarget(t); r.clear(true, true, false); r.render(this.scene, this.cam); r.readRenderTargetPixels(t, 0, 0, w, h, b); return b; };
    try { const a = shot(); X.get = n => (n === 'WEBGL_multi_draw' ? null : get(n)); const b = shot(); let off = 0; for (let i = 3; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 24) off++; if (off < w * h * .005) X.get = get; } catch (e) { console.warn(e); } r.setRenderTarget(null); t.dispose();
  }

  // everything that was drawn once at the start is drawn again on the new graphics context
  async regain() { await fetchImages(); this.watchChip(); this.applyLevel(); this.rrt?.dispose(); this.rc = null; this.skit.remake(); this.scene.getObjectByName('sky').userData.remake(); this.sKey = ''; this.lost = false; this.frame(0, true); this.warm(); this.frame(0, true); this.tryDraws(); dropImages(); this.again(); }

  // ---- small generated textures
  // sidewall print: brand in white, compound colour in red channel only (the shader tints it per car)
  makeTyreTexture() { const c = document.createElement('canvas'), W = c.width = 2048, H = c.height = 96, g = c.getContext('2d'); g.save(); g.scale(-1, 1); g.translate(-W, 0); g.fillStyle = '#f00'; g.fillRect(0, 86, W, 4); g.fillRect(820, 34, 500, 25); g.fillRect(1930, 34, 118, 25); g.fillRect(0, 34, 60, 25); g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.font = '800 70px Board, sans-serif'; g.letterSpacing = '13px'; g.fillText('KESTREL', 170, 48); g.font = '700 38px Board, sans-serif'; g.letterSpacing = '7px'; g.fillText('P-SLICK  18', 1440, 36); g.font = '600 20px Board, sans-serif'; g.fillText('305/405-720 R18', 1448, 68); g.restore(); this.kit.tyre.value = texture(c, { wrapT: THREE.ClampToEdgeWrapping, aniso: 8 }); }
  makeWheelScreen() { const c = this.sc = document.createElement('canvas'); c.width = 256; c.height = 128; this.sg = c.getContext('2d'); const t = this.st = texture(c, { mips: false, wrap: THREE.ClampToEdgeWrapping }); t.flipY = true; this.kit.screen.value = t; this.sKey = ''; }
  // Handing a drawn picture to the graphics chip makes a phone wait, so the display on the wheel is redrawn only where it can be read, a dozen times a second.
  drawWheelScreen(c) {
    if (this.sKey) { if (this.rig.mode !== 'cockpit' && this.rig.mode !== 'roof') return; if (Math.abs(this.time - this.scT) < .08) return; } this.scT = this.time;
    const right = this.racing ? 'P' + c.pos : this.arcade ? String(this.sim.hunt?.n ?? (this.sim.gate ? this.sim.gates : this.sim.passed)) : (this.ui.txt.get('delta') || ''), k = `${c.gear}|${Math.round(c.speed * 3.6)}|${Math.round(c.rpm / 250)}|${right}`; if (k === this.sKey) return; this.sKey = k; const g = this.sg; g.fillStyle = '#05070a'; g.fillRect(0, 0, 256, 128);
    const n = clamp((c.rpm - 5500) / 5000 * 15, 0, 15); for (let i = 0; i < 15; i++) { g.fillStyle = i < n ? (i < 6 ? '#23e06a' : i < 11 ? '#ff3322' : '#4a7dff') : '#1b1f24'; g.fillRect(9 + i * 16, 6, 12, 14); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '800 104px Board, sans-serif'; g.fillText(c.reverse ? 'R' : c.gear, 128, 110); g.font = '750 58px Board, sans-serif'; g.fillText(Math.round(c.speed * 3.6), 50, 86); g.font = '700 21px Board, sans-serif'; g.fillStyle = '#9aa0a4'; g.fillText('km/h', 50, 112);
    g.font = `750 ${right.length > 4 ? 40 : 54}px Board, sans-serif`; g.fillStyle = right[0] === '−' ? '#35e081' : right[0] === '+' ? '#ff6a5c' : '#ffd91a'; g.fillText(right, 205, 86); this.st.needsUpdate = true;
  }

  // ideal line ahead of the car: green while the current speed fits, red where it does not
  buildLine() {
    this.lineU = { uS: { value: 0 }, uV: { value: 0 }, uMode: { value: 1 }, uLen: { value: 1 } }; const g = new THREE.BufferGeometry();
    this.line = new THREE.Mesh(g, mat('in vec3 aS; out vec3 vS; out vec3 vP; void main(){ vS=aS; vP=position; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.); }', 'in vec3 vS; in vec3 vP; out vec4 o; uniform float uS,uV,uMode,uLen; void main(){ float d=vS.x-uS; d-=uLen*floor(d/uLen+.5); if(d<5.||d>340.) discard; float over=(uV-vS.z)/max(vS.z,8.); float k=smoothstep(-.03,.035,over),h=smoothstep(.03,.11,over); vec3 c=mix(mix(vec3(.05,.75,.25),vec3(1.,.72,.05),k),vec3(1.,.05,.02),h); float ch=fract((vS.x-abs(vS.y-.5)*1.1)/3.); float a=smoothstep(.0,.06,ch)*smoothstep(.62,.56,ch)*smoothstep(5.,14.,d)*smoothstep(340.,170.,d); if(uMode<1.5) a*=max(k,.0); float st=statAt(vP).r; o=vec4(c*(5.+9.*st),dense(a*.48)); }', this.lineU, { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); this.line.frustumCulled = false; this.line.renderOrder = 45; this.line.layers.set(1); this.scene.add(this.line);
  }
  layLine() {
    const T = this.track, N = T.N, st = 3, p = [], a = [], ix = [], o = {}; const pr = skillProfile(T, T.rl, this.sim.spec, .8); for (let i = 0; i <= N / st; i++) { const s = i * st % N, n = T.rl[s]; for (const e of [-.24, .24]) { T.point(s, n + e, o); p.push(o.x, o.y + .02, o.z); a.push(i * st, e > 0 ? 1 : 0, pr.v[s]); } if (i < Math.floor(N / st)) { const b = i * 2; ix.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(a), 3)); g.setIndex(ix); this.line.geometry.dispose(); this.line.geometry = g; this.lineU.uLen.value = N;
  }
  // the five red lamps under the start gantry
  buildLamps() { const g = new THREE.InstancedMesh(new THREE.CircleGeometry(.24, 18), new THREE.ShaderMaterial({ uniforms: { uN: { value: 0 } }, vertexShader: 'varying float vI; varying vec2 vU; void main(){ vI=floor(float(gl_InstanceID)/2.); vU=uv*2.-1.; gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.); }', fragmentShader: 'varying float vI; varying vec2 vU; uniform float uN; void main(){ float on=step(vI+.5,uN); float r=length(vU); vec3 c=mix(vec3(.10,.02,.02),vec3(150.,7.,3.)*(1.2-r*.6),on)*.125; gl_FragColor=vec4(sqrt(c/(1.+c)),1.); }' }), 10), bx = this.lampBox = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.35, .22), mat('out vec3 vP,vN; void main(){ vP=(modelMatrix*vec4(position,1.)).xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.); }', 'in vec3 vP,vN; out vec4 o; void main(){ o=vec4(fog(vec3(.012)*(shLight(normalize(vN))+uSunCol/PI*max(dot(normalize(vN),uSunDir),0.)*.2),vP),1.); }')); this.scene.add(bx); g.frustumCulled = false; g.renderOrder = 5; g.layers.set(1); this.lampMesh = g; this.scene.add(g); }
  hangLamps(at) { const T = this.track, o = {}, m = new THREE.Matrix4(), yaw = T.yaw[at - 1] + Math.PI, bx = this.lampBox, g = this.lampMesh; T.point(at - .4, 0, o); bx.position.set(o.x, o.y + 6.05, o.z); bx.rotation.y = yaw; for (let i = 0; i < 10; i++) { T.point(at - .58, 2.1 - Math.floor(i / 2) * 1.05, o); m.makeRotationY(yaw); m.setPosition(o.x, o.y + 6.33 - (i % 2) * .56, o.z); g.setMatrixAt(i, m); } g.instanceMatrix.needsUpdate = true; }

  // ---- controls outside of driving
  bind() {
    const ui = this.ui, tap = (id, f) => $(id).addEventListener('click', e => { e.preventDefault(); this.sound.start(); this.sound.setOn(!!this.cfg.sound); f(e); });
    for (const row of document.querySelectorAll('.opt[data-k]')) for (const [c, d] of [['.prev', -1], ['.next', 1]]) row.querySelector(c)?.addEventListener('click', () => { this.sound.start(); this.sound.setOn(!!this.cfg.sound); this.sound.shot(2400, .03, .12); this.turnRow(row.dataset.k, d); });
    tap('start', () => this.begin()); tap('bset', () => this.openSettings('menu')); tap('bsave', () => this.saves.open()); tap('bpad', () => this.openPad('menu')); tap('bpause', () => this.pause()); tap('bcam', () => this.nextView()); tap('breset', () => this.putBack()); tap('bagain', () => this.redo()); tap('bcup', () => this.openCup()); tap('brules', () => this.openRules()); tap('bgarage', () => this.openGarage()); tap('brew', () => this.turnBack()); tap('rwmore', () => this.turnBack()); tap('rwgo', () => this.goOn()); for (const b of document.querySelectorAll('.pickb')) b.addEventListener('click', () => { this.sound.start(); this.sound.setOn(!!this.cfg.sound); this.openList(b.closest('.opt').dataset.k); }); for (const [id, d] of [['gup', 1], ['gdn', -1]]) $(id).addEventListener('pointerdown', e => { e.preventDefault(); if (this.state === 'run') this.sim.player.input.shift = d; });
    this.input.onKey = k => { if (this.state === 'rew') { if (k === 'KeyZ' || k === 'Backspace') this.turnBack(); else if (['Enter', 'Space', 'ArrowUp', 'KeyW'].includes(k)) this.goOn(); return; } if (this.state === 'run') { if (k === 'KeyZ' || k === 'Backspace') this.turnBack(); if (k === 'KeyT') this.wall.step(1); if (k === 'KeyG') this.wall.step(-1); if (k === 'KeyC') this.nextView(); if (k === 'KeyR') this.sim.rule === 'drill' ? this.redo() : this.putBack(); if (k === 'Escape' || k === 'KeyP') this.pause(); if (k === 'KeyE') this.sim.player.input.shift = 1; if (k === 'KeyQ') this.sim.player.input.shift = -1; } else if (this.state === 'pause' && (k === 'Escape' || k === 'KeyP')) this.resume(); else if (this.state === 'menu' && k === 'Enter' && $('sheet').hidden) this.begin(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (['run', 'lights', 'intro'].includes(this.state)) this.pause(); this.sound.ctx?.suspend?.(); } else { if (this.cfg.sound) this.sound.ctx?.resume?.(); this.stayAwake(); } }); for (const t of ['gesturestart', 'dblclick']) document.addEventListener(t, e => e.preventDefault(), { passive: false });
    $('gl').addEventListener('pointerdown', () => { if (this.state === 'intro' && !this.online) this.introT = 99; });
    const P = this.pad; P.onPress = k => this.padPress(k); P.onDir = (d, stick) => { if (!(stick && this.padEl)) this.padDir(d, stick); }; /* on the controller page the stick is there to be tried out */ P.onChange = on => this.padChange(on);
    // a touch brings the controls on the screen back. It is also the only moment at which a phone lets a page start its sound and keep the screen on
    addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') this.padUse(false); }, true); const woke = () => { if (this.sound.ctx?.state !== 'running') { this.sound.start(); this.sound.setOn(!!this.cfg.sound); } this.stayAwake(); }; for (const t of ['pointerup', 'touchend']) addEventListener(t, woke, true);
  }

  // ---- game controller
  // With a controller nobody touches the screen, and a phone would switch it off in the middle of a race.
  async stayAwake() {
    if (this.lock || this.asking || !navigator.wakeLock || document.hidden || !(this.pad.on || ['run', 'lights', 'intro'].includes(this.state))) return; this.asking = true; this.busyT = performance.now();
    try { const l = this.lock = await navigator.wakeLock.request('screen'); l.addEventListener('release', () => { if (this.lock === l) this.lock = null; }); } catch { } this.asking = false;
  }
  // left lying in a menu for three minutes, the phone may sleep again
  tire(t) { if (['run', 'lights', 'intro'].includes(this.state)) this.busyT = t; else if (this.lock && t - this.busyT > 180000) { this.lock.release().catch(() => { }); this.lock = null; } }
  padUse(on) { if (on) { this.busyT = performance.now(); this.input.used = 'pad'; if (!this.lock) this.stayAwake(); } else if (this.input?.used === 'pad') this.input.used = 'touch'; if (on === this.padOn) return; this.padOn = on; $('app').classList.toggle('pad', on); if (on) this.choose(this.first()); }
  padChange(on) {
    $('bpad').textContent = on ? '手把已連上' : '手把'; $('bpad').classList.toggle('ok', on); if (this.padBack) this.openPad(...this.padBack);
    if (on) { this.padUse(true); return this.ui.toast(navigator.userActivation?.hasBeenActive === false ? '手把已連上，點一下螢幕打開聲音' : '手把已連上', 2600); }
    const was = this.padOn; this.padUse(false); this.input.used = 'touch'; if (was && !this.online && ['run', 'lights', 'intro'].includes(this.state) && !this.sim.player.driver) this.pause('手把斷線了。重新連上後按繼續，或直接用螢幕上的按鍵。'); else this.ui.toast('手把斷線了', 2600);
  }
  padPress(k) {
    const shown = this.padOn, st = this.state; this.padUse(true); if (st === 'load') return;
    if (!$('sheet').hidden) { if (k === 'b' || (k === 'menu' && (st === 'pause' || this.aside))) return this.sheetBack?.(); if (k === 'a' && shown) this.press(); return; }
    if (st === 'menu') { if (k === 'menu' && !$('start').disabled) return $('start').click(); if (k === 'a' && shown) this.press(); return; }
    if (st === 'photo') { if (this.shots.booth) return k === 'b' || k === 'menu' ? this.shots.leave() : k === 'a' ? this.press() : undefined; if (k === 'a') this.shots.shoot(); else if (k === 'b' || k === 'menu') this.shots.leave(); return; }
    if (st === 'rew') { if (k === 'a' || k === 'rt' || k === 'menu') this.goOn(); else if (k === 'x' || k === 'b') this.turnBack(); return; }
    if (k === 'menu') return this.pause(); if (st === 'intro') { if (k === 'a' && !this.online) this.introT = 99; return; } if (k === 'y') return this.nextView(); if (st !== 'run' || !this.input.enabled) return;
    if (this.sim.rule === 'drill' && (k === 'view' || k === 'b')) return this.redo(); if (k === 'view' || (k === 'b' && !$('breset').hidden)) return this.putBack(); const d = k === 'rb' || k === 'a' ? 1 : k === 'lb' || k === 'x' ? -1 : 0; if (d && this.cfg.gear !== 'auto') this.sim.player.input.shift = d;
  }
  // what can be chosen on the screen right now, in reading order
  choices() { const root = !$('sheet').hidden ? $('sheet') : this.state === 'menu' ? $('menu') : this.state === 'photo' && this.shots.booth ? $('paint') : null; return root ? [...root.querySelectorAll('.opt[data-k]:not(.ro):not(.typed),.set,button')].filter(e => (e.matches('.opt,.set') || !e.closest('.opt,.set')) && e.offsetParent !== null) : []; }
  first() { const L = this.choices(); return $('sheet').hidden ? $('start') : L.find(e => e.classList.contains('main')) ?? L[0]; }
  choose(e) {
    if (this.pick !== e) { this.pick?.classList.remove('pick'); this.pick = e || null; e?.classList.add('pick'); } const box = $('sheet').querySelector('.in'); if (!e || !box.contains(e)) return;
    const a = this.box(e), b = this.box(box), up = a.y - b.y - 44, dn = a.y + a.h - b.y - b.h + 44; if (up < 0) box.scrollTop += up; else if (dn > 0) box.scrollTop += dn;
  }
  press() { const e = this.pick; if (!e || !this.choices().includes(e)) return this.choose(this.first()); if (e.matches('.opt')) (e.querySelector('.pickb') || e.querySelector('.next')).click(); else if (e.matches('.set')) this.flip(e, 1, true); else e.click(); }
  flip(e, d, round) { const M = e.querySelectorAll('.num button'); if (M.length) return M[d < 0 ? 1 : 2].click(); const B = [...e.querySelectorAll('.seg button')], i = B.findIndex(b => b.classList.contains('on')), j = round ? (i + d + B.length) % B.length : clamp(i + d, 0, B.length - 1); if (j !== i) B[j].click(); }
  padDir(d, stick) {
    const booth = this.state === 'photo' && this.shots.booth; if ($('sheet').hidden && this.state === 'photo' && !booth) { this.shots.turn(d === 'left' ? 24 : d === 'right' ? -24 : 0, d === 'up' ? 16 : d === 'down' ? -16 : 0); return; } if ($('sheet').hidden && this.state === 'rew') { if (d === 'left' || d === 'down') this.turnBack(); else this.goOn(); return; } if ($('sheet').hidden && this.state === 'run' && !stick) { if (d === 'up') this.wall.step(1); else if (d === 'down') this.wall.step(-1); else if (d === 'left') this.turnBack(); return; }
    if ($('sheet').hidden && this.state !== 'menu' && !booth) return; const shown = this.padOn; this.padUse(true); const L = this.choices(), i = L.indexOf(this.pick), e = L[i], s = d === 'up' || d === 'left' ? -1 : 1; if (!shown || i < 0) return this.choose(this.first());
    if (d === 'left' || d === 'right') { if (e.matches('.opt')) return e.querySelector(s < 0 ? '.prev' : '.next').click(); if (e.matches('.set')) return this.flip(e, s); } const q = L[i + s]; if (q) { this.choose(q); this.sound.shot(2400, .03, .08); }
  }
  openPad(back, from) {
    const P = this.pad, on = P.on, k = (c, t = c.toUpperCase()) => `<i class="k ${c}" data-k="${c}">${t}</i>`, w = (c, t) => `<i class="k w" data-k="${c}">${t}</i>`; const D = [['trig', '板機', [['bin', '0 和 1'], ['lin', '線性']], '0 和 1：按下去就是全油門、全煞車。線性：按多深，力道就多大。'], ...(P.buzzes ? [['rum', '手把震動', [[1, '開'], [0, '關']]]] : [])];
    const html = on ? `<div class="try"><span>左搖桿</span><u class="mid"><i id="pst"></i></u><span>LT</span><u><i id="plt"></i></u><span>RT</span><u><i id="prt"></i></u></div><ul class="klist"><li>${w('stick', '左搖桿')}轉向</li><li>${w('rt', 'RT')}油門</li><li>${w('lt', 'LT')}煞車</li><li>${w('rb', 'RB')}${w('lb', 'LB')}升檔、降檔（手動換檔時）</li><li>${k('y')}換視角</li><li>${k('b')}停在賽道外時，回到賽道</li><li>${w('dir', '十字鍵')}上：選胎進站，下：取消，左：倒帶</li><li>${k('menu', '')}暫停</li></ul>${this.rows(D)}`
      : P.barred ? '<p>這個瀏覽器不讓這一頁讀取手把。用 Safari 或 Chrome 開啟同一個連結再試。</p>' : '<ol class="steps"><li>按 Xbox 鍵打開手把，再長按手把上緣的配對鍵幾秒，直到 Xbox 鍵快閃。</li><li>打開手機的「設定」，進「藍牙」，選「Xbox Wireless Controller」。</li><li>回到這裡點一下畫面，再按手把上的任何一個鍵。</li></ol><p class="wait">還沒收到手把的訊號</p><p class="credit">可以用的手把：Xbox Series X、Series S、有藍牙的 Xbox One（型號 1708）、Elite 2。</p>';
    const done = () => { this.padBack = null; this.padEl = null; from ? this.openSettings(back) : this.close(); }; this.sheet(on ? `${P.name}已連上` : '連接 Xbox 手把', html, [['完成', done, 1]], true); this.sheetBack = done; this.padBack = [back, from]; this.wire(D, back); this.padEl = on ? { st: $('pst'), lt: $('plt'), rt: $('prt'), k: [...$('sbody').querySelectorAll('.k')] } : null;
  }
  // the sheet shows what arrives, so that everybody can see at once whether the controller works
  padShow() { const P = this.pad, q = this.padEl, nb = !this.sheetBack; if (this.noBack !== nb) { this.noBack = nb; $('shint').lastElementChild.hidden = nb; } if (!q) return; q.st.style.left = `${50 + P.x * 46}%`; q.lt.style.width = `${P.lt * 100}%`; q.rt.style.width = `${P.rt * 100}%`; for (const e of q.k) e.classList.toggle('on', e.dataset.k === 'stick' ? P.x !== 0 : !!P.held[e.dataset.k]); }
  // what the car does, felt in the hands
  feel(t) {
    const P = this.pad, p = this.sim.player; if (!this.padOn || !this.cfg.rum || !P.buzzes || this.state !== 'run' || !p || p.driver || t < (this.buzzT || 0)) return; let kerb = 0, dirt = 0, slide = 0; for (const w of p.w) { if (w.surf === 1) kerb = 1; if (w.surf >= 3) dirt += .25; if (w.surf <= 2 && w.Fz > 200) slide = Math.max(slide, clamp((w.slip - .95) * 1.6, 0, 1)); }
    const go = clamp(p.speed / 14, 0, 1), hit = this.knock || 0; this.knock = 0; this.buzzT = t + (hit ? 200 : 90); const a = Math.max(hit, dirt * go * .45), b = Math.max(hit * .8, kerb * go * .35, dirt * go * .3, slide * go * .4); if (a > .03 || b > .03) P.buzz(a, b, hit ? 220 : 130);
  }
  // a row of the menu: what there is to choose from, what is chosen, whether it is fixed for now
  row(k) {
    const c = this.cfg, N = this.net, net = c.mode === 'net', guest = net && N.status === 'in' && !N.isHost, q = this.cup.q, on = { laps: ['laps', OPT.laps], level: ['ai', OPT.ai], type: ['ty', OPT.type] }[k]; if (k === 'track') return [OPT.track, net ? N.opt.tr : c.track, guest || c.mode === 'cup'];
    if (net && on) return [on[1], N.opt[on[0]], guest]; if (k === 'room') return [OPT.room, N.no]; if (k === 'side') return [OPT.side, N.side]; if (k === 'drill') return [CIRCUITS[c.track].drills.map((_, i) => i), c.drill];
    if (c.mode === 'cup' && q && ['season', 'laps', 'level'].includes(k)) return [OPT[k], { season: q.n, laps: q.laps, level: q.lv }[k], true]; return [OPT[k], c[k]];
  }
  turnRow(k, d) { const [L, v, shut] = this.row(k); if (!shut) this.setRow(k, L[(Math.max(0, L.indexOf(v)) + d + L.length) % L.length]); }
  setRow(k, v) {
    const c = this.cfg, N = this.net, net = c.mode === 'net';
    if (k === 'track') { if (c.track !== v) c.drill = 0; c.track = v; this.save(); if (net) { N.opt.tr = v; N.put({ o: { ...N.opt } }); store.set('netopt', N.opt); } this.pickCircuit(v); return this.drawMenu(); }
    if (net && ['laps', 'level', 'type'].includes(k)) { N.opt[{ laps: 'laps', level: 'ai', type: 'ty' }[k]] = v; N.put({ o: { ...N.opt } }); store.set('netopt', N.opt); if (k === 'type') this.crewKey = ''; return this.drawMenu(); }
    if (k === 'room') { N.no = v; this.drawMenu(); clearTimeout(this.roomT); this.roomT = setTimeout(() => N.open(N.no), 450); return; }
    if (k === 'side') { c.side = N.side = v; this.save(); N.put({ y: N.side }); this.crewKey = ''; return this.drawMenu(); }
    // the season decides where the next race is; leaving it brings back the circuit chosen before
    const was = c.mode; c[k] = v; if (c.mode === 'cup' && (k === 'mode' || k === 'season')) { if (was !== 'cup') c.home = c.track; this.toCup(); } else if (was === 'cup' && c.mode !== 'cup' && OPT.track.includes(c.home)) { if (c.track !== c.home) c.drill = 0; c.track = c.home; this.pickCircuit(c.track); } this.save(); if (k === 'mode') { if (c.mode === 'net') { if (!net) { N.team = c.team % 5; N.opt.tr = c.track; N.open(); } } else if (net) { N.exit(); this.pickCircuit(c.track, 0); } this.crewKey = ''; } if (k === 'team') { N.team = c.team % 5; N.chosen = true; if (net) N.put({ t: N.team }); } this.drawMenu(); if (k === 'team' || k === 'mode') this.stage();
  }
  toCup() { const t = this.cup.next(this.cfg.season); if (this.cfg.track !== t) this.cfg.drill = 0; this.cfg.track = t; this.pickCircuit(t, 380); }
  // all circuits, modes or corners at once
  openList(k) {
    const c = this.cfg, net = c.mode === 'net', [L, v, shut] = this.row(k), tr = net ? this.terms().tr : c.track; if (shut && !(k === 'track' && c.mode === 'cup')) return; if (shut) return this.openCup();
    const html = k === 'track' ? circuitList(tr, i => { const b = this.bestLap(i); return b ? fmt(b.t, 2) : ''; }) : k === 'mode' ? modeList(c.mode) : drillList(tr, v, i => this.drillBest(tr, i)?.t), done = () => this.close();
    this.sheet({ track: '選賽道', mode: '選模式', drill: CIRCUITS[tr].name + '的彎道' }[k], html, [['完成', done, 1]], k !== 'mode'); this.sheetBack = done; $('sheet').classList.add('pickl'); $('sbody').onclick = e => { const b = e.target.closest('button[data-i]'); if (!b) return; this.sound.shot(2400, .03, .12); this.close(); this.setRow(k, k === 'mode' ? b.dataset.i : +b.dataset.i); };
    const on = $('sbody').querySelector('.on'); if (this.padOn) this.choose(on); else if (on) $('sheet').querySelector('.in').scrollTop = Math.max(0, this.box(on).y - this.box($('sheet').querySelector('.in')).y - 90);
  }
  // the files are fetched once the choice has settled for a moment
  pickCircuit(i, wait = 380) { clearTimeout(this.pickT); this.pickT = setTimeout(() => this.state === 'menu' && this.openCircuit(i), wait); }
  // what the online room is about to race: the host's choice, or yours while you are the host
  terms() { const N = this.net, host = N.members.find(m => m.id === N.host), o = N.status === 'in' && !N.isHost ? host?.d.o : null, ok = (L, v, d) => (L.includes(v) ? v : d); return o ? { laps: ok(OPT.laps, o.laps, 3), ai: ok(OPT.ai, o.ai, -1), tr: ok(OPT.track, o.tr, 0), ty: ok(OPT.type, o.ty, 0), sky: ok(OPT.sky, o.sky, 0), wear: ok(OPT.wear, o.wear, 0), must: ok(OPT.must, o.must, 0) } : N.opt; }
  paintOf(m) { return this.terms().ty === 1 ? SIDES[m.side][1] : m.team; } // livery of someone in the room
  drawMenu() {
    const c = this.cfg, N = this.net, net = c.mode === 'net', inside = net && N.status === 'in', host = N.members.find(m => m.id === N.host), o = net ? this.terms() : null, tr = net ? o.tr : c.track, C = CIRCUITS[tr], guest = inside && !N.isHost;
    if (guest && this.state === 'menu' && (this.coming?.i ?? this.place.i) !== tr && this.wanted !== tr) { this.wanted = tr; this.pickCircuit(tr, 60); } if ((this.coming?.i ?? this.place.i) === tr) this.wanted = null;
    const v = { track: C.name, mode: MODE[c.mode], room: `${N.no} 號`, type: TYPES[o?.ty || 0], side: SIDES[N.side][0], laps: net ? o.laps : this.row('laps')[1], level: net ? (o.ai < 0 ? '不加' : LEVELS[o.ai][0]) : LEVELS[this.row('level')[1]][0], season: this.row('season')[1] + ' 站', ghost: c.ghost === 'pole' ? '桿位' : '自己', drill: this.corner[0], hold: c.hold === 'land' ? '橫拿' : '直拿' }, chips = (b, L) => { for (const h of L) { const i = document.createElement('i'); i.style.background = h; b.append(i); } };
    for (const row of document.querySelectorAll('.opt,.stat')) {
      const k = row.dataset.k, b = row.querySelector('b'), type = net ? ['nsolo', 'nteam', 'nelim'][o.ty] : c.mode; row.hidden = row.dataset.in ? !row.dataset.in.split(' ').some(q => q === c.mode || q === type) : false; if (k === 'hold' && innerWidth >= innerHeight) row.hidden = true; if (!k || !b) continue; row.classList.toggle('ro', !!(guest && ['track', 'type', 'laps', 'level'].includes(k) || !net && this.row(k)[2])); if (k === 'level') row.querySelector('span').textContent = net ? '電腦' : c.mode === 'rush' ? '難度' : '對手'; if (k === 'track') row.querySelector('span').textContent = c.mode === 'cup' ? `第 ${Math.min(this.cup.round() + 1, this.cup.size(c.season))} 站` : '賽道';
      if (k === 'team') { b.textContent = ''; chips(b, [TEAMS[c.team].a, TEAMS[c.team].b, TEAMS[c.team].c]); const t = document.createElement('span'); t.textContent = TEAMS[c.team].name; if (c.team > 4) t.className = 'zh'; b.append(t); } else { b.textContent = v[k]; b.classList.toggle('n', k === 'laps'); if (k === 'side') b.style.color = TEAMS[SIDES[N.side][1]].dot; }
    }
    // short rows stand side by side; a single one takes the whole width
    { let run = []; const end = () => { run.forEach((e, i) => e.classList.toggle('one', run.length % 2 === 1 && i === run.length - 1)); run = []; }; for (const e of $('pit').children) if (!e.hidden && e.offsetParent !== null || e.classList.contains('half') && !e.hidden) e.classList.contains('half') ? run.push(e) : end(); end(); } // half rows stand side by side; one without a partner takes the whole width
    $('h1').textContent = C.km; $('ctext').textContent = C.text; $('mtext').textContent = $('rtext').textContent = RULES[c.mode];
    { const q = net ? o : c; $('rulet').textContent = brief(q); $('brules').classList.toggle('ro', !!guest); $('garaget').textContent = (this.saves.many ? (N.name || '沒取名') + '，' : '') + `等\u2060級\u00a0${this.garage.level}`; }
    const m = c.mode, R = m === 'trial' ? this.bestLap(tr) : m === 'drill' ? this.drillBest(tr, c.drill) : ARCADE[m] ? store.get(this.tally(m, tr), null) : null; $('rec').innerHTML = !R ? '還沒有紀錄' : m === 'trial' ? fmt(R.t) : m === 'drill' ? chip(medalOf(R.t, this.corner[3])) + sec(R.t) : `${R.n} ${ARCADE[m][0]}`; $('rec').classList.toggle('n', !!R && !ARCADE[m]);
    if (m === 'cup') { const Z = this.cup; $('cuprec').textContent = Z.on ? `第 ${Z.place()} 名` : (b => (b ? `上季第 ${b} 名` : '還沒開始'))(store.get('cupbest' + c.season, 0)); }
    $('app').classList.toggle('net', net); $('crew').hidden = !net; this.drawStart(); if (!net) return;
    $('crewmsg').textContent = N.status === 'none' ? TEXT.none : N.status === 'lost' ? TEXT.lost : N.status === 'wait' ? '正在進入房間' : N.members.length < 2 ? this.away?.() ?? TEXT.alone : '';
    const list = $('crewlist'); list.textContent = ''; N.members.slice(0, 8).forEach((m, i) => { const li = document.createElement('li'), bar = document.createElement('i'), nm = document.createElement('b'), st = document.createElement('span'); bar.style.background = TEAMS[this.paintOf(m)].dot; nm.textContent = m.name || `車手 ${i + 1}`; st.textContent = [m.id === N.host ? '房主' : '', m.me ? '你' : '', m.quiet ? '沒有回應' : m.state === 'r' ? '比賽中' : m.place !== tr ? '載入賽道中' : ''].filter(Boolean).join('，'); li.append(bar, nm, st); list.append(li); });
    if (document.activeElement !== $('myname') && $('myname').value !== N.name) $('myname').value = N.name; const key = N.members.map(m => m.id + this.paintOf(m)).join() + this.place.i; if (this.state === 'menu' && inside && key !== this.crewKey) { this.crewKey = key; this.stage(); }
  }
  // the big button also reports what everybody is waiting for
  drawStart() {
    const c = this.cfg, N = this.net, net = c.mode === 'net', S = $('start'), tr = net ? this.terms().tr : c.track, load = this.coming ? `賽道載入中 ${Math.round(this.coming.p * 100)}%` : this.missed === tr ? '重新載入賽道' : this.place.i !== tr ? '賽道載入中' : ''; if (!net) { S.textContent = load || (c.mode === 'cup' ? this.cup.over ? '看總成績' : this.cup.on ? `跑第 ${this.cup.round() + 1} 站` : '開始賽季' : '出發'); S.disabled = !!load && this.missed !== tr; return; }
    const inside = N.status === 'in', host = N.members.find(m => m.id === N.host), busy = inside && !N.isHost && host?.state === 'r', late = inside && N.isHost ? N.members.filter(m => !m.me && !m.quiet && m.state !== 'r' && m.place !== tr).length : 0;
    S.textContent = N.status === 'wait' ? '連線中…' : N.status === 'none' ? '無法連線' : N.status === 'lost' ? '重新連線' : load ? load : N.isHost ? (late ? `等 ${late} 人載入賽道` : '開始比賽') : busy ? '等這場比完' : '等房主開始'; S.disabled = !(N.status === 'lost' || (inside && (this.missed === tr || (N.isHost && !load && !late)))); if (this.seeking?.()) { S.textContent = '找人中…'; S.disabled = true; }
  }
  toMenu(first) { this.state = 'menu'; this.cutAir = true; this.wall?.show(false); $('app').classList.remove('rew'); this.ui.show('rewind', false); this.ui.show('meter', false); this.aside = false; if (this.online) this.net.leaveRace(); $('app').classList.remove('veil'); clearTimeout(this.redoT); $('gl').classList.remove('dim'); this.gate.hide(); if (this.cfg.mode === 'cup' && this.cfg.track !== this.cup.next(this.cfg.season)) { this.toCup(); this.save(); } for (const k of ['hud', 'pads', 'tools', 'lights', 'sheet', 'turn']) this.ui.show(k, false); this.sheetBack = this.padBack = this.padEl = null; this.ui.show('menu', true); this.choose(this.padOn ? $('start') : null); this.ui.cls('board', 'on', false); this.ui.cls('toast', 'on', false); this.drawMenu(); this.stage(); this.layout(); this.menuT = first ? 0 : 3; this.saves.nudge(); }
  // cars waiting on the grid behind the menu: yours, or everyone in the online room
  stage() {
    const N = this.net, room = this.cfg.mode === 'net' && N.status === 'in' && N.members.some(m => m.me) ? N.members.slice(0, 8) : null; let e = room ? room.map(m => ({ player: m.me, peer: m.me ? '' : m.id, livery: this.terms().ty === 1 ? this.paintOf(m) : m.me ? this.cfg.team : m.team, num: TEAMS[m.team].num })) : null; if (!e || !e.some(q => q.player)) e = [{ player: true, livery: this.cfg.team, num: TEAMS[this.cfg.team].num, name: '你' }];
    this.sim.setup('race', e, 1); for (const c of this.sim.cars) { c.hold = true; for (let i = 0; i < 240; i++) c.step(1 / 240); } this.field.assign(e.map(q => ({ livery: q.livery, num: q.num })), e.findIndex(q => q.player)); this.fx.reset(); this.lampMesh.material.uniforms.uN.value = 0; this.sim.phase = 'idle';
  }

  begin() {
    const c = this.cfg, net = c.mode === 'net', me = { player: true, livery: c.team, num: TEAMS[c.team].num, name: '你', side: 0 }; let list = [me]; if (this.missed != null && this.state === 'menu') { this.missed = null; return this.openCircuit(net ? this.terms().tr : c.track); }
    if (net) { if (this.net.status === 'lost') this.net.open(); else this.net.start([...TEAMS.map(t => t.num), ...NUMS], SIDES.map(q => q[1])); return; } if (this.state === 'menu' && (this.coming || this.place.i !== c.track)) return;
    if (c.mode === 'cup' && this.cup.over) return this.openCup(); const Z = this.cup, lv = this.row('level')[1], n = c.mode === 'duel' ? 1 : 7, ai = RIVALS.slice(0, n).map((name, i) => ({ name, k: i + 1, num: NUMS[i], livery: (c.team + 1 + (i >> 1) + (i === 6 ? 1 : 0)) % 5, skill: this.skill(lv, i, n) })), at = k => [...ai.slice(0, k), me, ...ai.slice(k)];
    if (c.mode === 'race') list = at(c.pos); else if (c.mode === 'cup') { for (const e of ai) e.skill = clamp(e.skill + Z.form(e.k), .05, 1); ai.sort((a, b) => b.skill - a.skill); list = at(c.pos); } else if (c.mode === 'chase') { ai.forEach((e, i) => { e.skill = Math.min(1, PREY[c.level] + i * .08); }); list = at(0); } else if (c.mode === 'elim') list = at(3); else if (c.mode === 'duel') { ai[0].skill = LEVELS[c.level][2]; list = at(1); }
    else if (c.mode === 'team') { list = at(c.pos); list.forEach((e, i) => { e.side = i % 2 === c.pos % 2 ? 0 : 1; e.livery = e.side ? (c.team === 5 && [4, 5, 6].includes(this.garage.paint.a) ? 2 : FOE[c.team]) : c.team; }); }
    else if (c.mode === 'pass') { ai.forEach((e, i) => { [e.skill, e.pace] = SLOW[c.level]; }); list = at(0); }
    this.launch(list, c.mode === 'elim' ? 99 : this.row('laps')[1]);
  }
  skill(level, i, n) { const [, lo, hi] = LEVELS[level]; return hi - (hi - lo) * (n > 1 ? i / (n - 1) : .5); }
  // a race called in the online room
  beginNet(R) {
    const N = this.net, nAI = R.m.filter(q => !q[0]).length; let k = 0; if (R.tr !== this.place.i) { N.leaveRace(); this.ui.toast('賽道還沒載入，這場先跳過', 4000); return this.drawMenu(); } const list = R.m.map(([id, livery, num, side]) => id ? { player: id === N.me, peer: id === N.me ? '' : id, livery: id === N.me && R.ty !== 1 && this.cfg.team === 5 ? 5 : livery, num, side, name: id === N.me ? '你' : N.here(id)?.name || '車手' } : { livery, num, side, name: RIVALS[k], skill: this.skill(Math.max(0, R.ai), k++, nAI) });
    this.launch(list, R.ty === 2 ? 99 : R.laps); this.sim.netClock = () => N.now(); if (R.ty === 2) { this.sim.waits = () => !R.running; N.onCuts = L => { for (const i of L) if (this.sim.cars[i] && !this.sim.cars[i].cut) this.sim.takeOut(this.sim.cars[i]); }; } N.onDrive = c => (R.live ? this.sim.adopt(c) : (c.remote = null)); N.attach(this.sim.cars); R.cuts = this.sim.cuts;
  }
  launch(list, laps) {
    $('app').classList.remove('veil', 'net'); this.ui.show('sheet', false); this.sheetBack = this.padBack = this.padEl = null; this.choose(null); $('myname').blur(); const c = this.cfg, me = list.find(e => e.player); if (this.auto) me.auto = true, me.skill = .95;
    clearTimeout(this.pickT); clearTimeout(this.redoT); this.sim.netClock = this.sim.waits = null; let out = this.place.C.out, opt = { level: c.level }; if (this.rule === 'drill') { const [, a, b] = this.corner, s = this.track.wrapS(a - RUN.before); out = [s, this.sim.profile.v[Math.floor(s)] * .97]; opt = { len: b - a + RUN.before + RUN.after }; }
    if (this.racing && this.rule !== 'elim') { const R = this.net.race, q = R ? R.w : c, sky = new Sky(q.sky, R ? R.w.seed : Math.floor(Math.random() * 1e9) + 1, laps * this.sim.profile.time * 1.17), w = sky.at(0); Object.assign(opt, { pits: true, wear: q.wear, must: !!q.must, sky }); me.tyre = c.tyre >= 0 ? c.tyre : pick(q.must && laps > 1 ? Math.ceil(laps * .55) : laps, laps, w, sky.at(40), Math.max(.01, q.wear), .1); if (!q.wear && c.tyre < 0 && w < .2) me.tyre = 1; }
    if (!this.online && !['trial', 'drill'].includes(c.mode)) me.spec = this.garage.spec(this.sim.spec);
    this.sim.setup(this.racing ? 'race' : 'trial', list, laps, this.rule, out, opt); this.field.assign(list.map(e => ({ livery: e.livery, num: e.num })), list.indexOf(me)); this.fx.reset(); const p = this.sim.player; this.aid = new Aid(p, this.track, this.sim.spec); this.wall.begin(); this.past.begin(this.sim); this.marks = new Marks(this.track, this.place.C.drills, skillProfile(this.track, this.track.rl, this.sim.spec, 1, this.sim.live)); if (this.sim.live) skillProfile(this.track, this.track.rl, this.sim.spec, .66, true); this.paid = null; this.cutAir = true; $('app').classList.remove('rew'); this.ui.show('rewind', false);
    this.input.clear(); this.input.steer = 0; this.applyControls(); this.setView(); $('app').classList.toggle('trialing', c.mode === 'trial' || c.mode === 'drill'); this.gate.hide(); this.counted = false; this.dtr = []; this.ui.show('menu', false); this.lapsDone = []; this.best = this.bestLap(); this.ownT = this.best ? store.get(this.key('ghost'), null)?.t : undefined; this.passBest = this.arcade ? store.get(this.tally(), null) : null; this.warned = 99; this.ghost = c.mode === 'trial' ? (c.ghost === 'pole' ? this.poleGhost() : this.loadGhost()) : c.mode === 'drill' ? this.loadDrill() : null; this.rec = []; this.ui.sectors([]); this.sb = []; this.secCol = []; this.cornerK = -1; this.ui.set('delta', ''); this.ui.cls('delta', 'up', false); this.ui.cls('delta', 'dn', false); this.state = 'intro'; this.introT = 0; this.layout(); this.ui.show('turn', this.vp.rot); if (this.racing) for (const q of this.sim.cars) for (let i = 0; i < 200; i++) q.step(1 / 240);
    this.ui.show('meter', !!c.meter); this.stayAwake(); this.sound.start(); this.sound.setOn(!!c.sound); if (!this.racing) this.introT = this.vp.rot ? 0 : 1.4;
  }
  applyControls() { const c = this.cfg, I = this.input, A = $('app').classList; I.mode = c.steer; I.sens = c.sens; I.auto = c.gas === 'auto'; I.bin = c.trig !== 'lin'; A.toggle('tap', c.steer === 'tap'); A.toggle('autogas', c.gas === 'auto'); A.toggle('manual', c.gear !== 'auto'); A.toggle('mir', !!c.mir); this.mbox = null; this.lineU.uMode.value = c.line; this.reach = 0; if (this.aid) this.aid.off = null; if (this.sim.player) this.sim.player.assist = { tc: c.tc ? 1 : 0, abs: c.abs ? 1 : 0, esc: c.esc ? (c.ez > 1 ? 1 : .8) : 0, counter: [0, .6, 1][c.sa] || 0, auto: c.gear === 'auto' }, this.gentle(c.ez > 1); }
  // what the easy level changes on the car itself: more grip, firmer ground beside the road, calmer steering at full speed
  gentle(on) { const p = this.sim.player; p.grip = on ? 1.1 : 1; p.easy = on; p.calm = on ? .3 : .2; if (this.aid) this.aid.gentle = on; }
  startRun() {
    this.ui.show('turn', false); for (const k of ['hud', 'pads', 'tools']) this.ui.show(k, true); this.ui.show('place', !['trial', 'drill'].includes(this.cfg.mode)); this.ui.show('bagain', this.sim.rule === 'drill'); this.ui.show('secs', this.racing || this.cfg.mode === 'trial'); this.input.enabled = true; this.layout(); this.rig.cut(); if (this.racing) { this.state = 'lights'; this.lt = 0; this.goT = null; this.hold = .7 + Math.random() * 1.6; this.ui.show('lights', true); } else { this.state = 'run'; this.ui.toast({ pass: '超越前面的車', rush: '衝過前面的光門', chase: `追上 ${this.sim.hunt?.car.meta.name}`, drill: this.drillAim().replace(/^(..) (.*)$/, (_, a, b) => (a === '最佳' ? `${a} ${b}` : `${b}內拿${a}`)) }[this.sim.rule] ?? '通過起終點線後開始計時', 2600); }
  }
  pause(note) {
    if (!['run', 'lights', 'intro'].includes(this.state)) return; if (this.online) { this.input.clear(); this.aside = true; this.sheet('比賽還在進行', '<p>連線比賽不能暫停，車子會自己滑行。</p>', [['繼續', () => this.resume(), 1], ['設定', () => this.openSettings('pause')], ['離開比賽', () => { this.net.leaveRace(); this.toMenu(); }]]); this.sheetBack = () => this.resume(); return; }
    this.was = this.state; this.state = 'pause'; this.input.clear(); this.sound.setOn(false); const laps = this.lapsDone.slice(-6).map(l => `<tr><td>第 ${l.n} 圈</td><td class="n">${fmt(l.time)}</td><td>${l.valid ? '' : '不計'}</td></tr>`).join(''); this.sheet('暫停', (note ? `<p>${note}</p>` : '') + (laps ? `<table>${laps}</table>` : note ? '' : '<p>按繼續回到賽道。</p>'), [['繼續', () => this.resume(), 1], ['重新開始', () => this.begin()], ['拍照', () => this.photo()], ['設定', () => this.openSettings('pause')], ['回主選單', () => this.toMenu()]]); this.sheetBack = () => this.resume(); }
  close() { $('app').classList.remove('veil'); this.ui.show('sheet', false); this.choose(this.padOn && this.state === 'menu' ? $('start') : null); }
  resume() { this.close(); this.aside = false; if (this.online) return; this.state = this.was; this.last = performance.now(); this.sound.setOn(!!this.cfg.sound); }
  sheet(title, html, btns, wide) { this.sheetBack = this.padBack = this.padEl = null; $('sheet').classList.remove('pickl'); $('sheet').classList.toggle('wide', !!wide); $('sbody').onclick = null; $('sh').textContent = title; $('sbody').innerHTML = html; const b = $('sbtn'); b.textContent = ''; for (const [t, f, m] of btns) { const e = document.createElement('button'); e.textContent = t; if (m) e.className = 'main'; e.addEventListener('click', () => { this.sound.start(); f(); }); b.append(e); } $('app').classList.add('veil'); this.ui.show('sheet', true); $('sheet').querySelector('.in').scrollTop = 0; this.choose(this.padOn ? this.first() : null); }
  openSettings(back) {
    const D = [['ez', '操作難度', [[2, '簡單'], [1, '標準'], [0, '困難']], '簡單：車子會幫忙轉彎和煞車，抓地力高一點，開出賽道也比較不會失控。標準：幫得比較少。困難：轉向和煞車都靠自己。下面每一項還可以單獨改。'], ['sa', '轉向輔助', [[2, '強'], [1, '標準'], [0, '關']], '標準：過彎時幫你補上不夠的方向，放手會自己順著路走，但急彎還是要你轉。強：車子會自己沿著賽道走，你只要決定靠哪一邊。'], ['ba', '煞車輔助', [[1, '開'], [0, '關']], '進彎前車速太快會自動收油煞車，這時煞車踏板會亮。它煞得比較保守，想跑更快可以關掉。'], ['steer', '轉向方式', [['slide', '滑動'], ['tap', '按鍵']], '滑動：手指在滑軌上的位置，就是方向盤打的角度。按鍵：按哪邊就轉哪邊。'], ['sens', '轉向靈敏度', [[.75, '低'], [1, '中'], [1.35, '高']]], ['gas', '油門', [['hand', '手動'], ['auto', '自動']], '自動油門只需要操作方向和煞車。'], ['gear', '換檔', [['auto', '自動'], ['hand', '手動']], '手動：用踏板上方的＋、−換檔，手把用 RB、LB。'], ['tc', '循跡控制', [[1, '開'], [0, '關']], '關掉後，低檔全油門容易打滑。'], ['abs', '防鎖死煞車', [[1, '開'], [0, '關']], '關掉後，煞車踩下去輪胎會鎖死，方向也會跟著失靈。'], ['esc', '車身穩定', [[1, '開'], [0, '關']], '關掉後，車尾比較容易甩出去。'], ['mir', '後視鏡', [[1, '開'], [0, '關']]], ['line', '行車線', [[2, '全程'], [1, '煞車區'], [0, '關閉']]], ['sound', '聲音', [[1, '開'], [0, '關']]], ['quality', '畫質', [['auto', '自動'], ['high', '高'], ['mid', '中'], ['low', '低']], '自動：先顧順暢，再盡量畫得清楚。'], ['fps', '每秒格數', [[0, '螢幕上限'], [60, '60']], '螢幕上限：螢幕給多少就跑多少，撐不住會自動退回 60 左右。比較耗電，手機也會比較燙。' + this.rateNote()], ['meter', '效能顯示', [[1, '開'], [0, '關']], '在畫面上方顯示每秒幾格、掉了多少、3D 畫面的大小，以及程式和顯示晶片畫一格各要幾毫秒。']];
    const done = () => { if (back === 'pause') { if (!this.online) this.state = this.was; this.pause(); } else this.close(); };
    this.sheet('操作與設定', this.rows(D) + '<p class="credit">賽道的中線來自 TUMFTM racetrack-database（LGPL-3.0），原始資料 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 貢獻者；新加坡和摩納哥的來自 bacinger/f1-circuits（MIT）。高低差與行車線參考 TracingInsights 整理的 2025 年排位資料，周圍的看台與樹木是示意。樹木用 ez-tree（MIT）產生，數字字體是 Sofia Sans（OFL）。車隊與贊助商都是虛構的。' + (TEXT.more || '') + '</p>', [['完成', done, 1], ['手把', () => this.openPad(back, 1)]]); this.sheetBack = done; this.wire(D, back); if (this.padOn) this.choose(this.choices()[0]);
  }
  // what the browser really hands out, and how to get more of it on an iPhone
  rateNote() { const hz = Math.round(1000 / this.pace.P), ios = /iP(hone|ad|od)/.test(navigator.platform) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1; return `目前這個瀏覽器給 ${hz}Hz。` + (ios && hz < 100 && TEXT.fast ? TEXT.fast : ''); }
  // rows of choices in a sheet
  rows(D, val = k => this.cfg[k]) { return D.map(([k, n, o, h]) => `<div class="set"><span>${n}</span><div class="seg${o.length > 6 ? ' many' : ''}">${o.map(([v, t], i) => `<button data-k="${k}" data-i="${i}" class="${val(k) === v ? 'on' : ''}">${t}</button>`).join('')}</div>${h ? `<small>${h}</small>` : ''}</div>`).join(''); }
  wire(D, back) { $('sbody').onclick = e => { const b = e.target.closest('button[data-k]'); if (!b) return; const d = D.find(x => x[0] === b.dataset.k), v = d[2][+b.dataset.i][0]; this.cfg[d[0]] = v; if (d[0] === 'ez') Object.assign(this.cfg, EASE[v]); this.save(); for (const x of $('sbody').querySelectorAll('button[data-k]')) { const q = D.find(y => y[0] === x.dataset.k); x.classList.toggle('on', q[2][+x.dataset.i][0] === this.cfg[q[0]]); } if (d[0] === 'quality') this.applyQuality(); if (d[0] === 'fps') this.applyRate(); if (d[0] === 'meter') this.ui.show('meter', !!v && this.state !== 'menu'); if (back === 'pause') this.applyControls(); }; }
  setView() { this.rig.mode = VIEWS[this.cfg.view]; this.rig.cut(); $('app').classList.toggle('ck', this.rig.mode === 'cockpit'); }
  nextView() { this.cfg.view = (this.cfg.view + 1) % VIEWS.length; this.setView(); this.save(); this.ui.toast(['追車視角', '遠距視角', '車頂視角', '座艙視角'][this.cfg.view], 1000); }
  putBack() { const p = this.sim.player; if (this.state !== 'run') return; if (this.sim.rule === 'drill') return this.redo(); this.sim.rescue(p); p.lap.valid = false; this.backT = 0; }

  // ---- ghost of the best lap driven on this device, stored as small integers
  loadGhost() { const g = store.get(this.key('ghost'), null); if (!g || !this.bestLap()) return null; try { const s = atob(g.d), a = new Int16Array(s.length / 2), b = new Uint8Array(a.buffer); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return { t: g.t, a, trace: g.tr }; } catch { return null; } }
  saveBest(rec, best) { const a = new Int16Array(this.rec.length); this.rec.forEach((v, i) => (a[i] = v)); const b = new Uint8Array(a.buffer); let s = ''; for (const v of b) s += String.fromCharCode(v); const tr = [...rec.trace].map(v => +v.toFixed(2)); store.set(this.key('ghost'), { t: rec.time, d: btoa(s), tr }); this.ownT = rec.time; if (best) { store.set(this.key('best'), { t: rec.time, s: rec.s }); this.best = { t: rec.time, s: rec.s }; } if (this.cfg.ghost !== 'pole') this.ghost = { t: rec.time, a, trace: tr }; }
  // the lap that won pole position in 2025: the recorded speed along the fast line, a dozen places a second
  poleGhost() {
    const T = this.track, N = T.N, D = this.sim.dStep, t = new Float64Array(N + 1), P = i => T.point(i, T.rl[i % N], {}); let a = P(0); for (let i = 0; i < N; i++) { const b = P(i + 1); t[i + 1] = t[i] + Math.hypot(b.x - a.x, b.z - a.z) / Math.max(12, (T.f1[i] + T.f1[(i + 1) % N]) / 7.2); a = b; }
    const k = this.place.pole / t[N], L = []; for (let j = 0, i = 0; j / 12 < this.place.pole; j++) { const q = j / 12 / k; while (t[i + 1] < q) i++; const s = i + (q - t[i]) / (t[i + 1] - t[i]), p = T.point(s, T.at(T.rl, s), {}), n = T.point(s + 2, T.at(T.rl, s + 2), {}); L.push(Math.round(p.x * 16), Math.round(p.z * 16), Math.round(Math.atan2(n.x - p.x, n.z - p.z) * 5000)); }
    return { t: this.place.pole, a: Int16Array.from(L), trace: Array.from({ length: this.sim.nStep + 1 }, (_, m) => t[Math.min(N, m * D)] * k) };
  }

  // ---- practising one corner
  drillKey(tr = this.place.i, i = this.cfg.drill) { return `drill.${CIRCUITS[tr].id}.${i}`; }
  drillBest(tr, i) { const q = store.get(this.drillKey(tr, i), null); return q && q.t > CIRCUITS[tr].drills[i]?.[3] * .7 ? q : null; }
  loadDrill() { const q = this.drillBest(this.place.i, this.cfg.drill); this.dbest = q; if (!q?.d) return null; try { const s = atob(q.d), a = new Int16Array(s.length / 2), b = new Uint8Array(a.buffer); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return { t: q.g ?? q.t, a, line: q.l }; } catch { return null; } }
  // the next medal to win
  drillAim() { const ref = this.corner[3], m = this.dbest ? medalOf(this.dbest.t, ref) : null, k = m == null ? 2 : m - 1; return k < 0 ? `最佳 ${sec(this.dbest.t)} 秒` : `${MEDALS[k][0]} ${goalOf(ref, k).toFixed(2)} 秒`; }
  drillDone(e) {
    const old = this.dbest?.t, ref = this.corner[3], nb = e.valid && (old == null || e.t < old), m = e.valid ? medalOf(e.t, ref) : null; if (nb || e.valid && !(e.t >= (this.ghost?.t ?? 1e9))) { const a = Int16Array.from(this.rec), b = new Uint8Array(a.buffer), t = Math.round(e.t * 1000) / 1000; let s = ''; for (const v of b) s += String.fromCharCode(v); store.set(this.drillKey(), { t: nb ? t : old, d: btoa(s), l: this.dtr, ...(nb ? {} : { g: t }) }); this.ghost = this.loadDrill(); }
    this.ui.board(e.t.toFixed(2), !e.valid ? '不計' : m == null ? '再快一點' : MEDALS[m][0], old == null ? '' : sgn(e.t - old), nb ? 'up' : 'dn', 2600); this.ui.cls('b2', 'long', e.valid && m == null); this.sound.shot(nb ? 1570 : 700, .16, .12, 'square'); clearTimeout(this.redoT); this.redoT = setTimeout(() => this.redo(), 1900);
  }
  // again from the start, without a break
  redo() {
    const S = this.sim, cl = $('gl').classList; if (this.state !== 'run' || S.rule !== 'drill' || cl.contains('dim')) return; clearTimeout(this.redoT); cl.add('dim');
    this.redoT = setTimeout(() => { if (this.state !== 'run') return cl.remove('dim'); S.retry(); this.rec = []; this.dtr = []; this.gh = -1; this.aid.off = null; this.backT = 0; this.rig.cut(); this.ui.set('delta', ''); this.ui.cls('delta', 'up', false); this.ui.cls('delta', 'dn', false); requestAnimationFrame(() => requestAnimationFrame(() => cl.remove('dim'))); }, 190);
  }
  ghostAt(t) { const g = this.ghost; if (!g) return null; const f = t * 12, i = Math.floor(f), n = g.a.length / 3; if (i + 1 >= n) return null; const u = f - i, a = g.a, x = (a[i * 3] + (a[i * 3 + 3] - a[i * 3]) * u) / 16, z = (a[i * 3 + 1] + (a[i * 3 + 4] - a[i * 3 + 1]) * u) / 16; let y0 = a[i * 3 + 2] / 5000, y1 = a[i * 3 + 5] / 5000, d = y1 - y0; if (d > Math.PI) d -= 6.28318; if (d < -Math.PI) d += 6.28318; this.gh = this.gh ?? -1; const L = this.track.locate(x, z, this.gh, this.gl || (this.gl = {})); this.gh = L.s; const T = this.track; return { x, z, yaw: y0 + d * u, y: T.at(T.y, L.s) + clamp(L.n, -7, 7) * T.bank[L.i] }; }

  // ---- frame
  loop(t) {
    if (this.dead) return; requestAnimationFrame(q => this.loop(q)); this.pad.poll(t); this.padShow(); this.tire(t); if (t - (this.mindT || 0) > 350) { this.mindT = t; this.mind(); }
    // behind a sheet nothing needs to be smooth, and in the pause nothing moves at all: the phone may cool down
    const rest = this.state === 'pause' ? 130 : this.ui.el.sheet.hidden ? 0 : 30; let ms = t - this.last; if (ms < Math.max(1, rest)) return; if (rest) { this.pace.raf = this.pace.last = t; this.pace.pause(20); ms = Math.min(ms, 50); } else if (!(ms = this.pace.tick(t))) return;
    this.last = t; if (this.lost) return; if (this.pace.ahead && !rest) this.overlap(ms / 1000); else { const t0 = performance.now(); this.frame(ms / 1000); if (!rest) this.pace.spent(performance.now() - t0); } this.feel(t); if (this.cfg.meter && (this.mt = (this.mt || 0) + 1) % 30 === 0) this.meter(t);
  }
  // shows the picture that is waiting and begins the next one as soon as this refresh is over (see Pace.ahead)
  overlap(dt) {
    if (this.due) return; const t0 = performance.now(); this.gauge.begin(); if (this.drawn) this.show(); this.drawn = null; const a = performance.now() - t0; this.due = () => {
      this.due = null; if (this.dead || this.lost) return; const t1 = performance.now(); this.apart = true; try { this.frame(dt); } finally { this.apart = false; } this.r.getContext().flush(); this.gauge.end(t0); this.pace.spent(a + performance.now() - t1);
    }; if (!this.bell) { this.bell = new MessageChannel(); this.bell.port1.onmessage = () => this.due?.(); } this.bell.port2.postMessage(0);
  }
  keepPace() { const P = this.pace; if (P.auto && P.free) store.set('pace', { dpr: P.dpr, size: +P.size.toFixed(2), level: P.level, run: P.fast ? 1 : 0, boost: +P.boost.toFixed(2) }); }
  // read-out for judging a device: pictures per second, share of late ones, size of the scene in pixels, ms of script and of the graphics chip, refresh rate, chip
  meter(t) {
    const P = this.pace, f = this.mf ? 30000 / (t - this.mf) : 0; this.mf = t; if (this.chip === undefined) { const gl = this.r.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'); this.chip = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER)).replace(/^ANGLE \(|, ?(D3D|OpenGL|Vulkan|Unspecified)[^)]*\)?$|\(TM\)|\(R\)| \(0x\w+\)|Direct3D.*$/g, '').replace(/^[^,]+, /, '').trim().slice(0, 34); }
    this.ui.set('meter', `${Math.round(f)} fps　掉幀 ${(P.share / (1 + P.share) * 100).toFixed(1)}%　${this.post.w}×${this.post.h}　程式 ${P.cpu.toFixed(1)}　繪圖 ${P.gpu.toFixed(1)} ms　${Math.round(1000 / P.P)} Hz${P.level < 2 ? '　精簡 ' + (2 - P.level) : ''}　${this.chip}\n畫面 ${this.vp.sw}×${this.vp.sh}　螢幕 ${screen.width}×${screen.height}　邊距 ${this.areaKey.split(',').slice(2).map(v => Math.round(parseFloat(v))).join(' ')}${navigator.standalone ? '　主畫面' : ''}`);
  }
  frame(dt, warm) {
    if (!this.sized) this.fit(); this.time += dt; U.uTime.value = this.time; const S = this.sim, p = S.player, aspect = this.vp.w / this.vp.h, go = ['run', 'lights', 'done'].includes(this.state);
    const R = this.net.race, tl = R ? this.net.now() : 0; if (this.state === 'intro') { this.introT += dt; if (R ? tl > -5.6 : this.introT > (this.racing ? 4.6 : 1.5)) this.startRun(); }
    if (this.state === 'lights') { this.lt = R ? tl + 5.5 : this.lt + dt; const n = clamp(Math.floor(this.lt / .95), 0, 5); if (n !== S.lights) { S.lights = n;[...$('lights').children].forEach((e, i) => e.classList.toggle('on', i < n)); this.lampMesh.material.uniforms.uN.value = n; if (n) this.sound.shot(620, .10, .12, 'square'); } if (R ? tl >= 0 : this.lt > 4.75 + this.hold) { if (R) R.live = true; S.lights = 0; S.phase = 'race'; S.openRace(); this.goT = 0; S.player.hold = !!S.player.driver;[...$('lights').children].forEach(e => e.classList.remove('on')); this.lampMesh.material.uniforms.uN.value = 0; this.sound.shot(1240, .30, .14, 'square'); setTimeout(() => this.ui.show('lights', false), 900); this.state = 'run'; } }
    if (this.state === 'rew') this.rewinding(dt);
    if (go) { if (this.arcade && !S.over && !S.hunt?.hold) this.countdown(S.left); if (this.goT != null) { this.goT += dt; let left = 0; for (const c of S.cars) if (c.hold && !c.remote) { if (!c.driver || this.goT >= c.react) c.hold = false; else left++; } if (!left) this.goT = null; } if (R) this.others(dt); if (this.input.enabled) this.controls(dt, p); const n = Math.max(1, Math.ceil(dt * 340)), h = dt / n; for (let i = 0; i < n; i++) S.step(h); if (R && R.live) this.net.send(p); this.events(); if (this.canBack) this.past.tick(S, dt, this.lapsDone.length); if (this.state === 'run') { const m = this.marks.update(p, dt); if (m && S.rule !== 'drill') this.ui.mark(...m); } if (this.state === 'run' && S.rule === 'drill' && !S.over) { const k = Math.floor((p.progress - S.from) / 10); while (this.dtr.length <= k) this.dtr.push(+p.lap.time.toFixed(2)); } if (S.over) this.gate.hide(); else if (S.gate) this.gate.place(this.track, S.gate.s); else if (S.rule === 'drill') this.gate.place(this.track, this.track.wrapS(S.from + S.opt.len), true); if (this.state === 'run' && (this.cfg.mode === 'trial' || S.rule === 'drill' && !S.over) && p.lap.open) { const k = Math.floor(p.lap.time * 12); while (this.rec.length / 3 <= k) this.rec.push(Math.round(p.x * 16), Math.round(p.z * 16), Math.round(Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw)) * 5000)); } }
    for (const c of S.cars) { if (c.remote && !c.meta.player) c.wheelTurn = c.steer * 5.2; c.brakeLight = (c.brake > .1 && c.vx > 4 ? 1 : 0) * (.6 + .4 * Math.sin(this.time * 40)); c.wheelTurn = c.steer * 5.2; }
    // cameras
    if (this.state === 'menu') this.menuCam(dt, aspect); else if (this.state === 'photo') this.shots.drive(aspect); else if (this.state === 'intro') this.introCam(aspect); else if (p.pit && p.pit.ph === 'stop' && this.rig.mode !== 'cockpit') { this.boxCam(p, aspect); this.boxed = true; } else { if (this.boxed) { this.boxed = false; this.rig.cut(); } this.field.pose(p, this.body || (this.body = new THREE.Matrix4())); this.rig.drive(p, this.body, dt, aspect); }
    this.roof = this.state === 'menu' ? 0 : this.under(p.loc.s); { const K = S.sky ?? (this.state === 'menu' ? this.menuSky() : null); this.air.update(this.state === 'pause' || this.state === 'photo' ? 0 : dt, this.cam, K, S.sky ? S.skyTime : 0, S.sky ? S.wet : K ? K.at(0) : 0, this.place.C.haze, this.cutAir, ([.5, .75, 1][this.lv] ?? 1) * (1 - this.roof)); this.cutAir = false; if (S.live) this.crew.update(S, this.cam.position, this.time); else this.crew.group.visible = false; }
    if (go || this.state === 'intro') { this.fxT = 0; for (const c of S.cars) this.fx.car(c, dt, (c.x - this.cam.position.x) ** 2 + (c.z - this.cam.position.z) ** 2 < 14000, this.air.wet * (1 - .9 * this.under(c.loc.s))); this.fx.update(dt); this.drawWheelScreen(p); }
    let g = null; if (this.ghost && p?.lap.open && this.state !== 'menu') { g = this.ghostAt(p.lap.time); if (g) g.a = clamp((Math.hypot(g.x - p.x, g.z - p.z) - 3.5) / 8, 0, 1) * .9; } this.field.setGhost(g); this.gpos = g; if (!p?.lap.open) this.gh = -1;
    this.line.visible = this.cfg.line > 0 && this.state !== 'menu' && this.state !== 'intro' && !p.finished; if (this.line.visible) { this.lineU.uS.value = p.loc.s; this.lineU.uV.value = p.speed; }
    if (go || this.state === 'rew') this.hud(p, dt); this.tags(); if (this.state === 'done' && R && (this.resT = (this.resT || 0) + dt) > .5) { this.resT = 0; $('sbody').innerHTML = this.table(); if (S.rule === 'team') $('sh').textContent = this.verdict(); } this.render(dt); if (this.sound.ctx && (this.hearT = (this.hearT || 0) + dt) > .03) { this.hearT = 0; this.hear(p); }
  }
  // cars driven on other phones: put each where its last report says it is by now
  others(dt) {
    const R = this.net.race; if ((this.watchT = (this.watchT || 0) + dt) > .3) { this.watchT = 0; this.net.watch(); } for (const c of this.sim.cars) { const q = c.remote; if (!q || c.gone) continue; if (R.live) q.place(c, dt); if (c.cut) continue; const away = q.gone && this.net.clock() - q.gone > 2500, silent = R.live && q.q && q.age > 4 && this.net.now() > 6; if (away && !q.told) { q.told = true; if (this.state === 'run' && c.peer) this.ui.toast(`${c.meta.name} 離開了`); } if (away || silent) c.out = true; else if (c.out) { c.out = false; q.told = false; } if (c.out) { c.vx = c.vy = 0; c.ghostT = 9; } }
  }
  // names over the cars of the people you are racing
  tags() {
    const box = $('tags'), team = this.sim.rule === 'team', mine = this.sim.player?.meta.side, prey = this.sim.hunt?.car, on = (this.online || team || prey) && ['run', 'lights'].includes(this.state), cam = this.cam, v = this.tv || (this.tv = new THREE.Vector3()); let k = 0; if (on) for (const c of this.sim.cars) { if (c.out || c === this.sim.player || !(c.peer || c === prey || team && c.meta.side === mine)) continue; v.set(c.x, c.hz + 1.35, c.z); const d = v.distanceTo(cam.position); if (d > 130) continue; v.project(cam); if (v.z > 1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1) continue; const M = this.glassOn && this.mbox, tx = (v.x + 1) / 2 * this.vp.w, ty = (1 - v.y) / 2 * this.vp.h; if (M && ty < M.y + M.h + 26 && Math.abs(tx - M.x - M.w / 2) < M.w / 2 + 30) continue; let e = box.children[k]; if (!e) { e = document.createElement('span'); box.append(e); } if (e.textContent !== c.meta.name) e.textContent = c.meta.name; e.style.borderColor = TEAMS[c.meta.livery].dot; e.style.opacity = Math.min(1, (135 - d) / 60).toFixed(2); e.style.transform = `translate(${tx.toFixed(1)}px,${ty.toFixed(1)}px) translate(-50%,-100%)`; e.hidden = false; k++; } for (; k < box.children.length; k++) box.children[k].hidden = true;
  }
  controls(dt, p) {
    const I = this.input, c = this.cfg; if (this.aside) I.clear(); I.update(dt, p.speed); this.ui.cls('app', 'keys', I.used !== 'touch'); if (p.driver) { this.ui.cls('brake', 'aid', false); return; } let s = I.steer, t = I.throttle, b = I.brake; const v = p.speed;
    // the aids, each only if it is switched on; without them the car gets the player's steering and pedals as they are
    if (c.sa) s = this.aid.steer(s, c.sa, dt, this.sim.cars); if (c.ba) [t, b] = this.aid.feet(t, b); this.ui.cls('brake', 'aid', !!c.ba && this.aid.braking && !I.brake);
    p.input.steer = s; p.input.throttle = t; p.input.brake = b;
    // yellow mark: where the front wheels really point
    if (c.steer !== 'tap') $('wheel').style.transform = `translateX(${(-p.steer / Math.max(.02, p.steerLimit(v)) * (this.reach || (this.reach = I.travel()))).toFixed(1)}px)`;
  }
  events() {
    const S = this.sim, me = S.player; for (const e of S.events) {
      if (S.live) this.wall.event(e);
      if (e.type === 'wall' || e.type === 'scrape') { const c = e.car; if (e.type === 'wall') { if (c === me) { this.rig.kick = Math.min(2.4, e.v * .22); this.sound.shot(420, .22, Math.min(.9, e.v * .09)); navigator.vibrate?.(30); this.knock = Math.min(1, .25 + e.v * .1); } this.fx.spark(e.x, c.hz + .35, e.z, c.vx * Math.sin(c.yaw) * .5, c.vx * Math.cos(c.yaw) * .5, Math.min(14, 3 + e.v)); } else if (Math.random() < .25) this.fx.spark(e.x, c.hz + .3, e.z, c.vx * Math.sin(c.yaw) * .7, c.vx * Math.cos(c.yaw) * .7, 1); }
      else if (e.type === 'bump') { if (e.a === me || e.b === me) { this.rig.kick = Math.min(1.6, e.v * .2); this.sound.shot(600, .16, Math.min(.6, e.v * .08)); this.knock = Math.min(1, .15 + e.v * .1); } this.fx.spark(e.x, e.a.hz + .35, e.z, e.a.vx * Math.sin(e.a.yaw) * .6, e.a.vx * Math.cos(e.a.yaw) * .6, 4); }
      else if (e.type === 'rescue') { if (e.car === me) { this.rig.cut(); this.aid.off = null; } }
      else if (e.type === 'limits' && e.car === me && !this.racing && !this.arcade) this.ui.toast(S.rule === 'drill' ? '四輪超出白線，這次不計' : '四輪超出白線，這圈不計成績');
      else if (e.type === 'sector' && e.car === me) { if (!this.arcade) this.sector(e.k, e.t); } else if (e.type === 'lap' && e.car === me) this.lapDone(e); else if (e.type === 'finish' && e.car === me) this.finish();
      else if (e.type === 'cut') this.cutOff(e); else if (e.type === 'won' && e.car === me) this.finish(); else if (e.type === 'pass') { this.gain = this.time; this.gainBy = e.by; this.ui.cls('delta', 'up', e.by > 0); this.ui.cls('delta', 'dn', e.by < 0); this.ui.set('delta', e.by > 0 ? '+6 秒' : '−6 秒'); if (e.by > 0) this.sound.shot(1100, .10, .10, 'square'); } else if (e.type === 'time') this.timeUp(e.n);
      else if (e.type === 'gate') { this.gain = this.time; this.ui.cls('delta', 'up', true); this.ui.set('delta', `+${e.by.toFixed(1)} 秒`); this.sound.shot(1180, .10, .12, 'square'); setTimeout(() => this.state === 'run' && this.sound.shot(1570, .14, .10, 'square'), 90); }
      else if (e.type === 'caught') { this.ui.toast('超過了，別被超回來', 2000); this.sound.shot(1100, .10, .10, 'square'); } else if (e.type === 'lost') { this.ui.toast('被超回去了，再追', 2000); this.sound.shot(420, .22, .12, 'square'); }
      else if (e.type === 'beat') { this.ui.board(String(e.n), '擊敗', e.car.meta.name, 'up', 3000); this.sound.shot(1570, .16, .12, 'square'); setTimeout(() => this.state === 'run' && this.ui.toast(`下一台：${S.hunt.car.meta.name}`, 2000), 1500); } else if (e.type === 'drill') this.drillDone(e);
    } S.events.length = 0;
  }
  // a car has been taken out of the race
  cutOff(e) {
    const S = this.sim, me = S.player; this.warned = 99; if (e.car === me) { this.sound.shot(300, .5, .16, 'square'); return this.finish(); } if (this.state !== 'run') return; this.ui.board('剩 ' + e.left, '淘汰', e.car.meta.name, 'dn', 3600); this.sound.shot(520, .16, .10, 'square');
  }
  countdown(t) { const k = Math.ceil(t); if (k < this.warned) { this.warned = k; if (k <= 5 && k > 0) this.sound.shot(k === 1 ? 1100 : 820, .07, .10, 'square'); } else if (k > this.warned + 3) this.warned = k; }
  timeUp(n) {
    const old = this.passBest?.n ?? 0, nb = n > old, p = this.sim.player, [unit, said] = this.arcade; if (nb) store.set(this.tally(), { n }); const got = this.pay(n); this.sound.shot(300, .5, .16, 'square'); this.ui.board(String(n), '時間到', nb && old ? '最佳' : '', 'up'); p.finished = true; this.handOver(); setTimeout(() => { if (this.state !== 'run') return; this.state = 'done'; for (const k of ['hud', 'tools']) this.ui.show(k, false); this.ui.cls('board', 'on', false); const where = this.place.C.name + (this.sim.rule === 'pass' ? '' : `（${this.sim.rule === 'rush' ? '難度' : '對手'}：${LEVELS[this.cfg.level][0]}）`); this.sheet(said(n), `<p>${nb ? `這是你在${where}的最佳成績。` : old ? `你在${where}的最佳成績是 ${old} ${unit}。` : '還沒有成績，再試一次。'}</p>${got}`, [['再試一次', () => this.begin(), 1], ['回主選單', () => this.toMenu()]]); }, 3200);
  }
  // the computer brings the player's car home
  handOver() { const p = this.sim.player; this.aside = false; p.driver = new Driver(p, this.track, this.sim.profile, { pace: .6 }); p.assist = { tc: 1, abs: 1, esc: 1, counter: 1, auto: true }; this.gentle(false); p.calm = 0; this.input.enabled = false; this.ui.show('pads', false); this.rig.mode = 'far'; $('app').classList.remove('ck'); }
  sector(k, t) { const b = this.best?.s?.[k], L = this.secCol || (this.secCol = []); if (k === 0) L.length = 0; const m = this.sb || (this.sb = []); L[k] = b == null || t < b ? 'p' : m[k] == null || t < m[k] ? 'g' : 'y'; if (m[k] == null || t < m[k]) m[k] = t; this.ui.sectors(L); }
  lapDone(e) {
    if (this.arcade) return; if (e.s[2] != null) this.sector(2, e.s[2]); this.lapsDone.push({ n: this.lapsDone.length + 1, time: e.time, valid: e.valid }); const race = this.racing; if (this.cfg.mode === 'trial' && e.valid) { this.garage.earn(Math.round(this.place.C.km * 12), Math.round(this.marks.xp * .6)); this.marks.xp = 0; }
    if (!race) { const old = this.best?.t; const nb = e.valid && (old == null || e.time < old); this.ui.board(fmt(e.time, 2), e.valid ? (old == null ? '首圈' : nb ? '最佳' : '') || '計時' : '不計', old == null ? '' : sgn(e.time - old), nb ? 'up' : 'dn', 6000); if (nb || e.valid && !(e.time >= this.ownT)) this.saveBest(e, nb); this.rec = []; this.gh = -1; }
    else if (!e.car.finished && this.sim.rule !== 'elim') { const S = this.sim, p = e.car, left = this.sim.laps - p.lap.n + 1, a = S.order[p.pos - 2], b = S.order[p.pos]; this.ui.board('P' + p.pos, 'L' + left, a ? sgn(S.gap(p, a), 1) : b ? sgn(-S.gap(b, p), 1) : '', a ? 'dn' : 'up'); }
  }
  finish() { const S = this.sim, p = S.player, out = p.cut; if (this.online && !out) this.net.finished(p.finishTime, p.lap.best); this.ui.board('P' + p.pos, out ? '淘汰' : '完賽', out ? '' : S.rule === 'elim' ? '勝利' : fmt(p.finishTime, 1), 'up'); this.handOver(); if (out) p.driver.pace = .5; setTimeout(() => { if (this.state === 'run') this.results(); }, out ? 2600 : 4200); }
  table() {
    const S = this.sim, me = S.player, t0 = S.order[0], team = S.rule === 'team', elim = S.rule === 'elim', cup = this.cfg.mode === 'cup', head = team ? (([a, b]) => `<div class="score"><b style="color:${TEAMS[this.tint(0)].dot}">${a}</b><span>${this.sideName(0)}</span><i>：</i><span>${this.sideName(1)}</span><b style="color:${TEAMS[this.tint(1)].dot}">${b}</b></div>`)(S.score()) : '';
    return `${head}<table><tr><th class="n"></th><th>車手</th><th class="n">時間</th><th class="n">${team || cup ? '積分' : elim ? '' : '最快圈'}</th></tr>${S.order.map((c, i) => { const gap = elim ? (c.cut ? fmt(c.cutTime, 1) : c.finished ? '勝利' : '還在跑') : c.finished ? (i === 0 ? fmt(c.finishTime, 1) : '+' + (c.finishTime - t0.finishTime).toFixed(1)) : c.out ? '退賽' : this.online ? '還在跑' : '+' + S.gap(c, t0).toFixed(1); return `<tr class="${c === me ? 'me' : ''}"><td class="n">${i + 1}</td><td><i style="background:${TEAMS[c.meta.livery].dot}"></i>${esc(c.meta.name)}${S.live && !this.online ? ` <small class="used">${c.fine ? `<em>沒換胎 +${c.fine} 秒</em>` : c.stops ? `進站 ${c.stops} 次` : ''}</small>` : ''}</td><td class="n">${gap}</td><td class="n">${team ? POINTS[i] : cup ? '+' + PRIZE[i] : elim ? '' : fmt(c.lap.best ?? c.lap.last, 1)}</td></tr>`; }).join('')}</table>${this.gain_ || ''}`;
  }
  // which side is which: online by colour, alone simply yours and theirs
  tint(k) { return this.sim.cars.find(c => (c.meta.side ? 1 : 0) === k)?.meta.livery ?? 0; }
  sideName(k) { return this.online ? SIDES[k][0] : k ? '對手' : '我方'; }
  results() {
    const S = this.sim, me = S.player; this.state = 'done'; this.saves.nudge(2500); this.wall.show(false); this.pay(); this.ui.show('hud', false); this.ui.show('tools', false); this.ui.cls('board', 'on', false); if (this.online) this.net.done();
    if (this.cfg.mode === 'cup') { if (!this.counted) { this.counted = true; const P = Array(8).fill(8); S.order.forEach((c, i) => { P[c.meta.k || 0] = i + 1; }); this.cup.score(P, { n: this.cfg.season, laps: S.laps, lv: this.cfg.level }); } return this.sheet(this.verdict(), this.table(), [['看積分榜', () => this.openCup(true), 1], ['車庫', () => this.openGarage(() => this.results())]], true); }
    this.sheet(this.verdict(), this.table(), this.online ? [['回房間', () => this.toMenu(), 1]] : [['再跑一場', () => this.begin(), 1], ['車庫', () => this.openGarage(() => this.results())], ['回主選單', () => this.toMenu()]], true);
  }
  photo() { this.shots.open(); }
  // points and experience for what has just been finished. n: how many, where something is counted
  pay(n) {
    if (this.online || this.sim.player.meta.auto && !this.auto) return ''; if (this.paid) return this.gain_; const S = this.sim, me = S.player, c = this.cfg, C = this.place.C, M = this.marks, laps = Math.max(.3, Math.min(S.laps, me.progress / this.track.length)); let q;
    if (n != null) q = { cr: Math.round((60 + n * (S.rule === 'pass' ? 34 : S.rule === 'chase' ? 110 : 42)) * [.75, 1, 1.35, 1.75][c.level] / 10) * 10, xp: 0 }, q.xp = Math.round(q.cr * .5 + M.xp); else q = reward({ place: me.pos, cars: S.cars.length, km: Number(C.km) * laps, level: c.level, grid: ['race', 'cup', 'team'].includes(c.mode) ? me.idx + 1 : 3, back: this.past.used, marks: M.xp, rain: S.sky && S.sky.type > 1 });
    const up = this.garage.earn(q.cr, q.xp); this.paid = q; return this.gain_ = `<div class="gain${up ? ' up' : ''}"><span><b>+${q.cr.toLocaleString('en')}</b>點數</span><span><b>+${q.xp.toLocaleString('en')}</b>經驗</span>${M.all.length ? `<span><b>${M.mean.toFixed(1)}</b>過彎平均（滿分 10）</span>` : ''}<span>等級 <b>${this.garage.level}</b>${up ? '升級了' : ''}</span></div>${this.saves.tip()}`;
  }
  // the rules of the race: weather, tyres, pit stop, place on the grid
  openRules() {
    const c = this.cfg, N = this.net, net = c.mode === 'net'; if (net && N.status === 'in' && !N.isHost) return; const src = net ? N.opt : c, done = () => { this.close(); this.drawMenu(); };
    const D = [['sky', '天氣', SKIES.map((t, i) => [i, t]), '下雨時地面很滑，要換半雨胎或全雨胎。變天：跑到一半可能開始下雨，也可能雨停。'], ['wear', '輪胎耗損', [[0, '關'], [1, '標準'], [2, '快']], '標準：軟胎大約撐四成圈數，中性胎六成，硬胎可以跑完全程。越軟越快，也磨得越快。'], ['must', '進站換胎', [[1, '至少一次'], [0, '自由']], '至少一次：整場都沒進站，成績會加 30 秒。只跑 1 圈時不算。']];
    if (!net) { D.push(['tyre', '起跑用胎', [[-1, '自動'], ...TYRES.map((t, i) => [i, t.one])], '自動：看圈數和天氣幫你選。軟、中、硬是乾地用的，半是半雨胎，雨是全雨胎。']); if (['race', 'cup', 'team'].includes(c.mode)) D.push(['pos', '起跑位置', [[0, '1'], [1, '2'], [2, '3'], [3, '4'], [4, '5'], [5, '6'], [6, '7'], [7, '8']], '越後面起跑，跑完拿到的點數和經驗越多。']); } else D.push(['tyre', '你的起跑胎', [[-1, '自動'], ...TYRES.map((t, i) => [i, t.one])]]);
    this.sheet('比賽規則', this.rows(D, k => (net && k !== 'tyre' ? src[k] ?? 0 : c[k])), [['完成', done, 1]]); this.sheetBack = done; const val = k => (net && k !== 'tyre' ? src[k] ?? 0 : c[k]);
    $('sbody').onclick = e => { const b = e.target.closest('button[data-k]'); if (!b) return; const d = D.find(x => x[0] === b.dataset.k), v = d[2][+b.dataset.i][0]; if (net && d[0] !== 'tyre') { N.opt[d[0]] = v; N.put({ o: { ...N.opt } }); store.set('netopt', N.opt); } else { c[d[0]] = v; this.save(); } for (const x of $('sbody').querySelectorAll('button[data-k]')) { const q = D.find(y => y[0] === x.dataset.k); x.classList.toggle('on', q[2][+x.dataset.i][0] === val(q[0])); } if (d[0] === 'sky') this.cutAir = false; };
  }
  menuSky() { const c = this.cfg, k = c.mode === 'net' ? this.terms().sky : ['race', 'duel', 'team', 'cup'].includes(c.mode) ? c.sky : 0; if (this.mSky?.k !== k) this.mSky = { k, sky: k === 4 ? { type: 1, cloud: () => .62, rain: () => 0, at: () => 0 } : new Sky(k, 5, 60) }; return this.mSky.sky; }
  // what has been earned, parts to buy, the set-up
  openGarage(back) {
    const Z = this.garage, done = back || (() => { this.close(); this.drawMenu(); }), draw = () => {
      const html = `<div class="wallet"><span>點數<b>${Z.cr.toLocaleString('en')}</b></span><span>等級<b>${Z.level}</b></span><div class="xp"><i style="width:${Math.round(Z.way * 100)}%"></i></div><span>性能<b>${Z.index}</b></span></div><div class="parts">${this.state === 'menu' ? `<div class="part"><b>塗裝<span class="chips">${['a', 'b', 'c'].map(k => `<i style="background:${TEAMS[5][k]}"></i>`).join('')}</span></b><small>顏色、圖案、漆面、車號</small><button data-paint="1">上色</button></div>` : ''}${PARTS.map(p => { const n = Z.parts[p.k], bar = Z.bar(p.k); return `<div class="part"><b>${p.name}<span class="pips">${[1, 2, 3].map(i => `<u class="${i <= n ? 'on' : ''}"></u>`).join('')}</span></b><small>${p.text}</small><button data-p="${p.k}"${bar ? ' disabled' : ''}>${bar || Z.price(p.k).toLocaleString('en') + ' 點'}</button></div>`; }).join('')}</div><h3>調校</h3>${TUNE.map(t => `<div class="set"><span>${t.name}</span><div class="seg">${[-2, -1, 0, 1, 2].map((v, i) => `<button data-t="${t.k}" data-v="${v}" class="${Z.tune[t.k] === v ? 'on' : ''}">${i === 0 ? t.ends[0] : i === 4 ? t.ends[1] : v ? '・' : '中'}</button>`).join('')}</div><small>${t.text}</small></div>`).join('')}<p class="credit">比賽、過彎分數都會給點數和經驗。改裝和調校只用在跟電腦比的時候，計時賽、彎道特訓和連線都用同一種車。</p>`;
      const top = $('sheet').querySelector('.in').scrollTop, was = this.pick?.dataset; this.sheet('車庫', html, [['完成', done, 1]]); this.sheetBack = done; $('sheet').querySelector('.in').scrollTop = top; if (this.padOn && was) this.choose(this.choices().find(e => (was.p && e.dataset.p === was.p) || (was.t && e.dataset.t === was.t)) ?? this.first());
      $('sbody').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.paint) return this.openPaint(back); if (b.dataset.p) { if (Z.buy(b.dataset.p)) { this.sound.shot(1570, .16, .12, 'square'); draw(); } } else if (b.dataset.t) { Z.tune[b.dataset.t] = +b.dataset.v; Z.save(); for (const x of $('sbody').querySelectorAll('button[data-t]')) x.classList.toggle('on', Z.tune[x.dataset.t] === +x.dataset.v); } };
    }; draw();
  }
  rename(v) { const N = this.net; N.name = cleanName(v); store.set('name', N.name); N.put({ n: N.name }); if ($('myname').value !== N.name && document.activeElement !== $('myname')) $('myname').value = N.name; }
  // what is stored was changed from outside: by the same player on another device, or because somebody else is playing now (all)
  refresh(all) {
    const c = this.cfg, N = this.net, q = store.get('cfg', {}), team = OPT.team.includes(q.team) ? q.team : 0; Object.assign(this.garage, new Garage(store)); Object.assign(this.cup, new Cup(store)); N.name = cleanName(store.get('name', '')); N.put({ n: N.name });
    if (all && this.state !== 'load') { const { track, mode, drill, home } = c; Object.assign(c, q, { track, mode, drill, home }); for (const k in OPT) if (k in c && !OPT[k].includes(c[k]) && !['track', 'mode'].includes(k)) c[k] = OPT[k][0]; this.applyQuality(); this.applyRate(); this.sound.setOn(!!c.sound); }
    if (c.team !== team || all) { c.team = team; N.team = team % 5; N.put({ t: N.team }); } if (this.state === 'load') return; this.dress(); if (all) this.save(); if (this.state !== 'menu') return; if (c.mode === 'cup' && c.track !== this.cup.next(c.season)) this.toCup(); this.crewKey = ''; this.stage(); this.layout(); this.drawMenu();
  }
  // the car's own colours, chosen in front of it
  dress() { TEAMS[5] = coat(this.garage.paint); this.kit.setLivery(5, TEAMS[5]); this.crew.paint(5, crewOf(TEAMS[5], 5)); }
  repaint() { this.dress(); const p = this.sim.player; if (p) this.field.assign([{ livery: 5, num: TEAMS[5].num }], 0); }
  openPaint(back) { this.stage(); this.booth.open(() => { $('app').classList.remove('snap', 'booth'); this.ui.show('photo', false); this.shots.booth = false; this.rig.cut(); this.state = 'menu'; this.net.team = 0; this.ui.show('menu', true); this.stage(); this.drawMenu(); this.openGarage(back); }); this.ui.show('menu', false); }
  // ---- turning back time
  get canBack() { const S = this.sim, p = S.player; return !this.online && S.phase === 'race' && this.racing && !!p && !p.finished && !p.cut && !p.meta.auto; }
  turnBack() {
    const P = this.past; if (this.state === 'run') { if (!this.canBack || P.n < 14) return; this.state = 'rew'; this.wall.show(false); this.input.clear(); this.rwd = { at: 0, to: 0, box: this.sim.player.box }; $('app').classList.add('rew'); this.ui.show('rewind', true); this.sound.setOn(false); } if (this.state !== 'rew') return;
    this.rwd.to = Math.min(P.n - 1, this.rwd.to + STEP); $('rwmore').disabled = this.rwd.to >= P.n - 1; navigator.vibrate?.(12);
  }
  rewinding(dt) { const R = this.rwd, P = this.past, was = R.at; R.at = Math.min(R.to, R.at + dt * 12 * 5); if (R.at !== was || !R.shown) { R.shown = true; P.show(this.sim, R.at); this.sim.rank(); this.rig.cut(); } this.ui.set('rwt', `倒回 ${(R.at / 12).toFixed(1)} 秒`); $('rwbar').style.transform = `scaleX(${(1 - R.at / Math.max(1, P.n - 1)).toFixed(3)})`; }
  goOn() {
    if (this.state !== 'rew') return; const n = this.past.resume(this.sim, this.rwd.at), me = this.sim.player; if (me.box == null && this.rwd.box != null && !me.pit && !me.finished) me.box = this.rwd.box; /* a call to the pits still stands */ this.lapsDone.length = Math.min(this.lapsDone.length, n ?? 99); this.state = 'run'; $('app').classList.remove('rew'); this.ui.show('rewind', false); this.fx.reset(); this.input.clear(); this.marks.drop(); this.aid.off = null; this.rig.cut(); this.sound.setOn(!!this.cfg.sound); this.last = performance.now(); this.warned = 99; this.wall.timing = false; this.ui.cls('board', 'on', false);
  }
  // the championship so far
  openCup(after) {
    const Z = this.cup, n = this.cfg.season, over = Z.over, back = () => this.toMenu(), done = () => this.close(), P = Z.place(), next = CIRCUITS[Z.next(n)].name;
    const html = (over && P === 1 ? '<svg class="trophy" viewBox="0 0 64 64" aria-hidden="true"><path d="M18 8h28v6h9c0 12-5 18-13 19a14 14 0 0 1-7 6v8h8v7H21v-7h8v-8a14 14 0 0 1-7-6C14 32 9 26 9 14h9zM18 19h-4c.6 4.5 2 7.3 5 8.7A30 30 0 0 1 18 19zm28 0a30 30 0 0 1-1 8.7c3-1.4 4.4-4.2 5-8.7z"/></svg>' : '') + `<ol class="cal">${Z.calendar(n).map(r => `<li class="${r.done ? 'done' : r.now ? 'now' : ''}">${r.name}</li>`).join('')}</ol>` + (Z.on ? `<table><tr><th class="n"></th><th>車手</th><th class="n">冠軍</th><th class="n">上一站</th><th class="n">積分</th></tr>${Z.table().map((e, i) => `<tr class="${e.k ? '' : 'me'}"><td class="n">${i + 1}</td><td>${e.k ? RIVALS[e.k - 1] : '你'}</td><td class="n">${e.w || ''}</td><td class="n">${e.l}</td><td class="n">${e.p}</td></tr>`).join('')}</table>` : `<p>每站八台車，前八名依序拿 ${PRIZE.join('、')} 分。第一站是${next}。</p>`);
    const quit = () => { this.sheet('放棄這個賽季？', '<p>積分會歸零，從第一站重新開始。</p>', [['不放棄', () => this.openCup(), 1], ['放棄', () => { Z.end(); back(); }]]); this.sheetBack = () => this.openCup(); };
    this.sheet(over ? (P === 1 ? '你是賽季冠軍' : `賽季結束，你拿到第 ${P} 名`) : Z.on ? `第 ${Z.round()} 站跑完，共 ${Z.size(n)} 站` : '錦標賽', html, over ? [['開始新賽季', () => { Z.end(); back(); }, 1], ['回主選單', back]] : after ? [[`下一站：${next}`, back, 1]] : [['完成', done, 1], ...(Z.on ? [['放棄這個賽季', quit]] : [])], true); this.sheetBack = after || this.state !== 'menu' ? back : done;
  }
  verdict() {
    const S = this.sim, me = S.player; if (S.rule === 'team') { const q = S.score(), k = me.meta.side ? 1 : 0; return this.online && !S.cars.every(c => c.finished || c.out) ? `你拿到第 ${me.pos} 名` : q[k] > q[1 - k] ? '你們贏了' : q[k] < q[1 - k] ? '你們輸了' : '平手'; }
    return me.pos === 1 ? (S.rule === 'elim' ? '你留到最後' : '你贏了') : S.cars.length === 2 ? '你輸了' : `你拿到第 ${me.pos} 名`;
  }
  hud(p, dt) {
    const S = this.sim, ui = this.ui, race = this.racing; ui.set('gear', p.reverse ? 'R' : String(p.gear)); if ((this.dt_ = (this.dt_ || 0) + dt) > .048) { this.dt_ = 0; ui.set('kmh', String(Math.round(p.speed * 3.6))); ui.rev(p.rpm / p.P.redline); } this.ht = (this.ht || 0) + dt; if (this.ht < .09) return; const el = this.ht; this.ht = 0;
    const R = S.rule, a = S.order[p.pos - 2], b = S.order[p.pos], live = R === 'elim' ? S.order.filter(c => !c.cut).length : S.cars.length;
    if (race) {
      ui.set('pos', String(p.pos)); ui.set('posn', '/' + (p.cut ? S.cars.length : live)); ui.set('lapl', p.finished ? '完賽' : p.cut ? '淘汰' : R === 'elim' ? '淘汰倒數' : `第 ${clamp(p.lap.n || 1, 1, S.laps)}/${S.laps} 圈`); let t = '';
      if (S.phase !== 'grid') { if (R === 'team') { const q = S.score(), k = p.meta.side ? 1 : 0; t = `${this.online ? SIDES[k][0] : '我方'} ${q[k]}：${q[1 - k]}`; } else if (R === 'elim') { const last = S.order[live - 1]; t = p.cut || live < 2 ? '' : last === p ? '' : `${last.meta.name} ${sgn(-S.gap(last, p), 1)}`; const tail = last === p && !p.cut && !S.over; ui.set('delta', tail ? '你在最後' : ''); ui.cls('delta', 'dn', tail); if (tail) this.countdown(S.cut); } else t = a ? `${a.meta.name} ${sgn(S.gap(p, a), 1)}` : b ? `${b.meta.name} ${sgn(-S.gap(b, p), 1)}` : ''; }
      ui.set('rival', t);
    } else if (this.arcade) {
      const H = S.hunt; ui.set('pos', String(H ? H.n : R === 'rush' ? S.gates : S.passed)); ui.set('posn', this.arcade[0]);
      if (H) { ui.set('lapl', H.hold ? '別被超回來' : `追上 ${H.car.meta.name}`); ui.set('rival', H.hold ? `後面 ${S.gap(H.car, p).toFixed(1)} 秒` : `前面 ${S.gap(p, H.car).toFixed(1)} 秒`); } else { ui.set('lapl', '剩餘時間'); ui.set('rival', R === 'rush' ? `光門 ${Math.max(0, Math.round((S.gate.at - p.progress) / 10) * 10)} 公尺` : this.passBest ? `最佳 ${this.passBest.n} 台` : ''); } if (this.gain && this.time - this.gain > 1.1) { this.gain = 0; ui.set('delta', ''); ui.cls('delta', 'up', false); ui.cls('delta', 'dn', false); } }
    else if (R === 'drill') { ui.set('lapl', this.corner[0]); ui.set('rival', this.drillAim()); const L = this.ghost?.line, f = (p.progress - S.from) / 10, k = Math.floor(f); if (L && !S.over && k > 2 && L[k + 1] != null) { const d = p.lap.time - (L[k] + (L[k + 1] - L[k]) * (f - k)); ui.set('delta', sgn(d)); ui.cls('delta', 'up', d < 0); ui.cls('delta', 'dn', d >= 0); } }
    else { ui.set('lapl', p.lap.open ? `第 ${p.lap.n} 圈` : '出場圈'); ui.set('rival', this.best && this.cfg.ghost !== 'pole' ? '最佳 ' + fmt(this.best.t, 2) : '桿位 ' + fmt(this.place.pole, 2)); }
    ui.set('time', R === 'elim' && p.cut ? fmt(p.cutTime, 1) : R === 'elim' && !S.over ? fmt(Math.max(0, S.cut), 1) : S.hunt?.hold ? fmt(Math.max(0, S.hunt.keep), 1) : this.arcade ? fmt(S.left, 1) : p.lap.open ? fmt(p.lap.time, 1) : '0:00.0'); ui.cls('time', 'good', !!S.hunt?.hold); ui.cls('time', 'hot', !!this.arcade && !S.hunt?.hold && S.left < 10 && !S.over || R === 'elim' && S.cut < 10 && !S.over && !p.cut); const tr = this.ghost?.trace; if (tr && p.lap.open && p.lap.time > 4) { const f = p.loc.s / S.dStep, k = Math.floor(f), u = f - k; if (tr[k] >= 0 && tr[k + 1] >= 0) { const d = p.lap.time - (tr[k] + (tr[k + 1] - tr[k]) * u); if (Math.abs(d) < 60) { ui.set('delta', sgn(d)); ui.cls('delta', 'up', d < 0); ui.cls('delta', 'dn', d >= 0); } } }
    if (this.state !== 'menu') ui.drawMap(S.cars.filter(c => !c.out), p, TEAMS.map(t => t.dot), this.gpos, this.gate.at < 0 ? null : this.track.point(this.gate.at, 0, this.gm || (this.gm = {}))); const C = this.track.corners; let k = -1; for (let i = 0; i < C.length; i++) { const d = this.track.delta(C[i].s, p.loc.s); if (d > 0 && d < 26 + p.speed * 1.5) { k = i; break; } } if (k >= 0 && C[k].name !== this.cornerN) { this.cornerN = C[k].name; ui.corner(C[k].name); }
    this.wall.hud(); ui.show('brew', this.canBack && this.state === 'run' && this.past.seconds > 2);
    const lost = !p.hold && !p.pit && !p.lead && !p.finished && (p.speed < 3.5 || p.wrongT > .8 || p.wheelsOff === 4 && p.speed < 9); this.backT = lost ? (this.backT || 0) + el : 0; ui.show('breset', this.backT > 1.6); if (this.cfg.ez > 1 && this.backT > 2.6 && this.input.enabled && (p.wheelsOff === 4 || p.wrongT > .8 || p.throttle > .5)) this.putBack(); if (p.wrongT > 1.2 && !this.wt) { this.wt = 1; ui.toast('方向反了'); } if (!p.wrongT) this.wt = 0;
  }
  hear(p) { if (!p || ['menu', 'pause', 'photo', 'rew'].includes(this.state)) { this.sound.quiet(); return; } let best = null, bd = 1e9; for (const c of this.sim.cars) if (c !== p && !c.out) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < bd) { bd = d; best = c; } } let near = null; if (best && bd < 130) { const dx = best.x - p.x, dz = best.z - p.z, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), rel = ((best.vx * Math.sin(best.yaw) - p.vx * sy) * dx + (best.vx * Math.cos(best.yaw) - p.vx * cy) * dz) / Math.max(bd, 1); near = { rpm: best.rpm, load: best.throttle, gain: .55 / (1 + (bd / 9) ** 1.35), pitch: clamp(340 / (340 + rel), .85, 1.18), pan: clamp(-(dx * cy - dz * sy) / Math.max(bd, 4), -.8, .8) }; } const stand = this.crowd[Math.floor(p.loc.s) % this.track.N]; this.sound.update(p, near, this.rig.mode, stand, this.air.rain * (1 - this.roof), this.air.wet * (1 - .85 * this.roof), this.roof); }
  // how far a place is inside the tunnel, 0 to 1
  under(s) { const T = this.place.C.tunnel; return T ? clamp((s - T[0]) / 9, 0, 1) * clamp((T[1] - s) / 9, 0, 1) : 0; }

  menuCam(dt, aspect) { this.menuT += dt; const p = this.sim.player, port = aspect < 1, a = p.yaw + 2.55 + Math.sin(this.menuT * .11) * .85, d = port ? 8.6 : 6.6, h = 1.05 + .35 * Math.sin(this.menuT * .07 + 1), pos = this.tp || (this.tp = new THREE.Vector3()), lk = this.tl || (this.tl = new THREE.Vector3()); pos.set(p.x + Math.sin(a) * d, p.hz + h, p.z + Math.cos(a) * d); const rx = Math.cos(a), rz = -Math.sin(a), sh = port ? 0 : 1.75; lk.set(p.x + rx * sh * -1, p.hz + (port ? -.92 : .72), p.z + rz * sh * -1); this.rig.place(pos, lk, port ? 46 : 34, aspect); }
  // the stop in the pits is watched from the front, over the lane
  boxCam(p, aspect) { const P = this.sim.pits, o = P.at(p.pit.at, this.bo || (this.bo = {})), port = aspect < 1, u = Math.min(1, p.pit.t / 3.2), f = (port ? 9.6 : 7.4) - u * .9, n = -P.side * (port ? 2.6 : 3.3), c = this.cam; c.position.set(p.x + o.tx * f + o.tz * n, p.hz + (port ? 3.5 : 2.7), p.z + o.tz * f - o.tx * n); c.up.set(0, 1, 0); c.lookAt(p.x + o.tx * .3, p.hz + (port ? .1 : .45), p.z + o.tz * .3); const v = port ? 58 : 40; if (c.fov !== v || c.aspect !== aspect) { c.fov = v; c.aspect = aspect; c.updateProjectionMatrix(); } c.updateMatrixWorld(); this.prevVP = null; }
  introCam(aspect) { const S = this.sim, T = this.track, p = S.player, t = this.introT, pos = this.tp, lk = this.tl, o = {}; if (!this.racing) { this.field.pose(p, this.body || (this.body = new THREE.Matrix4())); this.rig.drive(p, this.body, .016, aspect); return; } if (t < 2.4) { const u = t / 2.4, s = T.startLine + 34 - u * 64; T.point(s, -5.6, o); pos.set(o.x, o.y + 1.1 + u * 1.2, o.z); T.point(s - 26, 1.5, o); lk.set(o.x, o.y + .7, o.z); this.rig.place(pos, lk, aspect < 1 ? 62 : 40, aspect); } else { const u = (t - 2.4) / 2.2, a = p.yaw + 2.7 - u * .9, d = 6.8 - u * 1.2; pos.set(p.x + Math.sin(a) * d, p.hz + .75 + u * .5, p.z + Math.cos(a) * d); lk.set(p.x, p.hz + .5, p.z); this.rig.place(pos, lk, aspect < 1 ? 58 : 34, aspect); } }

  // The view straight back from the car, without the car itself: for the mirror at the top of the screen and, from the driver's seat, for
  // the glass of the car's own mirrors. It is drawn for every picture like everything else, but small, and small things far away are left out.
  mirrors(S, f, seat) {
    const r = this.r, F = this.field, B = F.pose(S.player, this.rb || (this.rb = new THREE.Matrix4())); if (!this.rc) { this.rc = new THREE.PerspectiveCamera(12.14, 5, .6, 1500); this.rc.matrixAutoUpdate = false; this.rrt = slim(r, new THREE.WebGLRenderTarget(600, 120, { ...STORE, samples: 4, resolveDepthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter })); this.rm = new THREE.Matrix4().makeRotationX(-.028).setPosition(0, 1.02, -1.2); }
    const m = clamp(Math.round((this.mbox?.w || 260) * this.pace.size * .22), 60, 144); if (Math.abs(m - this.rrt.height) > 6) { this.rrt.setSize(m * 5, m); slim(r, this.rrt); } // as many pixels as the glass has room for
    const c = this.rc; c.matrix.multiplyMatrices(B, this.rm); c.position.setFromMatrixPosition(c.matrix); c.updateMatrixWorld(true); const eye = U.uCam.value, on = U.uShadowOn.value;
    F.update(S.cars, 0, this.scenery, c, f, true); eye.copy(c.position); U.uShadowOn.value = 0; this.kit.rear.value = null; this.kit.rearOn.value = 0; Pieces.near = .5; r.setRenderTarget(this.rrt); r.clear(true, true, false); r.render(this.scene, c); Pieces.near = 1; eye.copy(this.cam.position); U.uShadowOn.value = on; this.kit.rear.value = this.rrt.texture; this.kit.rearOn.value = seat ? 1 : 0;
  }
  // is the mirror at the top of the screen in view right now?
  get glassOn() { return !!this.cfg.mir && ['run', 'lights'].includes(this.state) && this.ui.el.sheet.hidden; }

  // road and barriers around the camera, for the motion blur
  lay(u, cam, p) {
    const T = this.track, W = this.world, i = p.loc.i, g = T.grade[i], b = T.bank[i], tx = T.tx[i], tz = T.tz[i], l = Math.hypot(1, g, b), c = cam.position, n = (c.x - T.x[i]) * tz - (c.z - T.z[i]) * tx, a = (c.x - T.x[i]) * tx + (c.z - T.z[i]) * tz, h = c.y - (T.y[i] + a * g + n * b); u.uCamP.value.copy(c);
    u.uG.value.set((-g * tx - b * tz) / l, 1 / l, (-g * tz + b * tx) / l, Math.max(.3, h / l)); let L = 0, R = 0; for (let q = 0; q < 60; q += 20) { const k = (i + q) % T.N; L += T.wl[k] + W.barrier(0, k); R += T.wr[k] + W.barrier(1, k); } u.uW.value.set(tz, -tx, clamp(L / 3 - n + 1.5, 5, 60), clamp(R / 3 + n + 1.5, 5, 60));
  }
  // draw the scene and show it, or, with apart set, leave it for the next refresh
  render(dt) { if (this.apart) this.drawn = this.draw(dt); else { this.gauge.begin(); this.drawn = this.draw(dt); this.show(); this.drawn = null; this.gauge.end(); } }
  draw(dt) {
    const r = this.r, cam = this.cam, S = this.sim, p = S.player; U.uCam.value.copy(cam.position); this.kit.ground.value = p ? p.hz : 0; if (p && U.uNight.value) { const T = this.track, i = p.loc.i, L = U.uLamp.value; U.uRoadP.value.set(T.x[i], T.z[i], T.tx[i], T.tz[i]); L.x = i + L.y / 2; } const f = this.sv || (this.sv = new THREE.Vector3()); f.set(p.x + Math.sin(p.yaw) * 4, p.hz, p.z + Math.cos(p.yaw) * 4); r.info.reset(); const seat = this.lv > 0 && (this.rig.mode === 'cockpit' || this.rig.mode === 'roof') && ['run', 'lights', 'done', 'pause'].includes(this.state), top = this.glassOn, mir = seat || top; this.kit.rearOn.value = seat ? 1 : 0; const half = mir && this.pace.step < 9.5; this.turn = half && !this.turn; // above a hundred pictures a second, mirror and sun shadow take turns
    if (mir && (!half || this.turn)) this.mirrors(S, f, seat); this.field.update(S.cars, dt, this.scenery, cam, f); this.shadow.renderScene(f, this.field.shadow, this.turn); r.setRenderTarget(this.post.rt); r.clear(true, true, false); r.render(this.scene, cam);
    const u = this.post.uni, vp = this.vpm || (this.vpm = new THREE.Matrix4()); vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.uInv.value.copy(vp).invert(); this.lay(u, cam, p); if (this.prevVP) u.uPrev.value.copy(this.prevVP); else { this.prevVP = new THREE.Matrix4(); u.uPrev.value.copy(vp); } u.uBlur.value = ['run', 'done'].includes(this.state) && this.lv > 0 && dt > 0 ? Math.min(1, .0085 / dt) : 0; if (this.rig.first) u.uBlur.value = 0; this.prevVP.copy(vp); u.uTime.value = this.time % 10; return { top };
  }
  show() {
    this.post.finish(); if (this.drawn.top) { const b = this.mbox || (this.mbox = this.box($('mirror'))); if (b.w) this.post.inset(this.rrt.texture, b, this.rw / this.vp.w, this.rw, this.rh); else this.mbox = null; }
  }
}
const game = window.game = new Game(); game.boot().catch(e => { console.error(e); game.fail('賽道檔案沒有載入完成。請確認網路後重新開啟這一頁。'); });
