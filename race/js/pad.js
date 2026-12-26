// Game controllers. A browser shows a controller to the page only after one of its buttons has been pressed, and an iPhone does so
// only once the page itself has been touched. From then on its state has to be asked for; nothing is sent.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const KEYS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'view', 'menu', 'ls', 'rs', 'up', 'down', 'left', 'right'], val = b => (typeof b === 'object' && b ? (b.value || (b.pressed ? 1 : 0)) : +b || 0);
const busy = g => [...g.buttons].some(b => val(b) > .5);

export class Pad {
  constructor() { this.id = null; this.name = ''; this.onPress = this.onDir = this.onChange = () => { }; this.rest(); }
  rest() { this.x = 0; this.lt = this.rt = 0; this.turn = 0; this.held = {}; this.dir = ''; this.again = 0; this.raw = null; this.moved = false; }
  get on() { return this.id !== null; }
  list() { try { this.barred = false; return [...(navigator.getGamepads?.() ?? [])].filter(g => g && g.connected && g.buttons.length > 5); } catch { this.barred = true; return []; } }

  poll(now) {
    const L = this.list(); let g = L.find(q => q.index === this.id); for (const q of L) if (q !== g && busy(q) && !(g && busy(g))) g = q; g ??= L.find(q => q.mapping === 'standard') ?? L[0]; // the one used last counts
    if (!g) { if (this.on) { this.id = null; this.name = ''; this.rest(); this.onChange(false); } return; }
    const fresh = g.index !== this.id; if (fresh) { this.rest(); this.id = g.index; this.name = /xbox/i.test(g.id) ? 'Xbox 手把' : g.id.replace(/\(.*?\)|(extended|standard) gamepad/gi, '').trim() || '手把'; } this.raw = g;
    const B = g.buttons, H = this.held, x = g.axes[0] || 0, y = g.axes[1] || 0, news = []; this.lt = val(B[6]); this.rt = val(B[7]); this.x = Math.sign(x) * clamp((Math.abs(x) - .09) / .87, 0, 1); // a little play in the middle, and full lock a little before the end
    for (let i = 0; i < KEYS.length; i++) { const k = KEYS[i], v = val(B[i]), d = i === 6 || i === 7 ? v > (H[k] ? .10 : .20) : v > .5; if (d && !H[k] && !fresh) news.push(k); H[k] = d; } // whatever is held while the controller shows up does not count as a press
    this.turn = (H.left ? 1 : 0) - (H.right ? 1 : 0); this.moved = !!(this.x || this.turn || H.lt || H.rt);
    // directions for the menus come from the cross and the stick, and repeat while held
    const far = this.dir ? .35 : .55, d = H.up ? 'up' : H.down ? 'down' : H.left ? 'left' : H.right ? 'right' : Math.max(Math.abs(x), Math.abs(y)) < far ? '' : Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : y < 0 ? 'up' : 'down';
    let go = ''; if (d !== this.dir) { this.dir = d; this.again = now + 420; if (!fresh) go = d; } else if (d && now > this.again) { this.again = now + 130; go = d; }
    if (fresh) this.onChange(true); for (const k of news) this.onPress(k); if (go) this.onDir(go, !this.turn && !H.up && !H.down);
  }

  // both motors, 0 to 1. The browsers of an iPhone do not offer this
  get buzzes() { return typeof this.raw?.vibrationActuator?.playEffect === 'function'; }
  buzz(strong, weak, ms) { if (this.buzzes) try { this.raw.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) })?.catch?.(() => { }); } catch { } }
}
