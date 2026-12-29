// Tyres: five compounds, how they warm up, how they wear, and what is left of the grip on a dry or a wet road.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// grip: against a new soft tyre. life: share of the race it lasts, but never fewer laps than least. warm: how fast it comes up to temperature
export const TYRES = [
  { k: 'S', name: '軟胎', one: '軟', css: '#ff4438', rgb: [.82, .035, .03], grip: 1.000, life: .40, least: 2.3, warm: 1.5 },
  { k: 'M', name: '中性胎', one: '中', css: '#ffd43a', rgb: [.90, .62, .02], grip: .987, life: .64, least: 3.3, warm: 1.0 },
  { k: 'H', name: '硬胎', one: '硬', css: '#eef1f3', rgb: [.80, .80, .80], grip: .974, life: 1.05, least: 4.8, warm: .70 },
  { k: 'I', name: '半雨胎', one: '半', css: '#39c463', rgb: [.03, .50, .10], grip: .940, life: .80, least: 4.0, warm: 1.1, wet: 1 },
  { k: 'W', name: '全雨胎', one: '雨', css: '#3f8cff', rgb: [.03, .16, .80], grip: .885, life: 1.0, least: 5.0, warm: 1.1, wet: 2 },
];
export const DRY = [0, 1, 2], SOFT = 0;

// share of its dry grip that a compound keeps when the road is wet: 0 dry, .5 properly wet, 1 standing water
export function wetGrip(k, w) {
  if (w <= 0) return 1; const c = TYRES[k];
  if (c.wet === 2) return (.885 - .115 * w) / .885;
  if (c.wet === 1) return (.940 - .190 * w - .09 * smooth(.72, 1, w)) / .940;
  return 1 - .45 * smooth(.04, .78, w);
}
// wear: 0 new, 1 finished. A long gentle loss, then the tyre falls off
export const wearGrip = w => 1 - .036 * Math.min(1, w / .70) - .105 * smooth(.68, 1.02, w) - .14 * clamp(w - 1, 0, 1);
// heat: 1 is right. Cold tyres and overheated ones hold less
export const heatGrip = t => 1 - .055 * clamp((.86 - t) / .36, 0, 1) - .065 * clamp((t - 1.16) / .34, 0, 1);

export const lifeOf = (k, laps, rate = 1) => Math.max(TYRES[k].least, TYRES[k].life * laps) / rate; // in laps, driven properly

// new tyres on a car. temp: they come out of the blankets warm, but not hot
export function fit(c, k, temp = .74) { c.tyre = k; for (const w of c.w) { w.wear = 0; w.temp = temp; w.g = 1; } c.age = 0; grips(c, 0); }

// grip of every wheel now, and of the whole car
export function grips(c, wet) {
  const base = TYRES[c.tyre].grip * wetGrip(c.tyre, wet); let f = 0, r = 0;
  for (let i = 0; i < 4; i++) { const w = c.w[i], g = base * wearGrip(w.wear) * heatGrip(w.temp); w.g = g; if (i < 2) f += g / 2; else r += g / 2; }
  c.tg = Math.min((f + r) / 2, Math.min(f, r) * 1.03);
}

// ds: metres since the last call, dt: seconds. One call covers a dozen steps of the car
export function wear(c, dt, ds, S) {
  const T = TYRES[c.tyre], per = 1 / (S.track.length * lifeOf(c.tyre, S.laps, S.wearRate)), v = c.speed, dryWet = T.wet ? 1 + 2.6 * (1 - smooth(.02, .30, S.wet)) : 1; // rain tyres do not last on a dry road
  for (const w of c.w) {
    const u = Math.min(w.slip, 2.6), load = Math.min(w.Fz / 1962, 4);
    w.wear += ds * per * (.60 + 1.55 * Math.min(u, 1.2) + (u > 1.2 ? (u - 1.2) * 3.2 : 0)) * (1 + .9 * clamp((w.temp - 1.2) / .3, 0, 1)) * dryWet * (1 - .35 * S.wet);
    const eq = .78 + .86 * Math.min(u, 2) * Math.pow(load, .35) * Math.min(1.25, v / 48) - .16 * S.wet * (T.wet ? .4 : 1);
    w.temp += (clamp(eq, .45, 1.55) - w.temp) * Math.min(1, dt * T.warm * (.045 + v * .0011));
  }
  c.age += ds; grips(c, S.wet);
}
// the wheel that is worn the most, as a share of its life
export const worst = c => Math.max(c.w[0].wear, c.w[1].wear, c.w[2].wear, c.w[3].wear);

// the right compound for so many laps at such a road. ahead: how wet it will probably be
export function pick(laps, total, wet, ahead, rate, nerve = 0) {
  const w = wet * .5 + ahead * .5; if (w > .66) return 4; if (w > .27) return 3;
  for (const k of DRY) if (laps <= lifeOf(k, total, rate) * (.80 + nerve)) return k; return 2;
}
export const wrong = (k, w) => (TYRES[k].wet === 2 ? w < .42 : TYRES[k].wet === 1 ? w < .10 || w > .86 : w > .34);
