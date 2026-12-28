// The circuits on offer and how their files are fetched. Order matters: online rooms refer to a circuit by its index.
import { loadData } from './data.js';
import { loadImage } from './gfx/light.js';
export const CIRCUITS = [
  { id: 'silverstone', name: '銀石', km: '5.891', bytes: 7403551, out: [5290, 58], text: '英國銀石，全長 5.891 公里，高速彎一個接一個。2025 年桿位 1:24.892。', tint: [1, 1, 1], paint: [.035, .105, .068], haze: 1 / 3400, tone: [1.30, 1.35, 1.42], edge: '#706b69' },
  { id: 'monza', name: '蒙札', km: '5.793', bytes: 5844201, out: [4590, 66], text: '義大利蒙札，全長 5.793 公里，F1 最快的賽道。2025 年桿位 1:18.792。', tint: [.98, .96, .84], paint: [.045, .115, .060], haze: 1 / 2700, tone: [1.52, 1.52, 1.53], edge: '#696763' },
  { id: 'spa', name: '斯帕', km: '7.004', bytes: 6456923, out: [6290, 74], text: '比利時斯帕，全長 7.004 公里，高低差 102 公尺。2025 年桿位 1:40.562。', tint: [.80, .95, .86], paint: [.040, .060, .115], haze: 1 / 3000, tone: [1.05, 1.09, 1.16], edge: '#5f5a54' },
  { id: 'spielberg', name: '紅牛環', km: '4.326', bytes: 4654926, out: [3330, 62], text: '奧地利紅牛環，全長 4.326 公里，在阿爾卑斯山坡上起伏。2025 年桿位 1:03.971。', tint: [.90, 1.12, .78], paint: [.045, .065, .120], haze: 1 / 4300, tone: [1.16, 1.20, 1.26], edge: '#656460' },
];
const json = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); };
export async function fetchCircuit(i, onp) {
  const C = CIRCUITS[i], b = `t/${C.id}/`; let d = 0, f = 0; const tell = () => onp?.(f * .8 + d * .2 / 3), t = p => p.then(v => { d++; tell(); return v; });
  const [data, head, light, bin] = await Promise.all([t(json(b + 'track.json')), t(json(b + 'world.json')), t(loadImage(b + 'light.webp')), loadData(b + 'world.data.json', C.bytes, v => { f = v; tell(); })]); return { i, C, data, head, light, bin };
}
