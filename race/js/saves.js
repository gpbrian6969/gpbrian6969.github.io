// Who is playing on this device, and what is kept of him in the cloud: on the website under a save code, in the artifact with the viewer's own account.
// The game itself only knows the store; this looks after it, and works without any cloud just as well.
import { store, shelf } from './store.js';
import { cloud, WEB, SAVE } from './place.js';
import { freshSide, stamp, pack, unpack, merge, tidy, print, empty, brief, toText, fromText, isText, neat } from './save.js';
const $ = id => document.getElementById(id), esc = t => String(t).replace(/[&<>"']/g, m => `&#${m.charCodeAt(0)};`), now = () => Math.floor(Date.now() / 1000), name = () => [...crypto.getRandomValues(new Uint8Array(5))].map(v => (v % 36).toString(36)).join('');
const DEVICE = ['pace', 'edge', 'room', 'who', 'told'], mine = k => !DEVICE.includes(k) && !k.startsWith('p.'), QUIET = ['side', 'netopt']; // what belongs to the device and not to a player
const air = (n, end = true) => (/^[!-~]/.test(n) ? ' ' : '') + n + (end && /[!-~]$/.test(n) ? ' ' : ''), dash = c => c.match(/.{1,4}/g).join('-'), ago = t => { const s = now() - t, d = new Date(t * 1000), h = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; return s < 60 ? '剛剛' : s < 3600 ? `${Math.floor(s / 60)} 分鐘前` : new Date().toDateString() === d.toDateString() ? `今天 ${h}` : `${d.getMonth() + 1}/${d.getDate()} ${h}`; };

export class Saves {
  // state: off (only on this device), ask (still finding out), none (this place cannot save), busy, ok, lost (no connection)
  constructor(app) {
    this.app = app; this.state = WEB ? 'off' : 'ask'; const W = store.get('who', null); this.who = W && typeof W.on === 'string' && Array.isArray(W.ids) ? W : { on: name(), ids: [] }; this.who.ids = this.who.ids.filter(i => store.text('p.' + i)); if (!W) this.book(); this.read(); if (stamp(store, this.side, now())) this.hold();
    addEventListener('storage', e => { if (!e.key || /^gp5891\.(garage|cup|cfg|name|side|who)$/.test(e.key)) { clearTimeout(this.other); this.other = setTimeout(() => { this.who = store.get('who', this.who); this.read(); app.refresh(true); }, 250); } }); // the game is open in a second tab
    store.on = k => this.touch(k); addEventListener('online', () => this.nudge(800)); document.addEventListener('visibilitychange', () => { if (!document.hidden && now() - (this.seen || 0) > 60) this.nudge(400, true); });
  }
  read() { const q = store.get('side', null); this.side = { ...freshSide(), ...(q && typeof q === 'object' ? q : {}) }; if (!q) this.hold(); }
  hold() { store.put('side', JSON.stringify(this.side)); } book() { store.put('who', JSON.stringify(this.who)); }
  get id() { return WEB ? this.side.code || '' : this.home ? this.side.cid || '' : ''; } // under which name the cloud knows this player
  get many() { return this.who.ids.length > 0; }
  back() { return this.home_ ??= cloud().then(B => (this.home = B), e => { console.error(e); this.home_ = null; return null; }); }
  record() { return pack(store, this.side, now()); }

  // ---- keeping the cloud up to date: a moment after something was reached, never while driving
  touch(k) { if (!mine(k) || QUIET.includes(k) || k.startsWith('ghost.')) return; const any = stamp(store, this.side, now()); if (k === 'cfg' && !any) return; this.side.want = 1; this.hold(); this.nudge(2500); }
  nudge(ms = 1200, look) { if (!this.id || !(this.side.want || look || this.state === 'lost')) return; clearTimeout(this.T); this.T = setTimeout(() => this.sync(), ms); }
  set(s) { this.state = s; this.show(); }
  async sync() {
    const id = this.id, A = this.app; if (!id || this.busy || !['menu', 'done'].includes(A.state)) { this.again = !!this.busy; return; } this.busy = true; clearTimeout(this.T); this.set('busy'); let next = 0;
    try {
      const B = await this.back(); if (!B) throw new Error('no cloud'); const r = await B.load(id); if (id !== this.id) return; if (!r.up.length) throw new Error('no answer'); if (!['menu', 'done'].includes(A.state)) { this.side.want = 1; return; } /* a race has begun meanwhile: later */ this.seen = now();
      if (r.got[0]?.gone) { delete this.side.code; this.hold(); this.set('off'); return A.ui.toast('這組存檔碼已經停用。進度還在這台裝置裡。', 5000); }
      const here = this.record(); let all = here; for (const g of r.got) if (g.save) all = merge(all, g.save); const p = print(all); if (p !== print(here)) { unpack(store, all, this.side, false); this.hold(); A.refresh(); }
      const has = new Set(r.got.filter(g => g.save && print(g.save) === p).flatMap(g => g.urls)), lack = r.up.filter(u => !has.has(u)), took = lack.length ? await B.save(id, all, lack) : []; if (id !== this.id) return; if (!has.size && !took.length) throw new Error('refused');
      this.copies = has.size + took.length; this.side.at = now(); this.tries = 0; if (print(this.record()) === p) this.side.want = 0; else next = 1500; this.hold(); this.set('ok');
    } catch (e) { if (id !== this.id) return; console.warn('save', e?.code || e?.message || e); if (!WEB && ['invalid_argument', 'not_granted', 'revoked', 'capability_disabled', 'capability_removed'].includes(e?.code)) { this.home = null; this.home_ = Promise.resolve(null); return this.set('none'); } this.set('lost'); next = [20, 60, 180, 600][Math.min(3, this.tries = (this.tries || 0) + 1) - 1] * 1000; }
    finally { this.busy = false; if (this.again) { this.again = false; next = Math.min(next || 1e9, 1500); } if (next) this.T = setTimeout(() => this.sync(), next); }
  }
  // once the menu stands
  async start(asked) {
    if (WEB) { this.nudge(300, true); if (asked) { const B = await this.back(), c = B?.readCode(asked).code; if (!c || !this.people().some(p => p.code === c)) this.fetch(asked); } return; } const B = await this.back(); if (!B) return this.set('none'); this.side.cid ??= this.many ? name() : 'main'; this.hold(); await this.sync();
    try { const known = new Set([this.side.cid, ...this.who.ids.map(i => this.shelved(i).side.cid)]); for (const d of await B.list()) if (d.save && !known.has(d.id)) this.shelve(d.save, { cid: d.id }); this.show(); this.app.drawMenu(); } catch (e) { console.warn('players', e?.code || e); }
  }

  // said once, after the first race, to somebody whose progress is only on this device
  tip() { if (!WEB || this.side.code || store.get('told', 0)) return ''; store.put('told', '1'); return '<p class="note">進度已經存在這台裝置。想在別台裝置接著玩，到主選單的「存檔」開啟雲端存檔。</p>'; }

  // ---- several players on one device. Those who are not playing lie in one piece each on the shelf
  shelved(i) { let M; try { M = shelf(JSON.parse(store.text('p.' + i)) || {}); } catch { M = shelf(); } return { M, side: { ...freshSide(), ...M.get('side', {}) } }; }
  people() { const one = (i, M, side, on) => ({ i, on, code: side.code || '', name: neat(M.get('name', '')), level: brief(pack(M, side, 0)).level }); return [one(this.who.on, store, this.side, true), ...this.who.ids.map(i => { const { M, side } = this.shelved(i); return one(i, M, side, false); })]; }
  // puts a record on the shelf as a player of its own. '' if there is no room left
  shelve(s, extra) { const i = name(), M = shelf(), side = { ...freshSide(), ...extra }; M.put('cfg', store.text('cfg') ?? '{}'); unpack(M, s, side, true); M.put('side', JSON.stringify(side)); if (!store.put('p.' + i, JSON.stringify(M.all))) return ''; this.who.ids.push(i); this.book(); return i; }
  change(i) {
    if (!this.who.ids.includes(i)) return false; const out = {}, L = store.keys().filter(mine); for (const k of L) out[k] = store.text(k); const { M } = this.shelved(i), was = this.who.on; if (!store.put('p.' + was, JSON.stringify(out))) { store.drop('p.' + was); return false; }
    clearTimeout(this.T); for (const k of L) store.drop(k); store.drop('p.' + i); for (const k of M.keys()) if (mine(k)) store.put(k, M.text(k)); this.who = { on: i, ids: this.who.ids.map(q => (q === i ? was : q)) }; this.book(); this.read(); if (!WEB && this.home) { this.side.cid ??= name(); this.hold(); }
    this.copies = 0; this.state = this.id ? 'busy' : WEB ? 'off' : this.home ? 'busy' : this.state; this.app.refresh(true); this.nudge(300, true); return true;
  }
  remove(i) { const { side } = this.shelved(i); store.drop('p.' + i); this.who.ids = this.who.ids.filter(q => q !== i); this.book(); if (!WEB && side.cid) this.home?.drop(side.cid).catch(() => { }); }

  // ---- the sheet
  open() {
    const G = this.app, done = () => { this.shown = false; G.close(); G.drawMenu(); }; if (this.shown !== 'main') this.said = ''; G.sheet('存檔', this.html(), [['完成', done, 1]], true); G.sheetBack = done; $('sheet').classList.add('vault'); this.shown = 'main'; this.show(); toText(this.record()).then(t => { this.whole = t; }, e => console.warn(e)); if (WEB && this.side.code && !this.home) this.back().then(B => B && this.shown === 'main' && !document.activeElement?.matches('input') && this.open());
    const N = $('svname'); N.addEventListener('input', () => G.rename(N.value)); N.addEventListener('keydown', e => { if (e.key === 'Enter') N.blur(); }); $('svin').addEventListener('keydown', e => { if (e.key === 'Enter') { e.target.blur(); this.take(); } });
    $('sbody').onclick = e => { const b = e.target.closest('button'); if (!b) return; G.sound.start(); const a = b.dataset.a; if (a) this[a](b); else if (b.dataset.i) { if (this.change(b.dataset.i)) { done(); G.ui.toast(`換成${air(G.net.name || '另一個玩家', false)}`, 2200); } else this.say('這台裝置的儲存空間滿了。'); } else if (b.dataset.x) this.askRemove(b.dataset.x); };
  }
  html() {
    const c = this.side.code, L = this.people(), inp = 'autocomplete="off" autocorrect="off" spellcheck="false"', kept = store.kept ? '' : '<p class="bad">這個瀏覽器不讓遊戲留下資料，可能是無痕模式。關掉這一頁，進度就會不見。</p>', box = !WEB ? `<p id="svst"></p>` : c ? `<div class="code">${this.home?.picture(this.home.link(c)) ?? ''}<div><span>存檔碼</span><b>${dash(c)}</b><p id="svst"></p></div><div class="acts"><button data-a="copy">複製</button><button data-a="send">傳到別台裝置</button></div></div><p class="note">在別台裝置用相機掃，或輸入這組碼，就能接著玩。拿到這組碼的人都能動你的進度，別傳給別人。</p>`
      : `<p>進度會自動存在這台裝置。換裝置，或清掉瀏覽器的資料，就會不見。${SAVE.fades || ''}</p><button class="act" data-a="begin">開啟雲端存檔</button><p class="note">不用註冊。進度會先加密，再放到幾個公開的伺服器。你會拿到一組存檔碼，在別台裝置輸入就能接著玩。</p>`;
    return `<div class="nick"><label for="svname">名字</label><input id="svname" maxlength="12" ${inp} autocapitalize="off" enterkeyhint="done" placeholder="還沒取名" value="${esc(this.app.net.name)}"></div>${kept}${box}<h3>${WEB ? '載入進度' : '載入備份'}</h3><div class="give"><input id="svin" ${inp} autocapitalize="characters" enterkeyhint="go" placeholder="${WEB ? '存檔碼' : '貼上備份文字'}" aria-label="${WEB ? '存檔碼' : '備份文字'}"><button data-a="take">載入</button></div><p id="svno" role="status">${esc(this.said || '')}</p>
<h3>這台裝置的玩家</h3><div class="folk">${L.map(p => { const t = `<b>${esc(p.name) || '沒取名'}</b><span>等級 ${p.level}${p.on ? '，正在玩' : ''}</span>`; return p.on ? `<div class="item row on">${t}</div>` : `<div class="pair"><button class="item row" data-i="${p.i}">${t}</button><button class="bin" data-x="${p.i}">刪除</button></div>`; }).join('')}<button class="item row" data-a="add"><b>新玩家</b><span>從頭開始</span></button></div>
<p class="credit"><button class="lnk" data-a="text">複製文字備份</button>整份進度變成一段文字，自己留著，之後貼到「${WEB ? '載入進度' : '載入備份'}」就能找回來。${WEB && c ? '<br><button class="lnk" data-a="stop">關閉雲端存檔</button>雲端那份會刪掉，存檔碼也會失效。' : ''}</p>`;
  }
  say(t) { this.said = t; const e = $('svno'); if (e) e.textContent = t; }
  // one line about how the cloud is doing
  show() {
    const e = this.shown === 'main' && $('svst'), s = this.state, at = this.side.at, T = { busy: at ? '正在更新雲端' : '正在存到雲端', ok: `已存到雲端，${ago(at || now())}`, lost: at ? `連不上雲端。上次存好是${ago(at)}，連上後會自動補存。` : '連不上雲端，還沒存上去。連上後會自動補存。', none: SAVE.none, ask: '正在確認這裡能不能存' }; if (!e) return;
    e.textContent = (T[s] ?? '') + (!WEB && s === 'ok' ? '。' + SAVE.own : ''); e.className = s; if (!WEB && s === 'none') e.innerHTML = SAVE.none;
  }
  tick(b, t) { const was = b.textContent; b.textContent = t; setTimeout(() => { if (b.isConnected) b.textContent = was; }, 1700); }
  async put(b, t) { try { await navigator.clipboard.writeText(t); this.tick(b, '已複製'); } catch { $('sbody').querySelector('.raw')?.remove(); const f = document.createElement('textarea'); f.value = t; f.readOnly = true; f.className = 'raw'; b.closest('p,.code').after(f); f.focus(); f.select(); this.tick(b, '從下面複製'); } }
  copy(b) { this.put(b, dash(this.side.code)); }
  async send(b) { const url = this.home.link(this.side.code, true); if (navigator.share && matchMedia('(pointer:coarse)').matches) try { return await navigator.share({ title: '5.891 賽車存檔', url }); } catch (e) { if (e.name === 'AbortError') return; } this.put(b, url); }
  text(b) { if (this.whole) this.put(b, this.whole); } // made when the sheet opens: Safari only lets a page copy at once, not after waiting
  async begin(b) {
    b.disabled = true; b.textContent = '正在開啟'; const B = await this.back(); if (!B) { b.disabled = false; b.textContent = '開啟雲端存檔'; return this.say('現在連不上網路，等一下再試。'); }
    this.side.code = B.newCode(); this.side.want = 1; delete this.side.at; this.hold(); this.state = 'busy'; if (this.shown === 'main') this.open(); this.sync();
  }
  stop() {
    const G = this.app, no = () => this.open(); this.shown = false; G.sheet('關閉雲端存檔？', '<p>雲端那份會刪掉，這組存檔碼會失效，其他裝置也不會再同步。這台裝置裡的進度還在。</p>', [['不關', no, 1], ['關閉', async () => { const c = this.side.code; delete this.side.code; delete this.side.at; this.hold(); this.set('off'); this.open(); const n = (await this.home.save(c, null).catch(() => [])).length; if (!n) this.say('連不上雲端，那份存檔可能還在。'); }]]); G.sheetBack = no;
  }
  add() {
    const G = this.app, no = () => this.open(), go = () => { const i = this.shelve(tidy({ v: 1, me: { t: now(), name: neat($('svnew').value) } })); if (i && this.change(i)) { G.close(); G.drawMenu(); G.ui.toast(`${G.net.name || '新玩家'}，從等級 1 開始`, 2600); } else { this.open(); this.say('這台裝置的儲存空間滿了。'); } };
    this.shown = false; G.sheet('新玩家', '<p>現在的進度會留著，之後可以隨時換回來。</p><div class="nick"><label for="svnew">名字</label><input id="svnew" maxlength="12" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="可以之後再取"></div>', [['開始', go, 1], ['取消', no]]); G.sheetBack = no; $('svnew').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
  }
  askRemove(i) { const G = this.app, no = () => this.open(), p = this.people().find(q => q.i === i); this.shown = false; G.sheet(`刪除${p.name ? air(p.name) : '這個玩家'}的進度？`, `<p>等級 ${p.level}。${WEB ? p.code ? '雲端那份還在，之後輸入存檔碼就能找回來。' : '這個玩家沒有開雲端存檔，刪掉就找不回來了。' : '刪掉就找不回來了。'}</p>`, [['不刪', no, 1], ['刪除', () => { this.remove(i); this.open(); }]]); G.sheetBack = no; }

  // ---- a save from elsewhere: a code, a link, a text
  async take() {
    const t = $('svin').value; if (!t.trim()) return this.say(WEB ? '先輸入存檔碼。' : '先貼上備份文字。'); if (isText(t)) { const s = await fromText(t); return s ? this.offer(s, {}) : this.say('這段文字不完整。回到原來的裝置，整段重新複製一次。'); } if (!WEB) return this.say('這不是備份文字。備份文字開頭是 gp5891。');
    const B = await this.back(); if (!B) return this.say('現在連不上網路，等一下再試。'); const c = B.readCode(t); if (c.n != null) return this.say(`存檔碼是 12 個字，現在是 ${c.n} 個。`); if (c.wrong) return this.say('這組碼有地方打錯了，對照一下再輸入。'); this.fetch(c.code, true);
  }
  async fetch(text, inside) {
    const G = this.app, B = await this.back(), c = B?.readCode(text), no = () => (inside ? this.open() : (G.close(), G.drawMenu())), fail = t => { if (inside) { this.open(); $('svin').value = c?.code ? dash(c.code) : ''; this.say(t); } else { G.sheet('載入進度', `<p>${t}</p>`, [['再試一次', () => this.fetch(text), 1], ['取消', no]]); G.sheetBack = no; } };
    if (!B) return fail('現在連不上網路，等一下再試。'); if (!c?.code) return fail('這個連結裡的存檔碼不完整。'); const old = this.people().find(p => p.code === c.code); if (old?.on) { no(); return G.ui.toast('這台裝置已經在用這份進度了。', 3000); } if (old) { if (inside && this.change(old.i)) { no(); return G.ui.toast(`換成${air(G.net.name || '另一個玩家', false)}`, 2600); } return no(); }
    const tk = this.asking = (this.asking || 0) + 1; this.shown = false; G.sheet('載入進度', '<p class="wait">正在找這份進度</p>', [['取消', () => { this.asking++; no(); }]]); G.sheetBack = () => { this.asking++; no(); }; let r = null; try { r = await B.load(c.code); } catch (e) { console.warn(e); } if (tk !== this.asking) return;
    const L = (r?.got || []).filter(g => g.save); if (!r?.up.length) return fail('連不上雲端。確認網路正常後再試一次。'); if (r.got[0]?.gone) return fail('這組存檔碼已經停用了。'); if (!L.length) return fail('找不到這組存檔碼的進度。對照一下有沒有打錯。'); this.offer(L.map(g => g.save).reduce(merge), { code: c.code }, no);
  }
  offer(s, extra, no = () => this.open()) {
    const G = this.app, q = brief(s), here = this.record(), H = brief(here), blank = empty(here) && !this.side.code, end = t => { G.close(); G.drawMenu(); G.ui.toast(t, 2800); }, row = (a, b) => `<tr><td>${a}</td><td class="n">${b}</td></tr>`; this.shown = false;
    const into = join => { const all = join ? merge(this.record(), s) : s; if (extra.code && !(join && this.side.code)) this.side.code = extra.code; this.side.want = 1; unpack(store, all, this.side, !join); this.hold(); G.refresh(true); this.nudge(300, true); end(join ? `已合併，現在是等級 ${brief(all).level}` : q.name ? `已載入${air(q.name)}的進度` : '進度已載入'); }, apart = () => { const i = this.shelve(s, extra); if (i && this.change(i)) end(q.name ? `已載入${air(q.name)}的進度` : '進度已載入'); else { this.open(); this.say('這台裝置的儲存空間滿了。'); } };
    G.sheet(q.name ? `載入${air(q.name)}的進度？` : '載入這份進度？', `<table>${row('等級', q.level)}${row('點數', q.points.toLocaleString('en'))}${q.laps ? row('最佳圈速', `${q.laps} 條賽道`) : ''}${q.at ? row('存檔時間', ago(q.at)) : ''}</table>${blank ? '' : `<p class="note">這台裝置現在是${H.name ? esc(air(H.name, false)) : '另一份進度'}，等級 ${H.level}。可以兩份都留著，隨時切換；合併的話，點數和經驗會加起來，紀錄留比較好的。</p>`}`, blank ? [['載入', () => into(false), 1], ['取消', no]] : [['兩份都留', apart, 1], ['合併', () => into(true)], ['取消', no]]); G.sheetBack = no;
  }
}
