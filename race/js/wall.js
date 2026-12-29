// The pit wall: calling the car in, what the tyres look like, what the weather is about to do, and what the crew has to say.
import { TYRES, worst, wrong, lifeOf } from './tyres.js';
import { FINE } from './pit.js';
import { SKIES } from './weather.js';
import { sgn } from './ui.js';
const $ = id => document.getElementById(id), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ICON = { sun: '<circle cx="12" cy="12" r="4.6"/><path d="M12 2.5v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100" class="ln"/>', cloud: '<path d="M7 18.500a4.200 4.200 0 0 1-.4-8.400 5.600 5.600 0 0 1 10.700-1.200A4.900 4.900 0 0 1 17 18.500z"/>', rain: '<path d="M7 14.500a3.900 3.900 0 0 1-.4-7.800A5.400 5.400 0 0 1 17 5.600a4.500 4.500 0 0 1 0 8.900z"/><path d="M8 17.500l-1.200 3M12.500 17.500l-1.200 3M17 17.500l-1.200 3" class="ln"/>' };
export const ring = k => `<i class="ring" style="--c:${TYRES[k].css}">${TYRES[k].one}</i>`;
export class Wall {
  constructor(G) {
    this.G = G; this.open = false; $('picks').innerHTML = TYRES.map((t, k) => `<button data-k="${k}" aria-label="進站換${t.name}">${ring(k)}<span>${t.name}</span></button>`).join('') + '<button data-k="-1" class="no" aria-label="不進站"><i class="ring">✕</i><span>不進站</span></button>';
    $('bpit').addEventListener('click', e => { e.preventDefault(); this.show(!this.open); }); $('picks').addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.call(+b.dataset.k); });
  }
  get on() { const G = this.G, S = G.sim, p = S.player; return !!(S.live && p && !p.finished && !p.cut && ['run', 'lights'].includes(G.state)); }
  show(v) { this.open = v && this.on; this.G.ui.show('picks', this.open); if (this.open) for (const b of $('picks').children) b.classList.toggle('on', +b.dataset.k === (this.G.sim.player.box ?? -1)); }
  // k: compound, or -1 to stay out
  call(k) { const G = this.G, S = G.sim, p = S.player; this.show(false); if (!this.on || p.pit || p.lead) return; p.box = k < 0 ? null : k; G.sound.shot(k < 0 ? 900 : 1500, .06, .12, 'square'); G.ui.toast(k < 0 ? '不進站，繼續跑' : `開到維修區入口，電腦會接手換${TYRES[k].name}`, 2200); this.hud(true); }
  // one press after the other goes through the compounds: for a controller and a keyboard
  step(d) { const p = this.G.sim.player; if (!this.on || p.pit || p.lead) return; const n = TYRES.length, k = p.box ?? -1, first = this.advice(); this.call(d < 0 ? -1 : k < 0 ? first : (k + 1) % n === first ? -1 : (k + 1) % n); }
  advice() { const S = this.G.sim; return S.pits.best(S.player); }
  begin() { this.show(false); this.said = {}; this.last = -99; this.worn = 0; this.was = null; this.k = null; }
  // things worth a word, each only once in a while
  say(key, text, every = 1e9, ms = 3000) { const t = this.G.time; if (this.said[key] != null && t - this.said[key] < every) return false; if (t - this.last < 3.2) return false; this.said[key] = this.last = t; this.G.ui.toast(text, ms); return true; }
  watch() {
    const G = this.G, S = G.sim, p = S.player; if (!this.on || G.state !== 'run' || S.phase !== 'race' || p.pit || p.lead) return; const wet = S.wet, left = S.laps - p.progress / S.track.length, w = worst(p), n = S.sky?.news(S.skyTime);
    if (n && n[1] < 55 && n[1] > 8) this.say(n[0], `大約 ${Math.round(n[1] / 10) * 10} 秒後${n[0]}`, 90); const R = S.sky ? S.sky.rain(S.skyTime) : 0; if (this.was != null && R > .12 && this.was <= .12) this.say('go', '開始下雨了', 60); if (this.was != null && R < .06 && this.was >= .06) this.say('stop', '雨停了，路面會慢慢乾', 60); this.was = R;
    if (p.box != null || left < .12) return; if (wrong(p.tyre, wet)) { const k = this.advice(); if (k !== p.tyre) this.say('wrong' + k, wet > .3 ? `路面濕了，該換${TYRES[k].name}` : `路面乾了，該換${TYRES[k].name}`, 45); }
    else if (S.wearRate && w > .96) this.say('gone' + p.stops, '輪胎磨完了，快進站', 40); else if (S.wearRate && w > .74 && left > .5) this.say('worn' + p.stops, '輪胎快磨完了，準備進站', 1e9);
    if (S.must && !p.stops) { if (left < 1.02 && left > .1) this.say('last', `這圈不進站，會加 ${FINE} 秒`, 1e9, 4200); else if (left < 2.02) this.say('must', '還沒換過胎，最晚下一圈要進站', 1e9); }
  }
  event(e) {
    const G = this.G, S = G.sim, me = S.player, ui = G.ui; if (e.type === 'fitted' && e.car === me) { G.sound.shot(700, .12, .3); this.said.worn = null; return; } if (e.car !== me) return;
    if (e.type === 'lead') { this.show(false); ui.toast('電腦開進維修區', 1800); G.input.clear(); } else if (e.type === 'pitstop') { this.timing = true; G.rig.kick = .3; for (const t of [.12, .20, .28]) setTimeout(() => G.sound.shot(2100, .10, .16), t * 1000); setTimeout(() => G.sound.shot(2300, .12, .18), e.T * 640); }
    else if (e.type === 'pitgo') { this.timing = false; ui.board(e.t.toFixed(1), '換好了', TYRES[me.tyre].name, 'up', 3600); G.sound.shot(1240, .2, .14, 'square'); } else if (e.type === 'pitout') { ui.toast('交還給你', 1500); G.aid.off = null; G.input.clear(); G.lapsDone.length && (G.pitNote = true); }
    else if (e.type === 'fine') ui.toast(`沒有進站換胎，加 ${FINE} 秒`, 4000);
  }
  hud(now) {
    const G = this.G, S = G.sim, p = S.player, ui = G.ui, on = this.on; ui.show('tyres', on); ui.cls('app', 'live', on); ui.show('bpit', on && !p.pit && !p.lead && G.state === 'run' && S.phase === 'race'); if (!on) { if (this.open) this.show(false); ui.cls('app', 'inpit', false); return; }
    ui.cls('app', 'inpit', !!p.pit); if (this.timing && p.pit) ui.board(p.pit.t.toFixed(1), '換' + TYRES[p.box ?? p.tyre].name, '', '', 1200);
    if (this.k !== p.tyre) { this.k = p.tyre; const b = $('tyc'); b.textContent = TYRES[p.tyre].one; b.style.setProperty('--c', TYRES[p.tyre].css); } const left = 1 - worst(p); ui.set('tyw', S.wearRate ? Math.round(clamp(left, 0, 1) * 100) + '%' : ''); ui.cls('tyw', 'bad', left < .26);
    p.w.forEach((w, i) => { const e = $('ty' + i), l = clamp(1 - w.wear, 0, 1), c = l > .55 ? 'a' : l > .27 ? 'b' : 'c', h = w.temp < .80 ? ' cold' : w.temp > 1.24 ? ' hot' : ''; if (e.className !== c + h) e.className = c + h; const q = `scaleY(${(.12 + .88 * l).toFixed(2)})`; if (e._q !== q) { e._q = q; e.firstChild.style.transform = q; } });
    if (S.sky && S.sky.type) { const r = S.sky.rain(S.skyTime), c = S.sky.cloud(S.skyTime), k = r > .1 ? 'rain' : c > .5 ? 'cloud' : 'sun', t = S.wet < .06 ? '乾' : S.wet < .24 ? '微濕' : S.wet < .7 ? '濕' : '積水'; if (this.skyK !== k) { this.skyK = k; $('skyi').innerHTML = ICON[k]; } ui.set('skyt', t); } ui.show('sky', !!(S.sky && S.sky.type));
    const set = p.box != null, d = S.pits.ahead(p); ui.cls('bpit', 'set', set); const key = set ? 'k' + p.box : 'no'; if (this.key !== key) { this.key = key; $('bpitl').innerHTML = set ? ring(p.box) + '進站' : '進站'; } ui.set('bpitd', set ? (d > 995 ? (d / 1000).toFixed(1) + ' 公里' : Math.round(d / 10) * 10 + ' 公尺') : ''); this.watch();
  }
}
// one line about the rules of a race, for the menu
export const brief = q => SKIES[q.sky] + '，' + (q.must ? '要換胎' : q.wear > 1 ? '耗損快' : q.wear ? '有耗損' : '不耗損');
