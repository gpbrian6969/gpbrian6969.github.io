// What can be played: names, one line each, and the lists to choose a circuit, a mode or a corner from.
import { CIRCUITS } from './circuits.js';
import { OUTLINES } from './outlines.js';
import { sec } from './ui.js';
export const MODE = { race: '正賽', cup: '錦標賽', trial: '計時賽', duel: '一對一', chase: '追逐賽', team: '團隊賽', elim: '淘汰賽', pass: '超車挑戰', rush: '限時闖關', drill: '彎道特訓', net: '連線' };
export const RULES = {
  race: '八台車從起跑線出發，跑完圈數比名次。', cup: '一站換一條賽道，照名次拿分數，全部跑完看誰分數最高。中途關掉，下次接著跑。',
  trial: '一個人跑，和幽靈車比。可以選自己最快的那圈，或 2025 年的桿位圈。', duel: '只有一個對手，兩台車並排起跑。',
  chase: '追上前面那台車，超過後再撐 20 秒不被超回來，就換下一台，一台比一台快。', team: '四台對四台，名次換成積分，總分高的那隊贏。',
  elim: '每 30 秒淘汰最後一名，留到最後的人贏。', pass: '在時間內超越前車，每超一台多 6 秒。', rush: '每穿過一道光門就多幾秒，越後面加得越少，時間用完就結束。',
  drill: '挑一個彎反覆練，從彎前開始，跑完馬上重來。夠快就有獎牌。', net: '和朋友在同一個房間比賽，最多八個人。',
};
export const TYPES = ['個人', '團隊', '淘汰']; // online
export const STANDING = ['race', 'duel', 'team', 'elim', 'cup', 'net'], ARCADE = { pass: ['台', n => `超過 ${n} 台`], rush: ['關', n => `穿過 ${n} 道光門`], chase: ['台', n => `擊敗 ${n} 台`] };

// practice: where a run begins and ends, and what it takes to win a medal
export const RUN = { before: 330, after: 170 }, MEDALS = [['金牌', 1.01, 'g'], ['銀牌', 1.055, 's'], ['銅牌', 1.13, 'c']];
export const goalOf = (ref, k) => Math.floor(ref * MEDALS[k][1] * 100) / 100;
export const medalOf = (t, ref) => { const k = MEDALS.findIndex((_, i) => t <= goalOf(ref, i)); return k < 0 ? null : k; };
export const chip = k => (k == null ? '' : `<i class="medal ${MEDALS[k][2]}"></i>`);

const outline = i => `<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${OUTLINES[i][0]}"/><path class="s" d="${OUTLINES[i][1]}"/></svg>`;
// the lists shown in a sheet. best(i): what stands under a circuit
export const circuitList = (now, best) => `<div class="cards">${CIRCUITS.map((C, i) => `<button class="card${i === now ? ' on' : ''}" data-i="${i}">${outline(i)}<b>${C.name}</b><span>${C.km} 公里${C.night ? '，夜賽' : ''}</span><small>${best(i)}</small></button>`).join('')}</div>`;
export const modeList = now => `<div class="list">${Object.keys(MODE).map(k => `<button class="item${k === now ? ' on' : ''}" data-i="${k}"><b>${MODE[k]}</b><span>${RULES[k]}</span></button>`).join('')}</div>`;
export const drillList = (i, now, best) => `<div class="list two">${CIRCUITS[i].drills.map(([n, , , ref], k) => { const t = best(k); return `<button class="item row${k === now ? ' on' : ''}" data-i="${k}"><b>${n}</b><span>${t ? chip(medalOf(t, ref)) + sec(t) + ' 秒' : `金牌 ${goalOf(ref, 0).toFixed(2)} 秒`}</span></button>`; }).join('')}</div>`;
