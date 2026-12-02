const fs = require('fs'); const { JSDOM } = require('jsdom');
const src = fs.readFileSync('/home/claude/xanax-sniper/script/xanax-sniper.user.js', 'utf8');
const wait = ms => new Promise(r => setTimeout(r, ms));
const RESTOCK = Date.now() + 25 * 60000;
async function run(name, opts) {
  const dom = new JSDOM(`<div class="content-wrapper"></div>`, { runScripts: 'outside-only', url: 'https://www.torn.com/page.php?sid=travel', pretendToBeVisual: true });
  const w = dom.window; w.localStorage.setItem('uks_target_country', 'jap'); w.localStorage.setItem('uks_api', 'K');
  if (opts.presetKey) w.localStorage.setItem('uks_rh_key', 'AAAAAAAAAAAAAAAA');
  if (opts.manualTip) w.localStorage.setItem('uks_tip_jap', JSON.stringify({ t: Date.now() + 40 * 60000, set: Date.now() }));
  Object.defineProperty(w.HTMLElement.prototype, 'innerText', { get() { return this.textContent }, set(v) { this.textContent = v }, configurable: true });
  const calls = [];
  w.fetch = async (url, o = {}) => {
    const u = String(url);
    if (u.includes('workers.dev')) { calls.push('RH ' + (o.headers && o.headers['X-Torn-Key'])); return { ok: true, json: async () => ({ ok: true, player: { id: 2261423, name: 'Bugrilhos' }, subs: [{ country: 'Japan', until: Date.now() + 5 * 86400000 }], data: { Japan: { at: Date.now() - 120000, items: [{ name: 'Xanax', stock: 0, restock: RESTOCK }, { name: 'Speed', stock: 50, restock: null }] } } }) }; }
    if (u.includes('/v2/key/info')) { calls.push('KEYINFO'); return { ok: true, json: async () => ({ info: { access: { level: opts.level || 1, type: opts.level === 3 ? 'Limited' : 'Public Only' } } }) }; }
    if (u.includes('ffscouter')) return { ok: true, json: async () => [] };
    if (/api\.torn|weav3r/.test(u)) return { ok: true, json: async () => ({}) };
    const r = await fetch(url, o); const j = await r.json(); return { ok: r.ok, status: r.status, json: async () => j };
  };
  const errs = []; w.console.error = (...a) => errs.push(a.join(' '));
  w.eval(src); const d = w.document;
  await wait(3000);
  if (opts.save) { d.getElementById('uks-rh-toggle').click(); d.getElementById('uks-rh-key').value = 'BBBBBBBBBBBBBBBB'; d.getElementById('uks-rh-save').click(); await wait(1500); }
  const T = id => (d.getElementById(id) || {}).textContent || '';
  console.log(`\n== ${name} ==`);
  console.log('  tip box:', d.getElementById('uks-tip').value, '| info:', T('uks-tip-info').replace(/\s+/g, ' ').slice(0, 140));
  console.log('  depart label:', T('uks-depart-label'), '| result:', T('uks-result').replace(/\s+/g, ' ').slice(0, 60));
  console.log('  drop badge:', T('uks-last-drop').replace(/\s+/g, ' ').slice(0, 90));
  if (opts.save) console.log('  status:', T('uks-rh-status').replace(/\s+/g, ' ').slice(0, 160), '| saved key:', w.localStorage.getItem('uks_rh_key'));
  console.log('  calls:', calls.join(', '), '| errors:', errs.slice(0, 3));
  const tct = new Date(RESTOCK); console.log('  expected restock TCT', String(tct.getUTCHours()).padStart(2, '0') + ':' + String(tct.getUTCMinutes()).padStart(2, '0'));
}
(async () => {
  await run('saved Public key, Japan subscription', { presetKey: true });
  await run('typed tip wins over the feed', { presetKey: true, manualTip: true });
  await run('saving a Limited key is refused', { save: true, level: 3 });
  await run('saving a Public key', { save: true, level: 1 });
  process.exit(0);
})();
