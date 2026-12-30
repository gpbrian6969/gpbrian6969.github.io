// Everything the game remembers on this device. Where the browser refuses to keep anything, it lasts until the page is closed.
const P = 'gp5891.', mem = new Map(); let box = null; try { localStorage.setItem(P + 'try', '1'); localStorage.removeItem(P + 'try'); box = localStorage; } catch { }
export const store = {
  kept: !!box, on: null, // on(key): told about every change that the game itself makes
  text(k) { try { return box ? box.getItem(P + k) : mem.get(k) ?? null; } catch { return null; } },
  put(k, t) { try { box ? box.setItem(P + k, t) : mem.set(k, t); return true; } catch { return false; } },
  drop(k) { try { box ? box.removeItem(P + k) : mem.delete(k); } catch { } },
  keys() { if (!box) return [...mem.keys()]; const L = []; for (let i = 0; i < box.length; i++) { const k = box.key(i); if (k?.startsWith(P)) L.push(k.slice(P.length)); } return L; },
  get(k, d) { try { return JSON.parse(this.text(k)) ?? d; } catch { return d; } },
  set(k, v) { this.put(k, JSON.stringify(v)); this.on?.(k); },
};
// the same, but only in memory: for a player who is not playing now
export const shelf = (o = {}) => ({ all: o, text: k => o[k] ?? null, put(k, t) { o[k] = t; return true; }, drop(k) { delete o[k]; }, keys: () => Object.keys(o), get: store.get, set(k, v) { o[k] = JSON.stringify(v); } });
