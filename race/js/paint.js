// The player's own colours: three paints, a pattern, a finish and a number, seen on the car while they are chosen.
const $ = id => document.getElementById(id), clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const HUES = [['白', '#eceae4'], ['銀', '#9aa0a6'], ['深灰', '#33373c'], ['黑', '#0c0d0f'], ['酒紅', '#8a1020'], ['紅', '#d8261c'], ['橘', '#ee6a1f'], ['黃', '#f0b51f'], ['螢光黃', '#dcf03a'], ['綠', '#2a8f3c'], ['墨綠', '#0f4b3d'], ['青', '#17a7ab'], ['天藍', '#46a6ea'], ['藍', '#1f3da8'], ['紫', '#5a2ea6'], ['粉紅', '#e0559b']];
export const STYLES = ['斜切', '長矛', '上下', '雙條', '方塊'], FINISH = [['亮面', .02, 0], ['珠光', .18, 0], ['金屬', .55, 0], ['消光', .05, 1]];
const START = { a: 13, b: 0, c: 7, style: 3, fin: 1, num: 7 }, TOP = { a: 15, b: 15, c: 15, style: 4, fin: 3, num: 99 };
export const clean = q => { const o = {}; for (const k in START) o[k] = Number.isInteger(q?.[k]) ? clamp(q[k], k === 'num' ? 1 : 0, TOP[k]) : START[k]; return o; };
const light = h => { const n = parseInt(h.slice(1), 16); return ((n >> 16) * .3 + ((n >> 8) & 255) * .59 + (n & 255) * .11) / 255; };
// a livery like those of the teams; dot is its colour in lists and on the map
export const coat = q => { const [a, b, c] = [q.a, q.b, q.c].map(i => HUES[i][1]); return { name: '我的塗裝', a, b, c, style: q.style, metal: FINISH[q.fin][1], matte: FINISH[q.fin][2], dot: [a, b, c].find(h => light(h) > .30) ?? '#f4f1e8', num: q.num }; };
const WHAT = [['a', '主色'], ['b', '副色'], ['c', '線條'], ['style', '圖案'], ['fin', '漆面'], ['num', '車號']];
export class Paint {
  constructor(G) {
    this.G = G; this.w = 'a'; $('paint').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return; if (b.id === 'ptdone') return this.leave(); const Q = G.garage.paint; if (b.dataset.w) { this.w = b.dataset.w; return this.draw(); }
      if (b.dataset.d) Q.num = (Q.num - 1 + +b.dataset.d + 99) % 99 + 1; else Q[this.w] = +b.dataset.v; G.garage.save(); G.sound.shot(2400, .04, .08); G.repaint(); this.draw();
    });
  }
  open(back) { const G = this.G; this.back = back; G.shots.open(true); G.cfg.team = 5; G.save(); G.repaint(); G.ui.show('paint', true); this.draw(); G.choose(G.padOn ? $('paint').querySelector('.set') : null); }
  leave() { const G = this.G; G.ui.show('paint', false); G.choose(null); this.back(); }
  draw() {
    const Q = this.G.garage.paint, w = this.w, v = Q[w], was = this.G.pick?.dataset?.row; $('ptw').innerHTML = `<div class="seg">${WHAT.map(([k, t]) => `<button data-w="${k}" class="${k === w ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    $('ptv').innerHTML = w === 'num' ? `<div class="num"><button data-d="-10">−10</button><button data-d="-1">−1</button><b>${v}</b><button data-d="1">+1</button><button data-d="10">+10</button></div>` : 'abc'.includes(w) ? `<div class="seg hue">${HUES.map(([t, h], i) => `<button data-v="${i}" aria-label="${t}" class="${i === v ? 'on' : ''}" style="--h:${h}"></button>`).join('')}</div>` : `<div class="seg">${(w === 'style' ? STYLES : FINISH.map(f => f[0])).map((t, i) => `<button data-v="${i}" class="${i === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;
    if (was && this.G.padOn) this.G.choose($(was));
  }
}
