// Biblioteki są w repozytorium (vendor/, wersje i sumy w vendor/WERSJE.json), nie z CDN.
import { createClient } from './vendor/supabase/supabase.mjs';
import * as L from './logic.js';
import * as RC from './receipt.js';
import * as D from './dane.js';
import { productPic, taskPic, recipePic, CATS as PIC_CATS } from './obrazki.js';

const CFG = window.APP_CONFIG || {};
const STORES = L.STORES, SK = L.SK, SN = L.SN, MAIN_STORES = ['b', 'l', 'k'];
export const CATEGORIES = [
  ['drob', 'Drób'], ['mielone', 'Mielone'], ['wieprzowina', 'Wieprzowina'], ['wolowina', 'Wołowina'],
  ['zupy', 'Zupy'], ['wege', 'Bez mięsa'], ['makaron', 'Sosy do makaronu'],
];
const CATN = Object.fromEntries(CATEGORIES);
// rodzaj posiłku przepisu (kategoria wyżej = typ obiadu po głównym składniku)
export const MEALS = [['obiad', 'Obiady'], ['sniadanie', 'Śniadania'], ['deser', 'Desery i ciasta'], ['przekaska', 'Przekąski i sałatki']];
const MEALN = { obiad: 'Obiad', sniadanie: 'Śniadanie', deser: 'Deser', przekaska: 'Przekąska' };
const mealOf = r => r.meal || 'obiad';
// porcjowanie tylko dla obiadów; ciasta, śniadania i przekąski zostają w ilościach z oryginału
const scalable = r => mealOf(r) === 'obiad';
const portionsFor = r => scalable(r) ? ui.portions : (r.base || 2);
const yieldText = r => { const b = r.base || 2; return mealOf(r) === 'deser' ? `${b} ${b === 1 ? 'kawałek' : (b % 10 >= 2 && b % 10 <= 4 && (b % 100 < 12 || b % 100 > 14)) ? 'kawałki' : 'kawałków'}` : `${b} ${b === 1 ? 'porcja' : (b % 10 >= 2 && b % 10 <= 4 && (b % 100 < 12 || b % 100 > 14)) ? 'porcje' : 'porcji'}`; };
const recipeLabel = r => mealOf(r) === 'obiad' ? (CATN[r.category] || r.category) : MEALN[mealOf(r)];
const PCATS = ['warzywa', 'owoce', 'pieczywo', 'mięso', 'wędliny', 'ryby', 'nabiał', 'mrożonki', 'suche', 'puszki i sosy', 'przyprawy', 'spiżarnia', 'słodycze', 'napoje', 'alkohol', 'chemia', 'higiena', 'dziecko', 'zwierzęta', 'dom'];

const S = L.S; // wspólny stan (produkty, ceny, przepisy…)
// przepis widoczny w tym domu: według wyboru domu, a bez wyboru według ustawienia domyślnego
const visible = r => !S.hh[r.id]?.removed; // wszystkie przepisy z bazy, poza usuniętymi przez dom
const activeRecipes = () => Object.values(S.recipes).filter(visible);
const ui = {
  tab: 'dzis', planWeek: 0, tfilter: lsGet('tfilter', 'moje'), tlist: null, listView: lsGet('listView', 'sklep'), planOpen: lsGet('planOpen', false), cat: lsGet('cat', 'all'), meal: lsGet('meal', 'all'), filter: 'all', onlyFreezer: lsGet('onlyFreezer', false), q: '', pq: '', pmode: 'offers',
  portions: lsGet('portions', 8), trip: lsGet('trip', 8), plan: null, sheet: null,
  member: String(lsGet('member', '')).slice(0, 40), justAdded: new Set(), month: new Date().toISOString().slice(0, 7),
};
let db = null, house = null, chan = null, houseTag = '';
const HH_TABLES = ['hh_recent', 'hh_colors', 'hh_bad_offers', 'hh_own_recipes', 'feedback', 'hh_stock', 'hh_meals', 'hh_board', 'hh_task_lists', 'hh_tasks', 'hh_task_log', 'hh_aliases', 'hh_members', 'recipe_requests', 'hh_recipes', 'reactions', 'list_items', 'freezer', 'hh_prices', 'receipts', 'receipt_items', 'hh_settings'];
// tabele wspólne i zbiory, od których zależą (wersje w dataset_versions; „dzien”: oferty filtrujemy po dacie)
const SHARED = { products: ['katalog'], recipes: ['katalog'], prices: ['katalog', 'oferty'], offers: ['oferty', 'dzien'], scrape_runs: ['oferty'] };
// klucze wierszy w tabelach domu (bez household_id); hh_settings ma jeden wiersz na dom
const PK = { hh_recent: ['key'], hh_colors: ['person'], hh_bad_offers: ['product_id', 'store'], hh_own_recipes: ['id'], feedback: ['id'], hh_stock: ['id'], hh_meals: ['id'], hh_board: ['id'], hh_aliases: ['household_id', 'raw'], list_items: ['id'], freezer: ['id'], receipts: ['id'], receipt_items: ['id'], recipe_requests: ['id'], reactions: ['recipe_id', 'member'], hh_prices: ['product_id', 'store'], hh_recipes: ['recipe_id'], hh_settings: [] };
const RAW = {}, VER = {};  // wiersze z serwera (albo z kopii w telefonie) i wersja danych, z którą się zgadzają
let pendingOps = [];       // zapisy czekające na wysłanie (kolejka w IndexedDB); widok = RAW + te zapisy
let netDown = false;

function lsGet(k, d) { try { const v = localStorage.getItem('onz_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem('onz_' + k, JSON.stringify(v)); } catch { } }
const $ = s => document.querySelector(s);
const { esc, zl, zs, num, dPL, today, daysSince, fmtAmt, buyText, fmtPack } = L;
const CHECK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-9.2-9.4C1.7 7.8 3.9 4.5 7.3 4.5c2 0 3.6 1.1 4.7 2.7 1.1-1.6 2.7-2.7 4.7-2.7 3.4 0 5.6 3.3 4.5 6.6-1.7 4.8-9.2 9.4-9.2 9.4z" fill="currentColor"/></svg>';
const HEART_O = HEART.replace('fill="currentColor"', 'fill="none" stroke="currentColor" stroke-width="1.8"');

/* ---------- people ---------- */
const COLORS = ['#2F5BEA', '#6D3FE0', '#B8327E', '#0B7285', '#B25E09', '#3D3880'];
// domownik ma swój kolor (wybrany albo przydzielony), inne imiona – kolor z liter
const personColor = n => { const k = L.personColors(S.hh_members || [], S.hh_colors || [])[L.personKey(n)]; return k ? L.PCOLORS[k][1] : null; };
const colorOf = n => personColor(n) || COLORS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
const faces = names => names.length ? '<span class="faces">' + names.slice(0, 5).map(n => `<span class="face" style="background:${colorOf(n)}" title="${esc(n)}">${esc(n[0]?.toUpperCase() || '?')}</span>`).join('') + '</span>' : '';

/* ---------- zapisy ---------- */
// Komunikat o błędzie zapisu: limity z bazy mają już polskie komunikaty (kod P0001).
function errorText(e) {
  if (e?.code === 'P0001' && e.message) return e.message;
  if (e?.code === '23514' || e?.code === '22001') return 'Nie zapisano: za długi tekst albo niepoprawna wartość.';
  if (e?.code === '42501') return 'Nie zapisano: brak dostępu do domu (może zmieniono klucz domu).';
  return navigator.onLine ? 'Nie udało się zapisać. Spróbuj ponownie.' : 'Brak internetu. Spróbuj, gdy wróci połączenie.';
}
// Zapis od razu do bazy (funkcje RPC, prośby o przepisy): wymaga internetu.
async function w(fn, ok) {
  try { const r = await fn(); const errs = [r].flat().map(x => x?.error).filter(Boolean); if (errs.length) throw errs[0]; if (ok) toast(ok); return true; }
  catch (e) { (e?.code === 'P0001' ? console.warn : console.error)(e); toast(errorText(e)); return false; }
}
let tt; function toast(m, undo) { // undo: zapisy cofające ostatni krok → przycisk „Cofnij”
  const t = $('#toast'); t.textContent = m; ui.undo = undo || null; t.classList.toggle('act', !!undo);
  if (undo) t.insertAdjacentHTML('beforeend', '<button type="button" data-act="undo">Cofnij</button>');
  t.hidden = false; clearTimeout(tt); tt = setTimeout(() => t.hidden = true, undo ? 5000 : 2800);
}

// Zmiana w danych domu: od razu widać ją na ekranie, trafia do kolejki w telefonie i jest wysyłana, gdy jest internet.
// Ponowne wysłanie niczego nie dubluje: nowe wiersze mają identyfikatory nadane w telefonie.
async function write(ops, okMsg) {
  ops = [ops].flat().map(op => ({ ...op, key: house.key, at: Date.now() }));
  pendingOps.push(...ops);
  new Set(ops.map(o => o.t)).forEach(recompute); renderAll(); netBanner();
  for (const op of ops) op.seq = await D.outboxAdd(op);
  if (okMsg) toast(navigator.onLine ? okMsg : okMsg + ' · wyślę, gdy wróci internet');
  sync();
}
const newId = () => crypto.randomUUID();
// Nałożenie zapisu na wiersze tabeli (w telefonie, zanim odpowie serwer).
function applyOp(rows, op) {
  const pk = PK[op.t] || ['id'], same = (a, b) => pk.every(k => a[k] === b[k]);
  const hit = r => Object.entries(op.match || {}).every(([k, v]) => Array.isArray(v) ? v.includes(r[k]) : r[k] === v);
  if (op.kind === 'insert' || op.kind === 'upsert') {
    const out = rows.slice();
    for (const row of op.rows) {
      const i = pk.length ? out.findIndex(r => same(r, row)) : out.length ? 0 : -1;
      if (i < 0) out.push({ ...row }); else if (op.kind === 'upsert') out[i] = { ...out[i], ...row };
    }
    return out;
  }
  if (op.kind === 'update') return rows.map(r => hit(r) ? { ...r, ...op.values } : r);
  if (op.kind === 'delete') return rows.filter(r => !hit(r));
  return rows;
}
function recompute(t) {
  const mine = pendingOps.filter(o => o.t === t && o.key === house?.key);
  if (!(t in RAW) && !mine.length) return;
  L.setTable(t, mine.reduce(applyOp, RAW[t] || []));
}
const clients = new Map();
const clientFor = key => clients.get(key) ?? clients.set(key, client(key)).get(key);
function execOp(op) {
  let q = clientFor(op.key).from(op.t);
  if (op.kind === 'insert') q = q.upsert(op.rows, { onConflict: (PK[op.t] || ['id']).join(','), ignoreDuplicates: true });
  else if (op.kind === 'upsert') q = q.upsert(op.rows);
  else if (op.kind === 'update') q = q.update(op.values);
  else q = q.delete();
  for (const [k, v] of Object.entries(op.match || {})) q = Array.isArray(v) ? q.in(k, v) : q.eq(k, v);
  return q;
}
// Wysyła kolejkę po kolei. Brak sieci albo błąd serwera: zostaje na później. Odrzucenie przez bazę: cofamy na ekranie.
async function flush() {
  const sent = new Set();
  for (const op of [...pendingOps]) {
    if (op.seq == null) break; // jeszcze nie zapisana w telefonie
    const r = await execOp(op).then(x => x, e => ({ error: e, status: 0 })); // zapytanie supabase ma tylko then()
    if (r.error && (!r.status || r.status >= 500 || r.status === 408 || r.status === 429)) { netDown = true; break; }
    pendingOps = pendingOps.filter(x => x !== op); D.outboxDel(op.seq);
    if (op.key !== house?.key) continue;
    if (r.error) { console.error(op.t, r.error); toast(errorText(r.error)); recompute(op.t); continue; }
    RAW[op.t] = applyOp(RAW[op.t] || [], op); recompute(op.t); sent.add(op.t);
    D.cachePut({ t: op.t, data: RAW[op.t], ver: VER[op.t], house: houseTag });
  }
  if (sent.size) ping([...sent]);
  netBanner();
}

/* ---------- wczytywanie danych ---------- */
const TABLES = {
  products: q => q.select('*').order('id'),
  prices: q => q.select('*').order('product_id').order('store'),
  recipes: q => q.select('*').order('name').order('id'),
  hh_recipes: q => q.select('*').order('recipe_id'),
  hh_recent: q => q.select('key,product_id,name,qty,last_at').order('last_at', { ascending: false }).order('key'),
  hh_colors: q => q.select('person,color').order('person'),
  hh_bad_offers: q => q.select('*').gte('until', L.today()).order('product_id').order('store'),
  hh_own_recipes: q => q.select('*').order('created_at').order('id'),
  hh_prices: q => q.select('*').order('product_id').order('store'),
  reactions: q => q.select('*').order('recipe_id').order('member'),
  list_items: q => q.select('*').order('created_at').order('id'),
  freezer: q => q.select('*').order('id'),
  offers: q => q.select('*').gte('valid_to', L.daysAgo(0)).order('store').order('id'),
  scrape_runs: q => q.select('*').order('ran_at', { ascending: false }).limit(30),
  receipts: q => q.select('*').order('bought_on', { ascending: false }).order('id'),
  receipt_items: q => q.select('*').order('id'),
  hh_settings: q => q.select('*'),
  recipe_requests: q => q.select('*').order('created_at', { ascending: false }).limit(50),
  hh_members: q => q.select('id,name,device,created_at,last_seen').order('created_at'),
  hh_aliases: q => q.select('raw,name,category,updated_at').order('raw'),
  hh_task_lists: q => q.select('*').order('position'),
  hh_stock: q => q.select('*').order('created_at').order('id'),
  hh_meals: q => q.select('*').gte('day', L.addDays(L.today(), -35)).order('day').order('id'),
  hh_board: q => q.select('*').order('position').order('id'),
  feedback: q => q.select('id,author,kind,body,status,reply,created_at,updated_at').order('created_at', { ascending: false }).limit(100),
  hh_tasks: q => q.select('*').order('created_at').limit(3000),
  hh_task_log: q => q.select('*').order('created_at', { ascending: false }).limit(500),
};
const ONE_PAGE = new Set(['scrape_runs', 'recipe_requests', 'hh_settings']);
// Supabase oddaje najwyżej 1000 wierszy na zapytanie, więc większe tabele pobieramy stronami.
async function fetchAll(t, build = TABLES[t], all = false) {
  if (ONE_PAGE.has(t) && !all) { const { data, error } = await build(db.from(t)); if (error) throw error; return data || []; }
  const out = [], PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(db.from(t)).range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...data); if (data.length < PAGE) return out;
  }
}
async function load(t, ver) {
  try {
    const rows = await fetchAll(t);
    RAW[t] = rows; VER[t] = ver; recompute(t);
    D.cachePut({ t, data: rows, ver, house: SHARED[t] ? '' : houseTag });
  } catch (e) { console.error(t, e); }
}
// Synchronizacja: wysyła kolejkę zapisów, pyta o wersje danych (jedno małe zapytanie) i pobiera tylko to, co się zmieniło.
let syncP = null, syncAgain = false;
function sync() {
  if (!db) return Promise.resolve();
  if (syncP) { syncAgain = true; return syncP; }
  return syncP = (async () => { do { syncAgain = false; await syncOnce(); } while (syncAgain); })().finally(() => { syncP = null; });
}
async function syncOnce() {
  await flush();
  const { data, error, status } = await db.rpc('app_state').then(r => r, e => ({ error: e, status: 0 }));
  if (error) { if (!status || status >= 500) netDown = true; netBanner(); return; }
  netDown = false; netBanner();
  $('#lost').hidden = !!data?.dom;
  if (!data?.dom) { $('#lost').innerHTML = lostHtml(); return; }
  if (data.dom.name && data.dom.name !== house.name) { house.name = data.dom.name; lsSet('house', house); remember(house); }
  if (data.dom.id && !house.id) { house.id = data.dom.id; lsSet('house', house); remember(house); await chanTag(); chan?.unsubscribe(); subscribe(); }
  const want = {};
  for (const [t, deps] of Object.entries(SHARED)) want[t] = deps.map(d => d === 'dzien' ? today() : d + '=' + (data.zbiory?.[d] ?? '?')).join('|');
  for (const t of HH_TABLES) want[t] = data.tabele?.[t] ?? 'brak';
  const iv = data.tabele?.receipt_inbox ?? 'brak'; if (iv !== inboxVer) { const first = inboxVer === null; inboxVer = iv; if (iv !== 'brak' || !first) setTimeout(checkInbox, 300); }
  const stale = Object.keys(want).filter(t => VER[t] !== want[t]);
  if (stale.length) { await Promise.all(stale.map(t => load(t, want[t]))); renderAll(); }
}
let soonT; const syncSoon = () => { clearTimeout(soonT); soonT = setTimeout(sync, 400); };
function netBanner() {
  const n = pendingOps.filter(o => o.key === house?.key).length, off = !navigator.onLine || netDown, el = $('#offline');
  el.hidden = !off;
  el.textContent = 'Brak połączenia. Pokazuję ostatnio wczytane dane.' + (n ? ` Zmiany (${n}) zapiszę, gdy wróci internet.` : '');
}
const lostHtml = () => `<b>Ten telefon nie ma już dostępu do domu „${esc(house.name)}”.</b> Domownik usunął ten telefon z domu albo dom został usunięty. Otwórz nowy link zaproszenia od domownika.<div class="row" style="margin-top:8px"><button class="btn sm" data-act="ask-leave-lost">Opuść ten dom</button></div>`;
// Zmiany domowników: po zapisie wysyłamy sygnał na kanał domu, a pozostałe telefony sprawdzają wersje danych.
async function chanTag() { if (house.id && !house.chan) { house.chan = await tagOf('dom:' + house.id); lsSet('house', house); } }
function subscribe() {
  // kanał wspólny dla domu (każdy telefon ma inny klucz, więc nazwa pochodzi od identyfikatora domu)
  chan = db.channel('dom-' + (house.chan || houseTag), { config: { broadcast: { self: false } } });
  chan.on('broadcast', { event: 'zmiana' }, syncSoon).subscribe();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
window.addEventListener('online', () => { netDown = false; netBanner(); sync(); });
window.addEventListener('offline', netBanner);
setInterval(() => { if (!document.hidden) sync(); }, 120000);
// Pierwsze uruchomienie po aktualizacji: dane z poprzedniej wersji aplikacji (localStorage) jako punkt startowy.
function oldCache() {
  const out = [];
  try {
    for (const k of Object.keys(localStorage).filter(k => k.startsWith('onz_cache_'))) {
      const t = k.slice(10); if (TABLES[t]) out.push({ t, data: JSON.parse(localStorage.getItem(k)) });
      localStorage.removeItem(k);
    }
  } catch { }
  return out;
}

/* ---------- RECIPES ---------- */
function reactFor(rid) { const rs = S.reactions.filter(x => x.recipe_id === rid); return { like: rs.filter(x => x.liked).map(x => x.member), want: rs.filter(x => x.wanted).map(x => x.member) }; }
function toggleReact(rid, field) {
  if (!ui.member) { toast('Najpierw wpisz swoje imię w ustawieniach (przycisk w prawym górnym rogu).'); return; }
  const cur = S.reactions.find(x => x.recipe_id === rid && x.member === ui.member) || { liked: false, wanted: false };
  const row = { recipe_id: rid, member: ui.member, liked: !!cur.liked, wanted: !!cur.wanted }; row[field] = !row[field];
  write({ t: 'reactions', kind: 'upsert', rows: [row] });
}
function renderCats() {
  const all = activeRecipes(), cnt = f => all.filter(f).length;
  const mealOpts = [['all', 'Wszystkie', all.length]].concat(MEALS.map(([k, n]) => [k, n, cnt(r => mealOf(r) === k)])).filter(([k, , c]) => k === 'all' || c || ui.meal === k);
  const showCat = ui.meal === 'all' || ui.meal === 'obiad';
  const catOpts = [['all', 'Wszystkie', cnt(r => mealOf(r) === 'obiad')]].concat(CATEGORIES.map(([k, n]) => [k, n, cnt(r => mealOf(r) === 'obiad' && r.category === k)]));
  const opt = ([k, n, c], cur) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${esc(n)}${c ? ` (${c})` : ''}</option>`;
  $('#rcats').innerHTML = `<label class="rsel"><span>Posiłek</span><select class="input" id="r-meal">${mealOpts.map(o => opt(o, ui.meal)).join('')}</select></label>`
    + (showCat ? `<label class="rsel"><span>Typ obiadu</span><select class="input" id="r-cat">${catOpts.map(o => opt(o, ui.cat)).join('')}</select></label>` : '');
  $('#rfilters').innerHTML = `<button class="chip soft" data-act="only-freezer" aria-pressed="${ui.onlyFreezer}">❄ Do mrożenia</button>` + [['all', 'Wszystkie dania'], ['fav', '♥ Moje ulubione'], ['want', 'Zróbmy to'], ['promo', 'Z promocją'], ['new', 'Nowe'], ...((S.own || []).length ? [['own', 'Wasze przepisy']] : [])].map(([k, n]) => `<button class="chip soft" data-act="filter" data-k="${k}" aria-pressed="${ui.filter === k}">${n}</button>`).join('');
}
// największa obniżka z gazetek wśród produktów używanych w aktywnych przepisach
function bestDeal(all) {
  const uses = {}; for (const r of all) for (const pid of new Set((r.ingredients || []).map(i => i.pid))) uses[pid] = (uses[pid] || 0) + 1;
  let best = null;
  for (const pid of Object.keys(uses)) {
    const p = S.products[pid]; if (!p || p.pantry) continue;
    for (const s of SK) {
      const pr = L.priceOf(pid, s); if (!pr?.promo || !pr.regular || pr.regular <= pr.p) continue;
      const off = 1 - pr.p / pr.regular;
      if (off >= 0.15 && (!best || off > best.off)) best = { pid, p, s, pr, off, n: uses[pid] };
    }
  }
  return best;
}
function dealHtml(all) {
  const d = bestDeal(all); if (!d) return '';
  const unit = d.p.loose ? (d.p.unit === 'kg' ? '/kg' : d.p.unit === 'l' ? '/l' : '') : '';
  const pricePer = d.p.loose ? d.pr.p / (d.p.pack || 1) : d.pr.p;
  return `<button class="deal" data-act="deal" data-pid="${esc(d.pid)}"><span class="deal-ic"><svg viewBox="0 0 24 24"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/></svg></span><span class="deal-t"><b>${esc(d.p.name)} ${zl(pricePer)}${unit} w ${SN[d.s] === 'Lidl' ? 'Lidlu' : SN[d.s] === 'Kaufland' ? 'Kauflandzie' : 'Biedronce'}</b><span>−${Math.round(d.off * 100)}%${d.pr.until ? ' · do ' + dPL(d.pr.until) : ''} · pasuje do ${d.n} ${d.n === 1 ? 'przepisu' : 'przepisów'}</span></span><svg class="deal-go" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>`;
}
/* prośby o przepisy (realizuje je zaplanowane zadanie Claude) */
// statusy jak w bazie (recipe_requests_status_check)
const REQ_ST = { czeka: ['muted', 'czeka w kolejce'], w_trakcie: ['want', 'Claude szuka…'], gotowe: ['promo', 'gotowe'], blad: ['muted', 'nie udało się'] };
function readyHtml() {
  const seen = lsGet('seenReq', []), fresh = (S.recipe_requests || []).filter(r => r.status === 'gotowe' && !seen.includes(r.id) && (r.recipe_ids || []).some(id => S.recipes[id]));
  if (!fresh.length) return '';
  return fresh.slice(0, 2).map(r => { const n = r.recipe_ids.filter(id => S.recipes[id]).length;
    return `<button class="deal ready" data-act="req-show" data-id="${esc(r.id)}"><span class="deal-ic"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span><span class="deal-t"><b>Gotowe: ${esc(r.query)}</b><span>${n} ${n === 1 ? 'nowy przepis' : n < 5 ? 'nowe przepisy' : 'nowych przepisów'} w bazie · stuknij, żeby zobaczyć</span></span><svg class="deal-go" viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>`; }).join('');
}
/* ---------- własne przepisy: wpisane ręcznie, widoczne tylko w tym domu ---------- */
let ownT;
const OWN_CATS = [['drob', 'Drób'], ['mielone', 'Mielone'], ['wieprzowina', 'Wieprzowina'], ['wolowina', 'Wołowina'], ['zupy', 'Zupy'], ['wege', 'Wege'], ['makaron', 'Makaron']];
const OWN_MEALS = [['obiad', 'Obiad'], ['sniadanie', 'Śniadanie'], ['deser', 'Deser lub ciasto'], ['przekaska', 'Przekąska lub sałatka']];
const ownLines = v => String(v || '').split('\n').map(t => t.replace(/[<>{}]/g, ' ').replace(/^\s*[-•*–]\s*/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
// „sól, pieprz” albo „sól i pieprz” bez ilości: każdy produkt osobno
const ownParts = t => !/\d/.test(t) && /,| i /.test(t) && t.length < 60 ? t.split(/,| i /).map(x => x.trim()).filter(Boolean) : [t];
function ownIngredients(lines) {
  const out = [], seen = new Map();
  for (const line of lines) for (const part of ownParts(line)) {
    const ing = L.ingredientFromLine(part); if (!ing) continue;
    const k = ing.pid + '|' + ing.unit;
    if (seen.has(k)) { seen.get(k).amt = Math.min(100000, +(seen.get(k).amt + ing.amt).toFixed(4)); continue; }
    if (out.length >= 40) break; seen.set(k, ing); out.push(ing);
  }
  return out;
}
function ownSheet() {
  const r = ui.sheet.id ? S.recipes[ui.sheet.id] : null, meal = r?.meal || 'obiad';
  const sel = (id, opts, v) => `<select class="input" id="${id}">${opts.map(([k, n]) => `<option value="${k}"${k === v ? ' selected' : ''}>${n}</option>`).join('')}</select>`;
  return `<div class="sheet-head"><div><h2>${r ? 'Edytuj przepis' : 'Własny przepis'}</h2><div class="sub" style="margin-top:4px">Widoczny tylko w Waszym domu. Składniki wpisz tak jak w zeszycie – aplikacja rozpozna produkty, policzy koszt i doda je do listy zakupów.</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-own" class="sec" style="gap:12px" novalidate>
   <div class="field"><label for="own-name">Nazwa dania</label><input class="input" id="own-name" maxlength="200" required value="${esc(r?.name || '')}" placeholder="np. Gulasz babci Heli" autocomplete="off"></div>
   <div class="row" style="gap:8px"><div class="field" style="flex:1"><label for="own-meal">Rodzaj</label>${sel('own-meal', OWN_MEALS, meal)}</div><div class="field" style="flex:1"><label for="own-cat">Główny składnik</label>${sel('own-cat', OWN_CATS, r?.category || 'drob')}</div></div>
   <div class="row" style="gap:8px"><div class="field" style="flex:1"><label for="own-base">Na ile porcji</label><input class="input" id="own-base" type="number" inputmode="numeric" min="1" max="20" value="${r?.base || 4}"></div><div class="field" style="flex:1"><label for="own-min">Czas (minuty)</label><input class="input" id="own-min" type="number" inputmode="numeric" min="1" max="1440" value="${r?.minutes || ''}" placeholder="np. 45"></div></div>
   <div class="field"><label for="own-ing">Składniki – każdy w osobnej linii</label><textarea class="input" id="own-ing" rows="7" placeholder="500 g piersi z kurczaka&#10;2 ząbki czosnku&#10;200 ml śmietanki 30%&#10;sól, pieprz">${esc((r?.orig?.items || []).join('\n'))}</textarea></div>
   <div id="own-prev"></div>
   <div class="field"><label for="own-steps">Przygotowanie – każdy krok w osobnej linii</label><textarea class="input" id="own-steps" rows="6" placeholder="Kurczaka pokrój w kostkę i podsmaż.&#10;Dodaj czosnek i śmietankę, duś 10 minut.">${esc((r?.steps || []).join('\n'))}</textarea></div>
   <div class="field"><label for="own-sides">Podawaj z (opcjonalnie)</label><input class="input" id="own-sides" maxlength="300" value="${esc(r?.sides || '')}" placeholder="np. ryż, surówka"></div>
   <label class="row" style="gap:8px;align-items:center"><input type="checkbox" id="own-freezer"${r?.freezer === false ? '' : ' checked'}> Nadaje się do mrożenia</label>
   <div class="field"><label for="own-url">Link do źródła (opcjonalnie)</label><input class="input" id="own-url" type="url" inputmode="url" maxlength="500" value="${esc(r?.source_url || '')}" placeholder="https://…" autocomplete="off"></div>
   <button class="btn pri" type="submit">${r ? 'Zapisz zmiany' : 'Dodaj przepis'}</button>
  </form>`;
}
function renderOwnPrev() {
  const box = $('#own-prev'); if (!box) return;
  const lines = ownLines($('#own-ing')?.value); if (!lines.length) { box.innerHTML = ''; return; }
  const rows = lines.slice(0, 60).map(line => {
    const parts = ownParts(line).map(x => L.productForLine(x)).filter(Boolean);
    return `<li><span class="nm">${esc(line)}<small>${parts.length ? '→ ' + parts.map(p => esc(p.name)).join(', ') : 'nie rozpoznano – nie trafi na listę zakupów'}</small></span></li>`;
  }).join('');
  const n = lines.filter(l => ownParts(l).some(x => L.productForLine(x))).length;
  box.innerHTML = `<div class="sub">Rozpoznane produkty: ${n} z ${lines.length}. Jeśli coś się nie zgadza, dopisz nazwę produktu w linijce (np. „pierś z kurczaka”).</div><div class="box" style="padding-block:4px"><ul class="ing">${rows}</ul></div>`;
}
function saveOwn() {
  const old = ui.sheet.id ? S.recipes[ui.sheet.id] : null;
  const name = ($('#own-name').value || '').replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (name.length < 2) { toast('Wpisz nazwę dania'); $('#own-name').focus(); return; }
  const lines = ownLines($('#own-ing').value).map(t => t.slice(0, 160)).slice(0, 60);
  if (!lines.length) { toast('Wpisz przynajmniej jeden składnik'); $('#own-ing').focus(); return; }
  const steps = ownLines($('#own-steps').value).map(t => t.slice(0, 1000)).slice(0, 30);
  const meal = $('#own-meal').value, base = Math.min(20, Math.max(1, Math.round(+$('#own-base').value) || 2));
  const min = Math.round(+$('#own-min').value), rawUrl = ($('#own-url').value || '').trim();
  const url = /^https:\/\/[^\s"'<>]+$/.test(rawUrl) && rawUrl.length <= 500 ? rawUrl : null;
  if (rawUrl && !url) { toast('Link musi zaczynać się od https://'); $('#own-url').focus(); return; }
  const freezer = $('#own-freezer').checked;
  const row = { name, meal, category: $('#own-cat').value, base, minutes: min >= 1 && min <= 1440 ? min : null, freezer, freeze_months: freezer ? 3 : 0,
    sides: ($('#own-sides').value || '').replace(/[<>]/g, ' ').trim().slice(0, 300) || null, thaw: null,
    ingredients: ownIngredients(lines), steps, orig: { yield: `${base} ${base === 1 ? 'porcja' : base < 5 ? 'porcje' : 'porcji'}`, items: lines }, source_url: url, updated_at: new Date().toISOString() };
  if (old) { closeSheet(); write({ t: 'hh_own_recipes', kind: 'update', values: row, match: { id: old.id } }, 'Zapisano przepis'); ui.sheet = { type: 'recipe', id: old.id }; drawSheet(); return; }
  const id = 'wlasny-' + newId();
  write({ t: 'hh_own_recipes', kind: 'insert', rows: [{ id, ...row, created_by: ui.member || null }] }, 'Dodano przepis');
  ui.justAdded.add(id); ui.sheet = { type: 'recipe', id }; drawSheet();
}
function askSheet() {
  const st = ui.sheet, reqs = S.recipe_requests || [];
  return `<div class="sheet-head"><div><h2>Brakuje przepisu?</h2><div class="sub" style="margin-top:4px">Wpisz, na co macie ochotę: obiad, śniadanie, ciasto, deser albo przekąskę. Claude kilka razy dziennie przegląda prośby, szuka sprawdzonych przepisów i dopisuje 2–3 wersje do bazy. Zwykle trwa to do kilku godzin.</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-ask" class="sec" style="gap:8px" novalidate><input class="input" id="ask-q" maxlength="80" placeholder="np. burrito, sernik, owsianka" value="${esc(st.q || '')}" autocomplete="off" aria-label="Czego szukasz">
   <input class="input" id="ask-url" type="url" inputmode="url" maxlength="500" placeholder="albo wklej link do przepisu ze strony" autocomplete="off" aria-label="Link do przepisu">
   <div class="sub">Z linkiem Claude przepisze dokładnie ten przepis (dania na 2 porcje, ciasta na całą formę) i doda link do oryginału. Nazwa jest wtedy nieobowiązkowa.</div>
   <button class="btn pri" type="submit">Poproś</button></form>
  <div class="sub">Dom może mieć naraz najwyżej 3 oczekujące prośby.</div>
  <button class="btn ghost" type="button" data-act="own-new" style="align-self:flex-start">✎ Albo wpisz własny przepis</button>
  <div class="sec"><h4>Wasze prośby</h4>${reqs.length ? `<div class="grp">${reqs.map(r => { const [cls, lbl] = REQ_ST[r.status] || REQ_ST.czeka, got = (r.recipe_ids || []).filter(id => S.recipes[id]);
    return `<div class="req"><div class="nm"><b>${esc(r.query)}</b><small>${esc(r.member || '')}${r.member ? ' · ' : ''}${new Date(r.created_at).toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })}${r.note ? ' · ' + esc(r.note) : ''}${r.url && /^https:\/\//.test(r.url) ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">link</a>` : ''}</small>${got.length ? `<div class="req-r">${got.map(id => `<button class="chip" data-act="open" data-id="${esc(id)}">${esc(S.recipes[id].name)}</button>`).join('')}</div>` : ''}</div><div class="req-s"><span class="pill ${cls}">${lbl}</span>${r.status === 'czeka' ? `<button class="btn sm ghost" data-act="req-del" data-id="${esc(r.id)}" aria-label="Usuń prośbę">Usuń</button>` : ''}${r.status === 'blad' && !reqs.some(x => x !== r && ['czeka', 'w_trakcie'].includes(x.status) && x.query === r.query) ? `<button class="btn sm" data-act="req-retry" data-id="${esc(r.id)}">Spróbuj ponownie</button>` : ''}</div></div>`; }).join('')}</div>` : '<div class="sub">Na razie nic. Prośby całego domu pojawią się tutaj.</div>'}</div>`;
}
async function retryAsk(id) {
  const r = (S.recipe_requests || []).find(x => x.id === id); if (!r) return;
  if ((S.recipe_requests || []).filter(x => ['czeka', 'w_trakcie'].includes(x.status)).length >= 3) { toast('Dom ma już 3 oczekujące prośby. Poczekaj, aż któraś się skończy.'); return; }
  if (!navigator.onLine) { toast('Prośbę wyślesz, gdy wróci internet.'); return; }
  if (await w(() => db.from('recipe_requests').insert({ query: r.query, member: ui.member || null, ...(r.url ? { url: r.url } : {}) }), `Wysłano ponownie: ${r.query}`)) { ping(['recipe_requests']); await sync(); drawSheet(); }
}
async function sendAsk() {
  // baza przyjmuje 2–80 znaków, bez < > { } i znaków nowej linii
  // link do przepisu (tylko https; baza sprawdza to samo); bez nazwy dania prośba dostaje nazwę od strony
  const rawUrl = ($('#ask-url')?.value || '').trim(); let url = null;
  if (rawUrl) {
    try { const u = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : 'https://' + rawUrl); if (u.protocol === 'http:') u.protocol = 'https:'; if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) url = u.href; } catch { }
    if (!url || url.length > 500 || !/^https:\/\/[^\s<>"{}]+$/.test(url)) { toast('To nie wygląda na link do strony. Skopiuj cały adres przepisu.'); return; }
  }
  let q = $('#ask-q').value.replace(/[<>{}\r\n\t]/g, ' ').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (q.length < 2 && url) q = ('Przepis z ' + new URL(url).hostname.replace(/^www\./, '')).slice(0, 80);
  if (q.length < 2) return;
  if ((S.recipe_requests || []).some(r => ['czeka', 'w_trakcie'].includes(r.status) && r.query.toLowerCase() === q.toLowerCase())) { toast('Ta prośba już czeka'); return; }
  if (!navigator.onLine) { toast('Prośbę wyślesz, gdy wróci internet.'); return; }
  if (url && (S.recipe_requests || []).some(r => ['czeka', 'w_trakcie'].includes(r.status) && r.url === url)) { toast('Ten link już czeka'); return; }
  if (await w(() => db.from('recipe_requests').insert({ query: q, member: ui.member || null, ...(url ? { url } : {}) }), `Wysłano prośbę: ${q}`)) { ui.sheet.q = ''; ping(['recipe_requests']); await sync(); drawSheet(); }
}
let rObserver = null, rKey = '', rShown = 24;
function renderRecipes() {
  const box = $('#rlist'); const all = activeRecipes();
  $('#rcount').textContent = all.length ? `${all.length} przepisów · ${all.filter(r => r.freezer !== false).length} do mrożenia` : 'Przepisy';
  if (!all.length) { box.innerHTML = S.loaded.recipes ? `<div class="empty"><h3>Nie ma jeszcze przepisów</h3><div>Baza przepisów jeszcze się wczytuje. Zajrzyj za kilka minut.</div></div>` : `<div class="empty"><span class="spin"></span>Wczytuję przepisy…</div>`; return; }
  const q = ui.q.trim().toLowerCase(), week = Date.now() - 7 * 864e5;
  let list = all.map(r => ({ ...r, c: costOf(r), re: reactFor(r.id), isNew: ui.justAdded.has(r.id) || (r.own && new Date(r.created_at).getTime() > week) || (S.hh[r.id]?.activated_at && new Date(S.hh[r.id].activated_at).getTime() > week) || (r.source === 'claude' && r.added_on && new Date(r.added_on).getTime() > week) }))
    .filter(r => {
      if (ui.meal !== 'all' && mealOf(r) !== ui.meal) return false;
      if (ui.cat !== 'all' && (mealOf(r) !== 'obiad' || r.category !== ui.cat)) return false;
      if (ui.onlyFreezer && r.freezer === false) return false;
      if (q) { const hay = (r.name + ' ' + (r.ingredients || []).map(i => S.products[i.pid]?.name || '').join(' ')).toLowerCase(); if (!hay.includes(q)) return false; }
      if (ui.filter === 'fav') return r.re.like.includes(ui.member);
      if (ui.filter === 'want') return r.re.want.length > 0;
      if (ui.filter === 'promo') return r.c.promos.length > 0;
      if (ui.filter === 'new') return r.isNew;
      if (ui.filter === 'own') return !!r.own;
      return true;
    });
  list.sort((a, b) => (b.isNew && ui.justAdded.has(b.id)) - (a.isNew && ui.justAdded.has(a.id)) || b.re.want.length - a.re.want.length || new Set(b.c.promos.map(x => x.pid)).size - new Set(a.c.promos.map(x => x.pid)).size || a.name.localeCompare(b.name, 'pl'));
  const deal = (ui.q ? '' : dealHtml(all)) + readyHtml();
  if (!list.length) { box.innerHTML = deal + `<div class="empty"><h3>Nic tu nie pasuje</h3><div>${ui.q ? `Nie mamy jeszcze przepisu na „${esc(ui.q)}”. Poproś, a Claude poszuka przepisów i dopisze je do bazy.` : 'Zmień filtr, kategorię albo wyszukiwanie.'}</div>${ui.q ? `<button class="btn pri" data-act="ask" data-q="${esc(ui.q)}">Poproś o „${esc(ui.q)}”</button>` : ''}</div>`; return; }
  // karty dokładamy partiami przy przewijaniu: pierwsze 24 od razu, kolejne gdy użytkownik dojedzie do końca
  const card = r => {
    const best = SK.filter(s => !r.c.miss[s]).sort((a, b) => r.c.tot[a] - r.c.tot[b])[0];
    const nPromo = new Set(r.c.promos.map(x => x.pid)).size, liked = r.re.like.includes(ui.member);
    return `<div class="card rcard" role="button" tabindex="0" data-act="open" data-id="${esc(r.id)}">
      <span class="tape">${esc(recipeLabel(r))} · ${r.freezer === false ? 'na bieżąco' : `mroź do ${r.freeze_months || 3} mies.`}</span>
      ${r.own ? '' : `<button class="heart ${liked ? 'on' : ''}" data-act="like" data-id="${esc(r.id)}" aria-label="Ulubione">${liked ? HEART : HEART_O}</button>`}
      <div class="rt">${pic(recipePic(r.name, r.category, r.own ? null : mealOf(r)), 'lg')}<h3>${esc(r.name)}</h3></div>
      <div class="meta">${r.own ? '<span class="pill muted">Wasz przepis</span>' : ''}${r.isNew ? '<span class="pill new">Nowe</span>' : ''}${nPromo ? `<span class="pill promo">${nPromo} w promocji</span>` : ''}${r.re.want.length ? `<span class="pill want">Zróbmy to ${faces(r.re.want)}</span>` : ''}${r.re.like.length ? `<span class="pill muted">♥ ${faces(r.re.like)}</span>` : ''}<span>${r.minutes || '?'} min · z: ${esc(r.sides || 'dowolne dodatki')}</span></div>
      <div class="price-line"><span class="sub">${mealOf(r) === 'deser' ? 'kawałek' : 'porcja'} od</span><span><b class="num">${zl(r.c.mix / 2)}</b>${best ? ` <span class="sub">· najtaniej <span class="store ${best}">${SN[best]}</span></span>` : ''}</span></div>
    </div>`;
  };
  // przy odświeżeniu danych zostaje tyle kart, ile było widać; nowy filtr lub wyszukiwanie zaczyna od 24
  const fkey = [ui.meal, ui.cat, ui.filter, ui.onlyFreezer, ui.q].join('|'); if (fkey !== rKey) { rKey = fkey; rShown = 24; }
  let shown = Math.min(list.length, Math.max(24, rShown));
  const more = () => list.length > shown ? `<div class="rmore" id="rmore"><span class="spin"></span> Wczytuję kolejne przepisy…</div>` : (ui.q ? `<div class="empty" style="margin-top:12px"><div>Szukasz innej wersji? Claude dopisze kilka przepisów na „${esc(ui.q)}”.</div><button class="btn sm" data-act="ask" data-q="${esc(ui.q)}">Poproś o więcej</button></div>` : '');
  box.innerHTML = deal + '<div class="cards">' + list.slice(0, shown).map(card).join('') + '</div>' + more();
  rObserver?.disconnect();
  const watch = () => { const el = $('#rmore'); if (!el) return; rObserver = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; rObserver.disconnect();
    const next = list.slice(shown, shown + 24); shown += next.length; rShown = shown; box.querySelector('.cards').insertAdjacentHTML('beforeend', next.map(card).join(''));
    el.outerHTML = more(); watch(); }, { rootMargin: '600px' }); rObserver.observe(el); };
  watch();
}

function recipeSheet() {
  const r = S.recipes[ui.sheet.id]; if (!r) return closeSheet();
  return `<div class="sheet-head"><div><h2>${esc(r.name)}</h2><div class="meta" style="margin-top:6px"><span>${esc(recipeLabel(r))}</span><span>${r.minutes || '?'} min</span><span>${r.freezer === false ? 'najlepsze na świeżo' : `mrożenie do ${r.freeze_months || 3} mies.`}</span><span>z: ${esc(r.sides || 'dowolne dodatki')}</span></div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  ${r.own ? `<div class="row" style="justify-content:space-between;align-items:center"><span class="sub">Wasz przepis${r.created_by ? ' · dodał(a) ' + esc(r.created_by) : ''}${r.source_url ? ` · <a href="${esc(r.source_url)}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:600">źródło ↗</a>` : ''}</span><button class="btn sm" data-act="own-edit" data-id="${esc(r.id)}">Edytuj</button></div>` : ''}
  ${r.inspired_by ? `<div class="sub">Inspiracja: ${r.source_url ? `<a href="${esc(r.source_url)}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:600">${esc(r.inspired_by)} ↗</a>` : esc(r.inspired_by)}</div>` : ''}
  <div id="rd-react"></div>
  ${!scalable(r) ? `<div class="sub">Przepis na ${yieldText(r)}, ilości jak w oryginale.</div>` : `<div class="sec"><h4>Ile porcji robisz?</h4><div class="stepper"><div class="n"><button data-act="pdec" aria-label="Mniej">−</button><input id="rd-n" type="number" inputmode="numeric" min="1" max="40" value="${ui.portions}"><button data-act="pinc" aria-label="Więcej">+</button></div>
   <div class="chips">${[[4, '2 dni'], [6, '3 dni'], [8, '4 dni'], [10, '5 dni']].map(([n, l]) => `<button class="chip" data-act="pset" data-n="${n}" aria-pressed="${ui.portions == n}">${n} · ${l}</button>`).join('')}</div></div><div class="sub">Dla 2 osób: 1 dzień = 2 porcje.</div></div>`}
  <div id="rd-dyn" class="sec" style="gap:16px"></div>`;
}
// składniki: przeliczone na porcje albo – gdy przepis pochodzi ze strony i ma zapisany oryginał – dokładnie jak na stronie
// tryb „Jak w oryginale”: linijki oryginału dopasowane do składników, ilości do kupienia i koszt w skali oryginału
function recipeMode(r) {
  const plan = r.orig?.items?.length ? L.origPlan(r) : null;
  const showOrig = !!plan && !!(ui.sheet?.ingOrig ?? (r.own ? true : lsGet('ingOrig', false)));
  const origOk = showOrig && plan.scale != null;
  const n = origOk ? plan.scale * (r.base || 2) : portionsFor(r);
  return { plan, showOrig, origOk, n, m: n / (r.base || 2) };
}
const origPortions = n => { const v = Math.round(n * 2) / 2; return `≈ ${String(v).replace('.', ',')} ${v === 1 ? 'porcja' : v > 1 && v < 5 ? 'porcje' : 'porcji'} w aplikacji`; };
function ingSection(r, label, ing, md, info) {
  const orig = md.plan ? r.orig : null, showOrig = md.showOrig;
  const seg = orig ? `<div class="seg2" role="group" aria-label="Ilości składników"><button class="chip" data-act="ing-mode" data-k="" aria-pressed="${!showOrig}">${scalable(r) ? 'Na porcje' : 'W aplikacji'}</button><button class="chip" data-act="ing-mode" data-k="orig" aria-pressed="${!!showOrig}">${r.own ? 'Jak wpisano' : 'Jak w oryginale'}</button></div>` : '';
  const host = (() => { try { return new URL(r.source_url).hostname.replace(/^www\./, ''); } catch { return 'strona'; } })();
  let lines = ing, rest = '';
  if (showOrig) {
    const seen = new Set();
    lines = md.plan.lines.map(l => {
      if (l.head) return `<li class="hd"><b>${esc(l.text)}</b></li>`;
      const x = l.i >= 0 ? info[l.i] : null; if (!x) return `<li><span class="nm">${esc(l.text)}</span></li>`;
      const first = !seen.has(l.i); seen.add(l.i);
      return `<li><span class="nm">${esc(l.text)}<small>→ ${esc(x.name)}${x.tag ? ' · ' + x.tag : ''}</small></span>${first && md.origOk ? `<span class="q">${x.buy}</span>` : ''}</li>`;
    }).join('');
    const extra = info.filter((x, k) => x && !seen.has(k) && !x.pantry);
    if (extra.length) rest = `<div class="sub">Na listę trafią też: ${extra.map(x => esc(x.name) + (md.origOk && x.buy ? ` (${x.buy})` : '')).join(', ')}.</div>`;
  }
  return `<div class="sec"><div class="row" style="justify-content:space-between;align-items:center;gap:8px"><h4>Składniki · ${showOrig ? esc(orig.yield || 'oryginał') : label}</h4>${seg}</div>
    <div class="box" style="padding-block:4px"><ul class="ing">${lines}</ul></div>${rest}
    ${showOrig && r.own ? `<div class="sub">Tak jak wpisaliście. ${md.origOk ? `Koszt i lista zakupów liczą się dla tych ilości (${origPortions(md.n)}).` : ''} Linijki bez strzałki nie trafią na listę zakupów – popraw je w „Edytuj”.</div>` : ''}
    ${showOrig && !r.own ? `<div class="sub">Tak jak na <a href="${esc(r.source_url)}" target="_blank" rel="noopener" style="color:var(--accent);font-weight:600">${esc(host)} ↗</a>${orig.yield ? `, przepis na ${esc(orig.yield)}` : ''}. ${md.origOk ? `Koszt i lista zakupów liczą się dla ilości z oryginału (${origPortions(md.n)}).` : 'Tych ilości nie da się przeliczyć – koszt i lista zakupów liczą się dla porcji wybranych wyżej.'}</div>` : ''}</div>`;
}
function drawRecipeDyn() {
  const r = S.recipes[ui.sheet?.id]; if (!r || !$('#rd-dyn')) return;
  const md = recipeMode(r), n = md.n, m = md.m, c = L.recipeCost(r, n), re = reactFor(r.id), whole = !scalable(r), per = mealOf(r) === 'deser' ? '/kaw.' : '/porc.';
  const liked = re.like.includes(ui.member), wanted = re.want.includes(ui.member);
  if (r.own) $('#rd-react').innerHTML = ''; else $('#rd-react').innerHTML = `<div class="row"><button class="btn sm ${liked ? 'pri' : ''}" data-act="like" data-id="${esc(r.id)}">${liked ? '♥ W ulubionych' : '♡ Do ulubionych'}</button><button class="btn sm ${wanted ? 'pri' : ''}" data-act="want" data-id="${esc(r.id)}">${wanted ? '✓ Chcę to zrobić' : 'Zróbmy to'}</button>${re.like.length ? `<span class="sub">lubi: ${faces(re.like)}</span>` : ''}${re.want.length ? `<span class="sub">chce: ${faces(re.want)}</span>` : ''}</div>`;
  // Intermarché i Rossmann tylko wtedy, gdy mają ceny większości składników (inaczej to głównie „brak cen”)
  const nPriced = (r.ingredients || []).filter(i => !S.products[i.pid]?.pantry).length;
  const cols = [...SK.filter(s => MAIN_STORES.includes(s) || c.miss[s] <= nPriced / 2).map(s => ({ k: s, n: SN[s], v: c.tot[s], miss: c.miss[s] })), { k: 'mix', n: 'Mix', v: c.mix, miss: c.mixMiss }];
  const bestK = cols.filter(x => !x.miss && x.k !== 'mix').sort((a, b) => a.v - b.v)[0]?.k;
  const promoSet = new Set(c.promos.map(x => x.pid + '|' + x.s));
  const info = (r.ingredients || []).map(i => {
    const p = S.products[i.pid] || { name: i.pid, unit: i.unit };
    const pr = SK.filter(s => promoSet.has(i.pid + '|' + s)).map(s => { const v = L.priceOf(i.pid, s); return `<span class="store ${s}">${SN[s]} ${zs(v.p)}${v.until ? ' do ' + dPL(v.until) : ''}</span>`; });
    const q = L.needOf(i, m, p);
    return { name: p.name, pantry: !!p.pantry, tag: p.pantry ? 'z zapasów' : pr.length ? 'promocja: ' + pr.join(', ') : '', buy: !p.pantry && q != null && p.pack ? buyText(p, q) : '', amt: fmtAmt(i.amt * m, i.unit) };
  });
  const ing = info.map(x => `<li><span class="nm">${esc(x.name)}${x.tag ? `<small>${x.tag}</small>` : ''}</span><span class="q">${x.amt}${x.buy ? `<small>${x.buy}</small>` : ''}</span></li>`).join('');
  $('#rd-dyn').innerHTML = `
  <div class="sec"><h4>${md.origOk ? `${r.own ? 'Koszt' : 'Koszt jak w oryginale'} (${esc(r.orig.yield || origPortions(n))})` : whole ? `Koszt całego przepisu (${yieldText(r)})` : `Koszt ${n} porcji`}</h4><div class="costgrid" style="grid-template-columns:repeat(${Math.min(cols.length, 4)},1fr)">${cols.map(x => `<div class="cost ${x.k === bestK ? 'best' : ''}"><span class="lbl ${x.k !== 'mix' ? 'store ' + x.k : ''}">${x.n}</span><b class="num">${zs(x.v)}</b><small>${x.miss ? `bez ${x.miss} cen` : zs(x.v / n) + per}</small></div>`).join('')}</div>
   <div class="sub">„Mix” to każdy składnik w najtańszym sklepie. Liczone proporcjonalnie, bez przypraw.</div></div>
  <div class="row"><button class="btn pri" data-act="to-list" style="flex:1">${md.origOk ? (r.own ? 'Dodaj składniki do listy' : 'Dodaj składniki z oryginału do listy') : whole ? 'Dodaj składniki do listy' : `Dodaj ${n} porcji do listy`}</button>${r.freezer === false ? '' : `<button class="btn" data-act="to-freezer">${whole ? 'Gotowe' : 'Ugotowane'} → do zamrażarki</button>`}</div>
  ${ingSection(r, whole ? yieldText(r) : n + ' porcji', ing, md, info)}
  <div class="sec"><h4>Przygotowanie</h4><ol class="steps">${(r.steps || []).map(s => `<li>${esc(s)}</li>`).join('')}</ol></div>
  ${r.thaw ? `<div class="sec"><h4>${r.freezer === false ? 'Przechowywanie' : 'Mrożenie i odgrzewanie'}</h4><div class="box">${esc(r.thaw)}</div></div>` : ''}
  <div>${ui.sheet.confirmDel ? `<div class="row"><span class="sub">${r.own ? 'Usunąć ten przepis? Tego nie da się cofnąć.' : 'Usunąć to danie z Waszych przepisów?'}</span><button class="btn sm danger" data-act="del-recipe">Tak, usuń</button><button class="btn sm" data-act="cancel-del">Anuluj</button></div>` : `<button class="btn sm ghost danger" data-act="ask-del">Usuń przepis</button>`}</div>`;
  thumbBar();
}
function addRecipeToList() {
  const r = S.recipes[ui.sheet.id], md = recipeMode(r), n = md.n, m = md.m, batch = r.id + '-' + Date.now();
  const sv = Math.min(100, Math.max(1, Math.round(n)));
  const rows = (r.ingredients || []).map(i => { const p = S.products[i.pid]; if (!p) return null; return { id: newId(), product_id: i.pid, qty: L.needOf(i, m, p) ?? 0, pantry: !!p.pantry, recipe_id: r.id, recipe_name: r.name, servings: sv, batch, member: ui.member || null }; }).filter(Boolean);
  closeSheet();
  write({ t: 'list_items', kind: 'insert', rows }, `Dodano ${r.name}${md.origOk ? ' (jak w oryginale)' : scalable(r) ? ` (${n} porcji)` : ''} do listy`);
}

/* ---------- LIST ---------- */
// liczba rzeczy do kupienia na zakładce „Lista” (widoczna z każdego widoku)
/* ---------- Dziś: najważniejsze sprawy domu na jednym ekranie ---------- */
const IC = {
  cart: '<path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 2-1.5L21 8H6.2"/><circle cx="10" cy="20.5" r="1.3"/><circle cx="17" cy="20.5" r="1.3"/>',
  snow: '<path d="M12 2v20M4.5 6.5l15 11M19.5 6.5l-15 11"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  receipt: '<path d="M6 2h12v20l-3-2-3 2-3-2-3 2z"/><path d="M9 7h6M9 11h6M9 15h4"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.8 1.7-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5C21 6.5 17 3 12 3z"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v7h14v-7"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  pin: '<path d="M9 3h6l-1 6 4 3v2H6v-2l4-3z"/><path d="M12 14v7"/>',
  book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>',
};
const MCOL = { zapasy: '#C77700', tablica: '#D0508F', wydatki: '#1F7A55', ceny: '#D84A2B', '@push': '#C23B4E', '@whoami': '#2F6BD8', '@look': '#7448D6', '@news': '#B8860B', '@reicon': '#5B6275', '@feedback': '#0F766E', '@fbadmin': '#0F766E', '@share-app': '#2F6BD8' };
const icon = (k, c) => `<span class="ic${c ? ' kc' : ''}"${c ? ` style="--kc:${c}"` : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg></span>`;
function weekDeals(n) { // największe obniżki: najpierw produkty z listy zakupów, potem reszta
  const onList = new Set(S.list_items.filter(i => !i.done && i.product_id).map(i => i.product_id)), inStock = new Set(stock().map(s => s.product_id).filter(Boolean)), out = [];
  for (const p of Object.values(S.products)) { if (p.pantry) continue;
    for (const s of SK) { const pr = L.priceOf(p.id, s); if (!pr?.promo || !pr.regular || pr.regular <= pr.p) continue;
      const off = 1 - pr.p / pr.regular; if (off >= 0.15 || (inStock.has(p.id) && off >= 0.05)) out.push({ p, s, pr, off, list: onList.has(p.id), stock: inStock.has(p.id) }); } }
  const seen = new Set();
  return out.sort((a, b) => (b.list - a.list) || (b.stock - a.stock) || (b.off - a.off)).filter(x => !seen.has(x.p.id) && seen.add(x.p.id)).slice(0, n);
}
// przerwa w handlu: dłuższa dostaje kartę na Dziś, zwykła niedziela tylko dopisek przy zakupach
const openItems = () => { const { rows, manual } = L.aggList(); return rows.filter(g => !g.done).length + manual.filter(m => !m.done).length; };
function shopCard() {
  const b = L.shopNotice(); if (!b || (b.n === 1 && b.open)) return '';
  const n = openItems();
  return `<div class="dcard shopoff"><h3>${pic(['🔒', '#2F6BD8'])}${esc(b.title)} <button class="btn sm" data-act="${n ? 'go' : 'list-quick'}" data-k="lista">${n ? 'Lista' : 'Dopisz'}</button></h3><div class="sub">${esc(b.text)}${b.open ? ` ${n ? `Do kupienia: ${nOpen(n, 'pozycja', 'pozycje', 'pozycji')}.` : 'Lista zakupów jest pusta.'}` : ' Małe sklepy i stacje mogą być otwarte.'}</div></div>`;
}
function shopLine() { const b = L.shopNotice(); return b ? `<div class="banner shopoff-l"><b>${esc(b.title)}.</b> ${esc(b.text)}</div>` : ''; }
function renderToday() {
  const h = new Date().getHours(), hello = h < 5 ? 'Dobranoc' : h < 12 ? 'Dzień dobry' : h < 18 ? 'Cześć' : 'Dobry wieczór';
  $('#d-hello').textContent = ui.member ? `${hello}, ${ui.member}` : hello;
  $('#d-date').textContent = new Date().toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }) + (house?.name ? ' · ' + house.name : '');
  let out = inboxCard() + readyHtml() + shopCard();
  // zadania na dziś (moje i wspólne, z zaległymi)
  const t0 = today(), dueNow = (S.hh_tasks || []).filter(t => taskOpen(t) && t.due && t.due <= t0 && myTask(t)).sort((a, b) => String(a.due).localeCompare(b.due));
  const openN = (S.hh_tasks || []).filter(taskOpen).length;
  if (dueNow.length || openN) out += `<div class="dcard"><h3>${pic(['✅', '#2F6BD8'])}Twoje zadania na dziś <button class="btn sm" data-act="go" data-k="zadania">Wszystkie</button></h3>${dueNow.length ? `<div class="grp" style="box-shadow:none;margin:0 -16px">${dueNow.slice(0, 6).map(taskRow).join('')}</div>${dueNow.length > 6 ? `<div class="sub">i ${dueNow.length - 6} więcej</div>` : ''}` : '<div class="sub">Na dziś nic. Odpocznij.</div>'}</div>`;
  else out += `<div class="dcard"><h3>${pic(['🧹', '#2F6BD8'])}Obowiązki domowe <button class="btn sm" data-act="go" data-k="zadania">Zacznij</button></h3><div class="sub">Podziel obowiązki między domowników: sprzątanie, rachunki, rośliny. Gotowe listy dodasz jednym stuknięciem.</div></div>`;
  // obiad na dziś: z planu albo podpowiedź z zamrażarki
  const todayMeals = meals().filter(m => m.day === t0);
  if (todayMeals.length) out += `<div class="dcard"><h3>${pic(['🍽️', '#3F9B46'])}Dziś na obiad <button class="btn sm" data-act="go" data-k="plan">Plan</button></h3><div>${todayMeals.map(mealRow).join('')}</div></div>`;
  else if (S.freezer.length) { const f = [...S.freezer].sort((a, b) => (a.frozen_on || '').localeCompare(b.frozen_on || ''))[0];
    out += `<div class="dcard"><h3>${pic(['🍽️', '#3F9B46'])}Co dziś na obiad? <button class="btn sm" data-act="go" data-k="plan">Plan</button></h3><div class="row-i"><span>${esc(f.name)}<small>najstarsze w zamrażarce · ${f.portions} porcji</small></span><button class="btn sm pri" data-act="meal-quick" data-id="${esc(f.id)}">Dziś to</button></div></div>`; }
  // zapasy, które się kończą
  const low = stock().filter(s => s.low);
  if (low.length) out += `<div class="dcard"><h3>${pic(['📦', '#E0A100'])}Kończy się w domu <button class="btn sm" data-act="go" data-k="zapasy">Zapasy</button></h3><div class="sub">${low.slice(0, 8).map(s => esc(s.name)).join(', ')}${low.length > 8 ? ` i ${low.length - 8} więcej` : ''}${low.every(onListOpen) ? ' · wszystko na liście zakupów' : ''}</div></div>`;
  // zakupy
  const { rows, manual } = L.aggList(), left = rows.filter(g => !g.done).length + manual.filter(m => !m.done).length;
  let shop = '';
  if (left) { const { chosen } = L.pickPlan(L.plans(rows), ui.trip, ui.plan);
    shop = `<div class="row-i"><span>${left} ${left === 1 ? 'rzecz' : left < 5 ? 'rzeczy' : 'rzeczy'} do kupienia</span><b>${chosen.total ? zl(chosen.total) : ''}</b></div><div class="sub">${chosen.st.map(s => SN[s]).join(' + ')}${chosen.missing ? ` · ${chosen.missing} bez ceny` : ''}</div>`; }
  else shop = '<div class="sub">Lista jest pusta. Dopisz coś, a policzę, gdzie wyjdzie najtaniej.</div>';
  out += `<div class="dcard"><h3>${pic(['🛒', '#E08A1E'])}Zakupy <button class="btn sm" data-act="go" data-k="lista">Otwórz</button></h3>${shop}</div>`;
  // zamrażarka
  const fs = [...S.freezer].sort((a, b) => (a.frozen_on || '').localeCompare(b.frozen_on || ''));
  if (fs.length) {
    const lim = f => (S.recipes[f.recipe_id]?.freeze_months || 3) * 30, soon = fs.filter(f => daysSince(f.frozen_on) > lim(f) - 14);
    const totalP = fs.reduce((t, f) => t + (f.portions || 0), 0);
    out += `<div class="dcard"><h3>${pic(['❄️', '#2F9BD8'])}Zamrażarka <button class="btn sm" data-act="go" data-k="zamrazarka">Otwórz</button></h3><div class="sub">${num(totalP / 2, 0)} ${(n => n === 1 ? 'posiłek' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? 'posiłki' : 'posiłków')(Math.round(totalP / 2))} dla 2 osób w ${fs.length} pudełkach</div>${(soon.length ? soon : fs.slice(0, 2)).slice(0, 3).map(f => `<div class="row-i"><span>${esc(f.name)}<small>${soon.includes(f) ? 'zjedz wkrótce' : 'najstarsze'} · ${f.portions} porcji</small></span></div>`).join('')}</div>`;
  }
  // promocje
  const deals = weekDeals(4);
  if (deals.length) out += `<div class="dcard"><h3>${pic(['🏷️', '#D84A2B'])}Promocje tygodnia <button class="btn sm" data-act="go" data-k="ceny">Wszystkie</button></h3>${deals.map(x => `<div class="row-i wi">${itemPic(x.p.name, x.p)}<span>${esc(x.p.name)}<small><span class="store ${x.s}">${SN[x.s]}</span>${x.pr.until ? ' · do ' + dPL(x.pr.until) : ''}${x.list ? ' · masz na liście' : x.stock ? ' · z Waszych zapasów' : ''}</small></span><b>−${Math.round(x.off * 100)}% <span class="sub">${zl(x.pr.p)}</span></b></div>`).join('')}</div>`;
  // karteczki przypięte do ekranu Dziś
  out += board().filter(n => n.pinned).map(noteCard).join('');
  $('#dlist').innerHTML = out;
}
/* ---------- Więcej ---------- */
function renderMore() {
  const items = [
    ['zapasy', 'box', 'Zapasy domowe', (() => { const n = stock().length, l = stock().filter(s => s.low).length; return n ? `${n} ${n === 1 ? 'rzecz' : 'rzeczy'}${l ? ' · ' + l + ' kończy się' : ''}` : 'Co zawsze ma być w domu'; })()],
    ['tablica', 'pin', 'Tablica domu', board().length ? `${board().length} ${board().length === 1 ? 'karteczka' : board().length < 5 ? 'karteczki' : 'karteczek'}` : 'Wi‑Fi, telefony, liczniki'],
    ['wydatki', 'receipt', 'Wydatki i paragony', 'Skanowanie paragonów, wydatki w miesiącu'],
    ['ceny', 'tag', 'Ceny i promocje', 'Oferty z gazetek i Wasze ceny'],
    ['@push', 'bell', 'Powiadomienia', lsGet(pushKey(), null) ? 'Włączone na tym telefonie' : 'Zadania na dziś i obiad, raz dziennie'],
    ['@whoami', 'home', 'Dom i domownicy', `${house?.name || 'Twój dom'} · zaproszenia, lista domowników`],
    ['@look', 'palette', 'Wygląd', 'Motyw i kolory'],
    ['@news', 'spark', 'Ostatnie zmiany', (() => { const n = L.recentChanges(NEWS, newsNow()).length; return n ? `${n} ${n === 1 ? 'nowość' : n < 5 ? 'nowości' : 'nowości'} z ostatniego tygodnia` : 'Nowości z ostatniego tygodnia'; })()],
    ['@reicon', 'share', 'Ikona na ekranie', 'Dodaj aplikację od nowa bez utraty domu'],
    ['@feedback', 'chat', 'Zgłoś uwagę lub błąd', fbUnseen() ? `Nowa odpowiedź na Twoje zgłoszenie` : 'Coś nie działa albo masz pomysł? Napisz'],
    ...(ui.admin ? [['@fbadmin', 'chat', 'Zgłoszenia użytkowników', 'Tylko dla autora aplikacji']] : []),
    ['@share-app', 'share', 'Poleć aplikację', 'Wyślij link znajomym'],
  ];
  // trzy grupy zamiast jednej długiej kolumny: to, z czego korzysta się co tydzień, osobno od ustawień i pomocy
  const G = [['Dom', ['zapasy', 'tablica', 'wydatki', 'ceny']], ['Ustawienia', ['@whoami', '@push', '@look', '@reicon']], ['Pomoc', ['@news', '@feedback', '@fbadmin', '@share-app']]];
  const row = ([k, ic, t, sub]) => `<button class="mitem" ${k[0] === '@' ? `data-act="${k.slice(1)}"` : `data-act="go" data-k="${k}"`}>${icon(ic, MCOL[k])}<span><b>${t}</b><small>${esc(sub)}</small></span><i class="chev" aria-hidden="true">›</i></button>`;
  $('#mlist').innerHTML = G.map(([g, ks]) => { const xs = ks.map(k => items.find(x => x[0] === k)).filter(Boolean); return xs.length ? `<section class="mgrp" aria-label="${g}"><h4>${g}</h4><div class="mbox">${xs.map(row).join('')}</div></section>` : ''; }).join('');
}
/* ---------- ZADANIA DOMOWE ---------- */
const TGROUPS = [['zalegle', 'Zaległe'], ['dzis', 'Dziś'], ['jutro', 'Jutro'], ['tydzien', 'W tym tygodniu'], ['pozniej', 'Później'], ['bez', 'Bez terminu']];
const TEMPLATES = [
  { name: 'Sprzątanie', icon: 'clean', tasks: [['Odkurzanie', 'w:6'], ['Łazienka', 'w:6'], ['Pranie', 'w:3,7'], ['Wyniesienie śmieci', 'w:2,5'], ['Zmiana pościeli', 'd:14'], ['Mycie lodówki', 'm:1'], ['Mycie podłóg', 'w:6']] },
  { name: 'Rachunki', icon: 'bill', tasks: [['Czynsz', 'm:10'], ['Prąd', 'm:15'], ['Internet i telefon', 'm:20'], ['Gaz', 'm:25']] },
  { name: 'Dom i sprzęty', icon: 'home', tasks: [['Wymiana filtra wody', 'd:90'], ['Odkamienianie czajnika', 'd:30'], ['Czyszczenie pralki', 'd:60'], ['Odczyt liczników', 'm:28'], ['Przegląd kotła', 'd:365']] },
  { name: 'Rośliny', icon: 'leaf', tasks: [['Podlewanie kwiatów', 'w:1,4'], ['Nawożenie roślin', 'd:30']] },
];
const memberName = id => (S.hh_members || []).find(m => m.id === id)?.name || null;
const myTask = t => !t.assignee || t.assignee === house?.member_id;
const taskOpen = t => !t.done_at || t.repeat; // powtarzalne nigdy nie są „zrobione na zawsze”
const nOpen = (n, one, few, many) => `${n} ${n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? few : many}`;
const realList = () => ui.tlist && ui.tlist !== '__none' ? ui.tlist : ''; // „Bez listy” to filtr, nie lista
function tasksFor(filter, listId) {
  const t0 = today();
  return (S.hh_tasks || []).filter(t => (!listId || (listId === '__none' ? !t.list_id : t.list_id === listId)) && (
    filter === 'done' ? !!t.done_at && !t.repeat :
    !taskOpen(t) ? false :
    filter === 'moje' ? t.assignee === house?.member_id || !t.assignee :
    filter === 'zalegle' ? t.due && t.due < t0 : true));
}
function taskRow(t) {
  const who = memberName(t.assignee), g = L.dueGroup(t.due), list = (S.hh_task_lists || []).find(l => l.id === t.list_id);
  const bits = [];
  if (t.done_at && !t.repeat) bits.push(`zrobione ${dPL(String(t.done_at).slice(0, 10))}${t.done_by ? ' · ' + esc(t.done_by) : ''}`);
  else if (t.due) bits.push(`<span class="${g === 'zalegle' ? 'late' : g === 'dzis' ? 'now' : ''}">${L.dueLabel(t.due)}</span>`);
  if (t.repeat) bits.push(esc(L.repeatLabel(t.repeat)) + (t.rotate ? ' · na zmianę' : ''));
  if (who) bits.push(`<span class="who"><span class="face" style="background:${colorOf(who)}">${esc(who[0].toUpperCase())}</span>${esc(who)}</span>`);
  if (list && ui.tlist !== list.id) bits.push(esc(list.name));
  const done = !!t.done_at && !t.repeat;
  const tint = who && !done ? personColor(who) : null; // odcień osoby; wspólne i zrobione zostają neutralne
  return `<div class="task ${done ? 'done' : ''}${tint ? ' tint' : ''}"${tint ? ` style="--pc:${tint}"` : ''}><button class="ck ${done ? 'on' : ''}" data-act="task-tick" data-id="${esc(t.id)}" aria-label="${done ? 'Przywróć' : 'Zrobione'}">${done ? CHECK : ''}</button><button class="nm" data-act="task-edit" data-id="${esc(t.id)}"><b>${esc(t.title)}</b>${bits.length ? `<small>${bits.join(' · ')}</small>` : ''}</button>${pic([taskPic(t.title, list?.name), tint || '#8A8F9C'])}</div>`;
}
function renderTasks() {
  const lists = [...(S.hh_task_lists || [])].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name, 'pl'));
  if (ui.tlist && ui.tlist !== '__none' && !lists.some(l => l.id === ui.tlist)) ui.tlist = null;
  const all = (S.hh_tasks || []).filter(taskOpen), t0 = today();
  const late = all.filter(t => t.due && t.due < t0).length, mine = all.filter(t => t.assignee === house?.member_id && t.due && t.due <= t0).length;
  $('#tsub').textContent = all.length ? `${nOpen(all.length, 'otwarte', 'otwarte', 'otwartych')}${late ? ` · ${nOpen(late, 'zaległe', 'zaległe', 'zaległych')}` : ''}${mine ? ` · ${mine} Twoich na dziś` : ''}` : 'Obowiązki domowe całego domu';
  // „Moje” = przypisane do mnie i wspólne (bez osoby)
  const F = [['moje', 'Moje', 'Moje i wspólne'], ['wszystkie', 'Wszystkie', 'Wszystkie'], ['zalegle', 'Zaległe', 'Zaległe'], ['done', 'Zrobione', 'Zrobione']];
  $('#tfilters').innerHTML = F.map(([k, n, l]) => `<button class="chip" data-act="tfilter" data-k="${k}" aria-pressed="${ui.tfilter === k}" aria-label="${l}">${n}</button>`).join('');
  // listy: bez wybranej – kafelki list (menu); w liście – wyraźny powrót do wszystkich list
  const cur = ui.tlist === '__none' ? { id: '__none', name: 'Bez listy' } : lists.find(l => l.id === ui.tlist);
  // otwarta lista: nagłówek ekranu staje się nagłówkiem listy („‹ Listy”, nazwa, licznik, Edytuj)
  syncDock(); $('#t-back').hidden = !cur; $('#t-h1').textContent = cur ? cur.name : 'Zadania';
  const te = $('#t-edit'); te.hidden = !cur || cur.id === '__none'; if (cur) te.dataset.id = cur.id;
  if (cur) {
    const open = all.filter(t => cur.id === '__none' ? !t.list_id : t.list_id === cur.id), lateN = open.filter(t => t.due && t.due < t0).length;
    $('#tsub').textContent = `${nOpen(open.length, 'otwarte', 'otwarte', 'otwartych')}${lateN ? ` · ${nOpen(lateN, 'zaległe', 'zaległe', 'zaległych')}` : ''}`;
    $('#tlists').innerHTML = '';
  } else {
    const card = (k, name, xs) => { const lateN = xs.filter(t => t.due && t.due < t0).length; return `<button class="tlcard" data-act="tlist" data-k="${esc(k)}">${pic([k === '__none' ? '📌' : taskPic(name), '#2F6BD8'])}<b>${esc(name)}</b><small>${nOpen(xs.length, 'otwarte', 'otwarte', 'otwartych')}${lateN ? ` · <span class="late">${nOpen(lateN, 'zaległe', 'zaległe', 'zaległych')}</span>` : ''}</small></button>`; };
    $('#tlists').innerHTML = lists.length ? `<div class="tlcards">${lists.map(l => card(l.id, l.name, all.filter(t => t.list_id === l.id))).join('')}${all.some(t => !t.list_id) ? card('__none', 'Bez listy', all.filter(t => !t.list_id)) : ''}<button class="tlcard add" data-act="tlist-new"><b>+ Lista</b><small>nowa albo gotowa</small></button></div>` : `<button class="chip soft" data-act="tlist-new">+ Lista</button>`;
  }
  const box = $('#tlist');
  if (!(S.hh_tasks || []).length && !ui.tlist) {
    box.innerHTML = `<div class="empty"><h3>Zacznij od gotowej listy</h3><div>Wybierz listę z typowymi obowiązkami (terminy i powtarzanie da się potem zmienić) albo wklej notatkę z obowiązkami, np. z Notatek na iPhonie.</div><div class="tpl">${TEMPLATES.map((tp, i) => `<button class="btn" data-act="tpl" data-i="${i}">${esc(tp.name)} <span class="sub">· ${tp.tasks.length} zadań</span></button>`).join('')}<button class="btn pri" data-act="task-paste">Wklej notatkę</button></div></div>`;
    return;
  }
  const xs = tasksFor(ui.tfilter, ui.tlist);
  if (ui.tlist && ui.tfilter !== 'done' && !(S.hh_tasks || []).some(t => taskOpen(t) && (ui.tlist === '__none' ? !t.list_id : t.list_id === ui.tlist))) {
    box.innerHTML = `<div class="empty"><h3>Pusta lista</h3><div>Dodaj pierwsze zadanie albo wklej notatkę z obowiązkami.</div><div class="row" style="justify-content:center;margin-top:12px"><button class="btn pri" data-act="task-quick">Dodaj zadanie</button><button class="btn" data-act="task-paste">Wklej notatkę</button></div></div>`;
    return;
  }
  let h = '';
  if (ui.tfilter === 'done') {
    const since = new Date(Date.now() - 30 * 864e5).toISOString(), score = {};
    for (const l of (S.hh_task_log || [])) if (l.created_at >= since && l.member) score[l.member] = (score[l.member] || 0) + 1;
    const sc = Object.entries(score).sort((a, b) => b[1] - a[1]);
    if (sc.length) h += `<div class="dcard"><h3>Ostatnie 30 dni</h3><div class="score">${sc.map(([n, c]) => `<span>${esc(n)}: ${c}</span>`).join('')}</div></div>`;
    const recent = [...(S.hh_task_log || [])].sort((a, b) => String(b.created_at).localeCompare(a.created_at)).slice(0, 30);
    h += xs.length ? `<div class="grp"><div class="grp-h"><h3>Jednorazowe zrobione</h3></div>${xs.sort((a, b) => String(b.done_at).localeCompare(a.done_at)).map(taskRow).join('')}</div>` : '';
    if (recent.length) h += `<div class="grp"><div class="grp-h"><h3>Historia</h3></div>${recent.map(l => `<div class="task"><span class="ck on">${CHECK}</span><span class="nm"><b>${esc(l.title)}</b><small>${dPL(String(l.created_at).slice(0, 10))} · ${esc(l.member || '')}</small></span><span></span></div>`).join('')}</div>`;
    box.innerHTML = h || `<div class="empty"><h3>Nic jeszcze nie zrobiono</h3></div>`; return;
  }
  for (const [g, name] of TGROUPS) {
    const gs = xs.filter(t => L.dueGroup(t.due) === g).sort((a, b) => String(a.due).localeCompare(String(b.due)) || a.position - b.position || a.title.localeCompare(b.title, 'pl'));
    if (gs.length) h += `<div class="grp"><div class="grp-h"><h3>${name}</h3><span class="cnt">${gs.length}</span></div>${gs.map(taskRow).join('')}</div>`;
  }
  h = (h || `<div class="empty"><h3>Wszystko zrobione</h3><div>${ui.tfilter === 'moje' ? 'Nie masz nic na głowie. ' : ''}Nowe zadanie dodasz przyciskiem + na dole ekranu.</div></div>`)
    + `<button class="addrow solo" data-act="task-quick"><b>+</b>Dodaj zadanie</button><div class="row" style="justify-content:center"><button class="btn sm ghost" data-act="task-paste">Wklej notatkę z obowiązkami</button></div>`;
  box.innerHTML = h;
}
function renderTaskBadge() {
  const t0 = today(), n = (S.hh_tasks || []).filter(t => taskOpen(t) && t.due && t.due <= t0 && myTask(t)).length;
  const b = $('#tbadge'); if (b) { b.hidden = !n; b.textContent = n; }
}
// odhaczenie: jednorazowe → zrobione; powtarzalne → następny termin (i następna osoba, jeśli „na zmianę”)
function tickTask(id) {
  const t = (S.hh_tasks || []).find(x => x.id === id); if (!t) return;
  const now = new Date().toISOString(), ops = [];
  if (t.done_at && !t.repeat) { write({ t: 'hh_tasks', kind: 'update', match: { id }, values: { done_at: null, done_by: null, updated_at: now } }, 'Przywrócono'); return; }
  ops.push({ t: 'hh_task_log', kind: 'insert', rows: [{ id: newId(), task_id: t.id, title: t.title, member: ui.member || null, member_id: house?.member_id || null }] });
  let msg = 'Zrobione';
  if (t.repeat) {
    // co N dni liczymy od wykonania; dni tygodnia i miesiąca: zrobione przed terminem przesuwa na kolejny termin po nim
    const base = /^[wm]:/.test(t.repeat) && t.due && t.due > today() ? t.due : today();
    const due = L.nextDue(t.repeat, base), values = { due, updated_at: now };
    if (t.rotate) { const ms = (S.hh_members || []); if (ms.length > 1) { const i = ms.findIndex(m => m.id === t.assignee); values.assignee = ms[(i + 1) % ms.length].id; } }
    ops.push({ t: 'hh_tasks', kind: 'update', match: { id }, values });
    msg = `Zrobione · następnym razem ${L.dueLabel(due)}${values.assignee ? ' · ' + memberName(values.assignee) : ''}`;
  } else ops.push({ t: 'hh_tasks', kind: 'update', match: { id }, values: { done_at: now, done_by: ui.member || null, updated_at: now } });
  write(ops, msg);
}
function taskSheet() {
  const st = ui.sheet, t = st.id ? (S.hh_tasks || []).find(x => x.id === st.id) : null;
  const f = st.f ??= t ? { title: t.title, notes: t.notes || '', list_id: t.list_id || '', assignee: t.assignee || '', due: t.due || '', repeat: t.repeat || '', rotate: !!t.rotate } : { title: st.q || '', notes: '', list_id: realList(), assignee: '', due: today(), repeat: '', rotate: false };
  const lists = S.hh_task_lists || [], ms = S.hh_members || [];
  const kind = /^w:/.test(f.repeat) ? 'w' : /^m:/.test(f.repeat) ? 'm' : /^d:(\d+)$/.test(f.repeat) ? ({ 1: 'd1', 14: 'd14' }[f.repeat.slice(2)] || 'dn') : '';
  const wdays = /^w:/.test(f.repeat) ? f.repeat.slice(2).split(',').map(Number) : [];
  return `<div class="sheet-head"><div><h2>${t ? 'Zadanie' : 'Nowe zadanie'}</h2></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-taskedit" class="sec" style="gap:12px" novalidate>
    <div class="field"><label for="te-title">Co trzeba zrobić</label><input class="input" id="te-title" maxlength="200" value="${esc(f.title)}" required></div>
    <div class="field"><label for="te-assignee">Kto</label><select class="input" id="te-assignee"><option value="">Ktokolwiek</option>${ms.map(m => `<option value="${esc(m.id)}" ${f.assignee === m.id ? 'selected' : ''}>${esc(m.name)}${m.id === house?.member_id ? ' (Ty)' : ''}</option>`).join('')}</select></div>
    <div class="field"><label for="te-due">Termin</label><input class="input" id="te-due" type="date" value="${esc(f.due)}"></div>
    <div class="field"><label for="te-repeat">Powtarzanie</label><select class="input" id="te-repeat">
      ${[['', 'Nie powtarzaj'], ['d1', 'Codziennie'], ['w', 'Co tydzień, w wybrane dni'], ['d14', 'Co 2 tygodnie'], ['m', 'Co miesiąc'], ['dn', 'Co kilka dni…']].map(([k, n]) => `<option value="${k}" ${kind === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
    ${kind === 'w' ? `<div class="dows">${['pn', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'].map((n, i) => `<button type="button" class="chip" data-act="te-dow" data-k="${i + 1}" aria-pressed="${wdays.includes(i + 1)}">${n}</button>`).join('')}</div>` : ''}
    ${kind === 'dn' ? `<div class="field"><label for="te-n">Co ile dni</label><input class="input" id="te-n" type="number" min="1" max="999" value="${esc(f.repeat.slice(2) || '30')}"></div>` : ''}
    ${kind === 'm' ? `<div class="sub">Co miesiąc, ${esc(f.repeat.slice(2) || String(+(f.due || today()).slice(8, 10)))}. dnia (od daty terminu).</div>` : ''}
    ${kind && ms.length > 1 ? `<label class="row" style="gap:10px;align-items:center"><input type="checkbox" id="te-rotate" ${f.rotate ? 'checked' : ''} style="width:22px;height:22px"> Na zmianę: po każdym wykonaniu zadanie przechodzi na kolejnego domownika</label>` : ''}
    <div class="field"><label for="te-list">Lista</label><select class="input" id="te-list"><option value="">Bez listy</option>${lists.map(l => `<option value="${esc(l.id)}" ${f.list_id === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
    <div class="field"><label for="te-notes">Notatka</label><textarea class="input" id="te-notes" maxlength="1000" style="min-height:70px">${esc(f.notes)}</textarea></div>
    <div class="row"><button class="btn pri" type="submit">${t ? 'Zapisz' : 'Dodaj zadanie'}</button>${t ? `<button type="button" class="btn ghost danger" data-act="task-del" data-id="${esc(t.id)}">Usuń</button>` : ''}</div>
  </form>`;
}
function readTaskForm() {
  const f = ui.sheet.f, g = id => $(id);
  f.title = g('#te-title').value; f.notes = g('#te-notes').value; f.assignee = g('#te-assignee').value; f.due = g('#te-due').value; f.list_id = g('#te-list').value;
  f.rotate = !!g('#te-rotate')?.checked;
  const kind = g('#te-repeat').value;
  if (!kind) f.repeat = '';
  else if (kind === 'd1') f.repeat = 'd:1';
  else if (kind === 'd14') f.repeat = 'd:14';
  else if (kind === 'dn') f.repeat = 'd:' + Math.min(999, Math.max(1, +(g('#te-n')?.value) || 30));
  else if (kind === 'm') f.repeat = 'm:' + (/^m:/.test(f.repeat) ? f.repeat.slice(2) : String(+(f.due || today()).slice(8, 10)));
  else if (kind === 'w') { if (!/^w:/.test(f.repeat)) f.repeat = 'w:' + (((new Date((f.due || today()) + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1); }
}
const cleanT = (s, n) => String(s || '').replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
function saveTask() {
  readTaskForm(); const st = ui.sheet, f = st.f, title = cleanT(f.title, 200);
  if (!title) return toast('Wpisz, co trzeba zrobić.');
  const repeat = f.repeat && /^(d:[1-9]\d{0,2}|w:[1-7](,[1-7]){0,6}|m:([1-9]|[12]\d|3[01]))$/.test(f.repeat) ? f.repeat : null;
  const v = { title, notes: cleanT(f.notes, 1000) || null, assignee: f.assignee || null, due: f.due || (repeat ? today() : null), repeat, rotate: !!(repeat && f.rotate), list_id: f.list_id || null, updated_at: new Date().toISOString() };
  if (st.id) write({ t: 'hh_tasks', kind: 'update', match: { id: st.id }, values: v }, 'Zapisano');
  else write({ t: 'hh_tasks', kind: 'insert', rows: [{ id: newId(), ...v, done_at: null, done_by: null, position: 0, created_by: ui.member || null }] }, 'Dodano zadanie');
  closeSheet();
}
function tlistEditSheet() {
  const st = ui.sheet, l = (S.hh_task_lists || []).find(x => x.id === st.id); if (!l) return '';
  const n = (S.hh_tasks || []).filter(t => t.list_id === l.id && taskOpen(t)).length;
  return `<div class="sheet-head"><div><h2>Lista „${esc(l.name)}”</h2></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-tlistedit" class="sec" style="gap:12px"><div class="field"><label for="tle-name">Nazwa</label><input class="input" id="tle-name" maxlength="60" value="${esc(l.name)}" autocomplete="off"></div><button class="btn pri" type="submit">Zapisz</button></form>
  <div class="sec">${st.confirmDel ? `<div class="sub">Usunąć listę? ${n ? `${nOpen(n, 'zadanie zostanie', 'zadania zostaną', 'zadań zostanie')} bez listy.` : ''}</div><div class="row"><button class="btn danger" data-act="tlist-del" data-id="${esc(l.id)}">Tak, usuń listę</button><button class="btn ghost" data-act="tlist-edit" data-id="${esc(l.id)}">Anuluj</button></div>` : `<button class="btn ghost danger" data-act="tlist-askdel">Usuń listę</button>`}</div>`;
}
function tlistSheet() {
  const lists = S.hh_task_lists || [];
  return `<div class="sheet-head"><div><h2>Listy zadań</h2></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-tlist" class="row" style="flex-wrap:nowrap"><input class="input" id="tl-name" maxlength="60" placeholder="Nowa lista, np. Ogród, Auto" autocomplete="off"><button class="btn pri" type="submit">Dodaj</button></form>
  ${lists.length ? `<div class="sec"><h4>Wasze listy</h4><div class="grp">${lists.map(l => `<div class="item"><span></span><div class="nm"><b>${esc(l.name)}</b><small>${nOpen((S.hh_tasks || []).filter(t => t.list_id === l.id && taskOpen(t)).length, 'otwarte', 'otwarte', 'otwartych')}</small></div><div class="pr"><button class="btn sm ghost" data-act="tlist-del" data-id="${esc(l.id)}">Usuń</button></div></div>`).join('')}</div></div>` : ''}
  <div class="sec"><h4>Gotowe listy</h4><div class="tpl">${TEMPLATES.map((tp, i) => `<button class="btn" data-act="tpl" data-i="${i}">${esc(tp.name)} <span class="sub">· ${tp.tasks.map(x => x[0]).slice(0, 3).join(', ')}…</span></button>`).join('')}</div></div>`;
}
function pasteSheet() {
  const st = ui.sheet, items = L.parseNote(st.text || ''), lists = S.hh_task_lists || [];
  return `<div class="sheet-head"><div><h2>Wklej notatkę</h2><div class="sub" style="margin-top:4px">Skopiuj notatkę z obowiązkami (np. z Notatek na iPhonie) i wklej tutaj. Każda linia stanie się zadaniem, a odhaczone pozycje trafią do zrobionych.</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-paste" class="sec" style="gap:12px">
    <textarea class="input" id="pa-text" placeholder="Odkurzanie&#10;Wynieść śmieci&#10;Zapłacić za prąd">${esc(st.text || '')}</textarea>
    <div class="field"><label for="pa-list">Do listy</label><select class="input" id="pa-list"><option value="__new">Nowa lista z pierwszej linii</option><option value="" ${realList() ? '' : 'selected'}>Bez listy</option>${lists.map(l => `<option value="${esc(l.id)}" ${ui.tlist === l.id ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select></div>
    <div class="sub" id="pa-count">${items.length ? `${nOpen(items.length, "pozycja", "pozycje", "pozycji")}` : 'Wklej tekst powyżej'}</div>
    <button class="btn pri" type="submit">Utwórz zadania</button>
  </form>`;
}
function savePaste() {
  let items = L.parseNote($('#pa-text').value); const sel = $('#pa-list').value; if (!items.length) return toast('Wklej najpierw notatkę.');
  const ops = []; let list = sel || null;
  if (sel === '__new') { const name = cleanT(items[0].title, 60); items = items.slice(1); list = newId(); ops.push({ t: 'hh_task_lists', kind: 'insert', rows: [{ id: list, name, icon: null, position: (S.hh_task_lists || []).length }] }); }
  if (!items.length) return toast('Notatka ma tylko tytuł – dopisz pod nim obowiązki.');
  const now = new Date().toISOString();
  ops.push({ t: 'hh_tasks', kind: 'insert', rows: items.slice(0, 200).map((x, i) => ({ id: newId(), list_id: list, title: x.title, notes: null, assignee: null, rotate: false, due: null, repeat: null, done_at: x.done ? now : null, done_by: x.done ? ui.member || null : null, position: i, created_by: ui.member || null, updated_at: now })) });
  write(ops, `Dodano ${nOpen(items.length, "zadanie", "zadania", "zadań")}`); if (list && sel === '__new') ui.tlist = list; closeSheet();
}
function addTemplate(i) {
  const tp = TEMPLATES[i]; if (!tp) return; const list = newId(), now = new Date().toISOString(), t0 = today();
  write([{ t: 'hh_task_lists', kind: 'insert', rows: [{ id: list, name: tp.name, icon: tp.icon, position: (S.hh_task_lists || []).length }] },
    { t: 'hh_tasks', kind: 'insert', rows: tp.tasks.map(([title, repeat], j) => ({ id: newId(), list_id: list, title, notes: null, assignee: null, rotate: false, due: L.nextDue(repeat, addDaysIso(t0, -1)), repeat, done_at: null, done_by: null, position: j, created_by: ui.member || null, updated_at: now })) }], `Dodano listę „${tp.name}”`);
}
const addDaysIso = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function renderBadge() {
  renderTaskBadge();
  const { rows, manual } = L.aggList(), left = rows.filter(g => !g.done).length + manual.filter(m => !m.done).length;
  const b = $('#lbadge'); b.hidden = !left; b.textContent = left;
}
/* lista wg kategorii (kolejność jak w sklepie): pozycje z ceną pokazują sklep z wybranego planu, dopisane ręcznie – kategorię z paragonów albo z nazwy */
// kolorowe kółko z obrazkiem: od razu widać, co to za rzecz (sam obrazek jest ozdobą, więc czytnik ekranu go pomija)
const pic = ([e, c], cls = '') => `<span class="em${cls ? ' ' + cls : ''}" style="--kc:${c}" aria-hidden="true">${e}</span>`;
const itemPic = (name, p) => pic(productPic(name, catOfItem(name, p)));
const LIST_CATS = ['Warzywa i owoce', 'Pieczywo', 'Mięso i ryby', 'Nabiał', 'Mrożonki', 'Spiżarnia', 'Napoje', 'Słodycze i przekąski', 'Alkohol', 'Chemia i higiena', 'Dziecko i zwierzęta', 'Dom', 'Inne'];
const catOfItem = (name, p) => p ? RC.categoryOf(name, p) : (receiptDict().get(fold(name))?.category || RC.categoryOf(name));
// promocja od kilku sztuk, a na liście jest mniej: podpowiedź, ile wziąć
const needHtml = (p, pr) => pr?.need ? ` · <span style="color:var(--promo);font-weight:700">od ${pr.need} ${p.loose ? 'kg' : 'szt.'} po ${zs(pr.offer)} zł</span>` : '';
function listByCategory(rows, manual, chosen) {
  const groups = {};
  for (const g of rows) (groups[catOfItem(g.p.name, g.p)] ??= []).push({ g });
  for (const m of manual) (groups[catOfItem(m.name || S.products[m.product_id]?.name || '', null)] ??= []).push({ m });
  let h = '';
  for (const c of LIST_CATS) {
    const xs = groups[c]; if (!xs) continue;
    xs.sort((a, b) => String(a.g?.p.name || a.m.name).localeCompare(String(b.g?.p.name || b.m.name), 'pl'));
    h += `<div class="grp"><div class="grp-h"><h3>${pic(PIC_CATS[c] || PIC_CATS.Inne)}${esc(c)}</h3><span class="sub">${xs.filter(x => !(x.g || x.m).done).length} do kupienia</span></div>${xs.map(({ g, m }) => {
      if (m) { const r = receiptDict().get(fold(m.name)); return `<div class="item wi ${m.done ? 'done' : ''}"${goneAt(m)}><button class="ck ${m.done ? 'on' : ''}" data-act="tick-m" data-id="${esc(m.id)}" aria-label="Kupione">${m.done ? CHECK : ''}</button>${itemPic(m.name || S.products[m.product_id]?.name || '', null)}<div class="nm" data-act="item-edit-m" data-id="${esc(m.id)}" role="button" tabindex="0" title="Zmień"><b>${esc(m.name || S.products[m.product_id]?.name || '?')}</b><small>${r ? `ostatnio ${zl(r.price)} · <span class="store ${esc(r.store)}">${esc(r.storeName)}</span>` : 'bez ceny'}${m.member && m.member !== ui.member ? ' · ' + esc(m.member) : ''}</small></div><div class="pr"><button class="btn sm ghost" data-act="del-item" data-id="${esc(m.id)}" aria-label="Usuń">✕</button></div></div>`; }
      const a = chosen.assign[g.pid], pr = a ? L.priceAt(g.p, a.s, g.q) : null;
      return `<div class="item wi ${g.done ? 'done' : ''}"${goneAt(g)}><button class="ck ${g.done ? 'on' : ''}" data-act="tick" data-on="${g.done ? 1 : ''}" data-pid="${esc(g.pid)}" aria-label="Kupione">${g.done ? CHECK : ''}</button>${itemPic(g.p.name, g.p)}<div class="nm" data-act="item-edit" data-pid="${esc(g.pid)}" role="button" tabindex="0" title="Zmień ilość"><b>${esc(g.p.name)}</b><small>${buyText(g.p, g.q)}${a ? ` · <span class="store ${a.s}">${SN[a.s]}</span>` : ' · bez ceny'}${pr?.promo ? ` · <span style="color:var(--promo);font-weight:700">promocja</span>` : ''}${needHtml(g.p, pr)}</small></div><div class="pr">${a ? `<span>${zs(a.c)}</span>` : ''}${g.docs.some(x => !x.recipe_id) ? `<span class="own"><button class="round sm" data-act="own-dec" data-pid="${esc(g.pid)}" aria-label="Mniej: ${esc(g.p.name)}">−</button><button class="round sm" data-act="own-inc" data-pid="${esc(g.pid)}" aria-label="Więcej: ${esc(g.p.name)}">+</button></span>` : ''}</div></div>`;
    }).join('')}</div>`;
  }
  return h;
}
/* słownik z paragonów domu: ostatnia cena, sklep i kategoria każdej kupowanej pozycji (bez produktów z katalogu) */
let rdCache = null, rdKey = '';
function receiptDict() {
  const key = S.receipt_items.length + '|' + S.receipts.length; if (rdCache && rdKey === key) return rdCache;
  const recs = new Map(S.receipts.map(r => [r.id, r])), out = new Map();
  for (const i of S.receipt_items) {
    const r = recs.get(i.receipt_id); if (!r || !i.name || i.product_id) continue;
    const k = fold(i.name.trim()); if (k.length < 2) continue;
    const price = +i.qty > 0 ? +i.total / +i.qty : +i.total, prev = out.get(k);
    if (!prev || String(r.bought_on) >= prev.date) out.set(k, { name: i.name.trim(), category: i.category || RC.categoryOf(i.name), price, store: r.store, storeName: r.store_name, date: String(r.bought_on), n: (prev?.n || 0) + 1 });
    else prev.n++;
  }
  rdKey = key; return rdCache = out;
}
const viewChips = () => `<div class="chips" role="group" aria-label="Układ listy"><button class="chip" data-act="list-view" data-k="sklep" aria-pressed="${ui.listView !== 'kat'}">Wg sklepów</button><button class="chip" data-act="list-view" data-k="kat" aria-pressed="${ui.listView === 'kat'}">Wg kategorii</button></div>`;
function renderList() {
  const box = $('#llist'), all = L.aggList();
  renderBadge();
  if (!S.list_items.length) { box.innerHTML = `<div class="empty"><h3>Lista jest pusta</h3><div>Dopisz, czego brakuje, albo otwórz przepis i dodaj składniki. Policzę, gdzie wyjdzie najtaniej.</div><div class="row" style="justify-content:center"><button class="btn pri" data-act="list-quick">Dopisz rzecz</button><button class="btn" data-tab="przepisy">Wybierz danie</button></div></div>` + recentsHtml(16); return; }
  // odhaczone znika z listy (przez chwilę jeszcze je widać) i trafia do zwiniętej sekcji „Kupione” na dole
  const show = x => !x.done || going(x), rows = all.rows.filter(show), pantry = all.pantry.filter(show), manual = all.manual.filter(show);
  const bought = [...all.rows, ...all.pantry, ...all.manual].filter(x => !show(x));
  const batches = {}; S.list_items.forEach(x => { if (x.batch && !x.done && !batches[x.batch]) batches[x.batch] = { name: x.recipe_name, n: x.servings }; });
  let h = openItems() ? shopLine() : ''; const manual0 = manual.length;
  if (Object.keys(batches).length) h += `<div class="sec"><h4>Na liście</h4><div class="batches">${Object.entries(batches).map(([k, v]) => `<span class="batch">${esc(v.name)} · ${v.n} porc.<button data-act="del-batch" data-k="${esc(k)}" aria-label="Usuń z listy">✕</button></span>`).join('')}</div></div>`;
  if (rows.length) {
    const ps = L.plans(rows), { rec, chosen } = L.pickPlan(ps, ui.trip, ui.plan);
    const singles = ps.filter(p => p.st.length === 1), worst = Math.max(0, ...singles.filter(p => !p.missing).map(p => p.total));
    const shown = [rec, ...singles.sort((a, b) => a.missing - b.missing || a.total - b.total), ...ps.filter(p => p.st.length > 1 && p !== rec).sort((a, b) => a.total - b.total).slice(0, 2)].filter((p, i, a) => a.indexOf(p) === i);
    // porównanie sklepów domyślnie zwinięte do jednej linii: lista zakupów zaczyna się na pierwszym ekranie
    const save = worst && !chosen.missing && worst - chosen.total > 0.5 ? worst - chosen.total : 0;
    if (!ui.planOpen) h += `<button class="plan plan-min" data-act="plan-toggle" aria-expanded="false"><span class="pm-t"><b>Najtaniej: ${chosen.st.map(s => `<span class="store ${s}">${SN[s]}</span>`).join(' + ')} · <span class="num">${zl(chosen.total)}</span></b><small>${nOpen(chosen.todo, 'pozycja', 'pozycje', 'pozycji')}${chosen.missing ? ` · ${chosen.missing} bez ceny` : ''}${save ? ` · oszczędzasz ${zl(save)}` : ''}</small></span><span class="pm-c" aria-hidden="true">›</span></button>`;
    else h += `<div class="plan"><div class="sec" style="gap:4px"><div class="row" style="justify-content:space-between;align-items:center"><h4>Gdzie kupić najtaniej</h4><button class="btn sm" data-act="plan-toggle" aria-expanded="true">Zwiń</button></div>
      <div class="row" style="justify-content:space-between;align-items:baseline"><span class="big num">${zl(chosen.total)}</span><span>${chosen.st.map(s => `<span class="store ${s}">${SN[s]}</span>`).join(' + ')}</span></div>
      <div class="sub">${nOpen(chosen.todo, 'pozycja', 'pozycje', 'pozycji')} do kupienia${chosen.missing ? ` · ${chosen.missing} bez ceny` : ''}${worst && !chosen.missing && worst - chosen.total > 0.5 ? ` · oszczędzasz ${zl(worst - chosen.total)} wobec najdroższego sklepu` : ''}</div></div>
      <div class="opts">${shown.map(p => `<button class="opt" data-act="plan" data-k="${p.key}" aria-pressed="${p === chosen}"><span>${p.st.map(s => `<span class="store ${s}">${SN[s]}</span>`).join(' + ')}${p === rec ? ' <span class="pill want">polecam</span>' : ''}<span class="d">${p.missing ? ` · brak ${p.missing} cen` : ''}</span></span><b class="num" style="font-family:var(--f-mono)">${zs(p.total)}</b></button>`).join('')}</div>
      <div class="sub">Dodatkowy sklep polecam, gdy oszczędza co najmniej <button class="btn sm" data-act="trip" style="padding:2px 9px">${ui.trip} zł</button></div></div>`;
    if (ui.listView === 'kat') { h += viewChips() + listByCategory(rows, manual, chosen); manual.length = 0; } else h += viewChips();
    const groups = {}; if (ui.listView !== 'kat') for (const g of rows) { const a = chosen.assign[g.pid]; (groups[a ? a.s : 'none'] ??= []).push(g); }
    for (const s of [...chosen.st, 'none']) {
      const gs = groups[s]; if (!gs) continue; gs.sort((a, b) => a.p.name.localeCompare(b.p.name, 'pl')); // odhaczona znika ze swojego miejsca, bez przeskakiwania
      const sub = gs.filter(g => !g.done).reduce((t, g) => t + (chosen.assign[g.pid]?.c || 0), 0);
      h += `<div class="grp"><div class="grp-h"><h3 class="${s !== 'none' ? 'store ' + s : ''}">${s === 'none' ? 'Bez ceny' : SN[s]}</h3>${s !== 'none' ? `<span class="num" style="font-family:var(--f-mono)">${zs(sub)} zł</span>` : ''}</div>${gs.map(g => {
        const a = chosen.assign[g.pid], pr = a ? L.priceAt(g.p, a.s, g.q) : null;
        return `<div class="item wi ${g.done ? 'done' : ''}"${goneAt(g)}><button class="ck ${g.done ? 'on' : ''}" data-act="tick" data-on="${g.done ? 1 : ''}" data-pid="${esc(g.pid)}" aria-label="Kupione">${g.done ? CHECK : ''}</button>${itemPic(g.p.name, g.p)}<div class="nm" data-act="item-edit" data-pid="${esc(g.pid)}" role="button" tabindex="0" title="Zmień ilość"><b>${esc(g.p.name)}</b><small>${buyText(g.p, g.q)}${pr?.promo ? ` · <span style="color:var(--promo);font-weight:700">promocja${pr.until ? ' do ' + dPL(pr.until) : ''}</span>` : ''}${needHtml(g.p, pr)}${pr?.note && !pr.need ? ' · ' + esc(pr.note) : ''}</small><small>${esc([...g.srcs].join(', '))}</small></div><div class="pr">${a ? `<span>${zs(a.c)}</span>` : ''}${g.docs.some(x => !x.recipe_id) ? `<span class="own"><button class="round sm" data-act="own-dec" data-pid="${esc(g.pid)}" aria-label="Mniej: ${esc(g.p.name)}">−</button><button class="round sm" data-act="own-inc" data-pid="${esc(g.pid)}" aria-label="Więcej: ${esc(g.p.name)}">+</button></span>` : ''}</div></div>`;
      }).join('')}</div>`;
    }
  }
  if (!rows.length && manual.length) { h += viewChips(); if (ui.listView === 'kat') { h += listByCategory([], manual, { assign: {} }); manual.length = 0; } }
  if (manual.length) h += `<div class="grp"><div class="grp-h"><h3>${pic(PIC_CATS.Inne)}Inne</h3></div>${manual.map(m => `<div class="item wi ${m.done ? 'done' : ''}"${goneAt(m)}><button class="ck ${m.done ? 'on' : ''}" data-act="tick-m" data-id="${esc(m.id)}" aria-label="Kupione">${m.done ? CHECK : ''}</button>${itemPic(m.name || S.products[m.product_id]?.name || '', null)}<div class="nm" data-act="item-edit-m" data-id="${esc(m.id)}" role="button" tabindex="0" title="Zmień"><b>${esc(m.name || S.products[m.product_id]?.name || '?')}</b>${m.member && m.member !== ui.member ? `<small>dopisał(a): ${esc(m.member)}</small>` : ''}</div><div class="pr"><button class="btn sm ghost" data-act="del-item" data-id="${esc(m.id)}" aria-label="Usuń">✕</button></div></div>`).join('')}</div>`;
  if (pantry.length) h += `<div class="grp"><div class="grp-h"><h3>${pic(['🔎', '#6B7A8F'])}Sprawdź w domu</h3><span class="sub">przyprawy i zapasy</span></div>${pantry.map(g => `<div class="item wi ${g.done ? 'done' : ''}"${goneAt(g)}><button class="ck ${g.done ? 'on' : ''}" data-act="tick" data-on="${g.done ? 1 : ''}" data-pid="${esc(g.pid)}" aria-label="Mam">${g.done ? CHECK : ''}</button>${itemPic(g.p.name, g.p)}<div class="nm" data-act="item-edit" data-pid="${esc(g.pid)}" role="button" tabindex="0" title="Zmień ilość"><b>${esc(g.p.name)}</b><small>${esc([...g.srcs].join(', '))}</small></div><div class="pr"></div></div>`).join('')}</div>`;
  if (!rows.length && !pantry.length && !manual0) h += '<div class="empty allok"><h3>Wszystko kupione</h3><div>Lista jest pusta. Dopisz coś, gdy znowu czegoś zabraknie.</div></div>';
  box.innerHTML = h + '<button class="addrow solo" data-act="list-quick"><b>+</b>Dopisz rzecz</button>' + recentsHtml(12) + boughtHtml(bought);
}
// Pozycje odhaczone przed chwilą na tym telefonie: jeszcze widoczne (przekreślone). Znikają razem, GONE_MS po ostatnim
// stuknięciu, żeby przy szybkim odhaczaniu kilku rzeczy lista nie przesuwała się pod palcem.
const GONE_MS = 900, gone = new Set(), goneKey = x => x.pid || x.id;
let goneFrom = 0, goneT = 0, ptrDown = false;
for (const [ev, v] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) addEventListener(ev, () => { ptrDown = v; }, { capture: true, passive: true });
const going = x => x.done && gone.has(goneKey(x));
const goneAt = x => going(x) ? ` data-gone style="animation-delay:-${Date.now() - goneFrom}ms"` : '';
function goneLater(ms) { clearTimeout(goneT); goneT = setTimeout(() => { if (ptrDown) return goneLater(200); gone.clear(); if (ui.tab === 'lista') renderList(); }, ms); }
/** Odhaczenie albo przywrócenie pozycji (te same wiersze listy). Odhaczona znika, a dymek pozwala cofnąć pomyłkę. */
function tickItems(items, done, key, name) {
  if (!items.length) return;
  const set = v => ({ t: 'list_items', kind: 'update', values: { done: v }, match: { id: items.map(i => i.id) } });
  if (!done) { gone.delete(key); write(set(false), `Wraca na listę: ${name}`); return; }
  const stockOps = restockOps(items), low = stockOps.map(o => ({ ...o, values: { ...o.values, low: true } }));
  gone.add(key); goneFrom = Date.now(); goneLater(GONE_MS);
  write([set(true), ...stockOps]); toast(`Kupione: ${name}`, [set(false), ...low]);
}
function tickGroup(pid, on) {
  const items = S.list_items.filter(x => x.product_id === pid && !x.manual && !!x.done === !!on);
  tickItems(items, !on, pid, S.products[pid]?.name || items[0]?.name || '');
}
function tickOne(id) { const m = S.list_items.find(x => x.id === id); if (m) tickItems([m], !m.done, m.id, m.name || S.products[m.product_id]?.name || ''); }
/** Zwinięta sekcja „Kupione” na końcu listy: podgląd, przywracanie i usunięcie od razu (inaczej znikną same w nocy). */
function boughtHtml(xs) {
  if (!xs.length) return '';
  const name = x => x.p?.name || x.name || S.products[x.product_id]?.name || '?';
  return `<div class="grp bought"><button type="button" class="grp-h" data-act="bought-toggle" aria-expanded="${!!ui.boughtOpen}"><h3>Kupione (${xs.length})</h3><span class="pm-c" aria-hidden="true">›</span></button><div ${ui.boughtOpen ? '' : 'hidden'}>${xs.sort((a, b) => name(a).localeCompare(name(b), 'pl')).map(x => `<div class="item done"><button class="ck on" ${x.pid ? `data-act="tick" data-on="1" data-pid="${esc(x.pid)}"` : `data-act="tick-m" data-id="${esc(x.id)}"`} aria-label="Przywróć na listę: ${esc(name(x))}">${CHECK}</button><div class="nm"><b>${esc(name(x))}</b>${x.pid && !x.p.pantry && x.q ? `<small>${buyText(x.p, x.q)}</small>` : ''}</div><div class="pr"></div></div>`).join('')}<div class="bought-f"><span class="sub">Odhacz, żeby przywrócić na listę. W nocy znikną same.</span><button class="btn sm" data-act="clear-done">Usuń teraz</button></div></div></div>`;
}

/* ---------- FREEZER ---------- */
function renderFreezer() {
  const box = $('#flist'); const fs = [...S.freezer].sort((a, b) => (a.frozen_on || '').localeCompare(b.frozen_on || ''));
  const soonN = fs.filter(f => daysSince(f.frozen_on) > (S.recipes[f.recipe_id]?.freeze_months || 3) * 30 - 14).length;
  const totalP = fs.reduce((t, f) => t + (f.portions || 0), 0);
  $('#fstats').innerHTML = fs.length ? `<div class="tile"><b class="num">${num(totalP / 2, 0)}</b><span>posiłków</span></div><div class="tile"><b class="num">${fs.length}</b><span>${fs.length === 1 ? 'pudełko' : 'pudełek'}</span></div><div class="tile ${soonN ? 'hot' : ''}"><b class="num">${soonN}</b><span>zjeść wkrótce</span></div>` : '';
  $('#fsub').textContent = fs.length ? `Starczy na ok. ${num(totalP / 2, 0)} ${(n => n === 1 ? 'posiłek' : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? 'posiłki' : 'posiłków')(Math.round(totalP / 2))} dla 2 osób` : 'Najstarsze pudełka na górze';
  if (!fs.length) { box.innerHTML = `<div class="empty"><h3>Zamrażarka jest pusta</h3><div>Po ugotowaniu otwórz przepis i wybierz „Ugotowane → do zamrażarki”. Zobaczysz tu, ile porcji zostało i co zjeść najpierw.</div></div>`; return; }
  const total = fs.reduce((t, f) => t + (f.portions || 0), 0);
  box.innerHTML = `<div class="sub">Najstarsze na górze · razem ${total} porcji</div>` + fs.map(f => {
    const age = daysSince(f.frozen_on), lim = (S.recipes[f.recipe_id]?.freeze_months || 3) * 30, old = age > lim;
    return `<div class="fz"><span class="tape">${dPL(f.frozen_on)} · ${age} dni${old ? ' · zjedz szybko' : ''}</span><div class="fzt"><h3>${pic(recipePic(f.name, S.recipes[f.recipe_id]?.category))}<span>${esc(f.name)}</span></h3><div class="sub ${old ? 'old' : ''}">${old ? 'Przekroczony zalecany czas mrożenia' : (lim - age < 7 ? 'Zjedz w tym tygodniu' : 'Dobre jeszcze ok. ' + Math.round((lim - age) / 7) + ' tyg.')}</div></div>
    <div class="n"><button class="round" data-act="fz-dec" data-id="${esc(f.id)}" aria-label="Wyjmij porcję">−</button><b class="num">${f.portions}</b><button class="round" data-act="fz-inc" data-id="${esc(f.id)}" aria-label="Dodaj porcję">+</button></div><div class="life ${old || lim - age < 14 ? 'old' : ''}"><i style="width:${Math.min(100, Math.round(age / lim * 100))}%"></i></div></div>`;
  }).join('');
}
function fzChange(id, d) {
  const f = S.freezer.find(x => x.id === id); if (!f) return; const n = Math.min(200, (f.portions || 0) + d);
  if (n <= 0) write({ t: 'freezer', kind: 'delete', match: { id } }, 'Pudełko zjedzone. Usunięto z zamrażarki.');
  else write({ t: 'freezer', kind: 'update', values: { portions: n }, match: { id } });
}

/* ---------- PLAN OBIADÓW ---------- */
const meals = () => S.hh_meals || [];
const planStart = () => L.addDays(today(), (ui.planWeek || 0) * 7);
function mealSub(m) {
  if (m.freezer_id) { const f = S.freezer.find(x => x.id === m.freezer_id); return `z zamrażarki${m.servings ? ' · ' + m.servings + ' porc.' : ''}${!f && !m.done ? ' · pudełka już nie ma' : ''}`; }
  if (m.recipe_id) { const onList = S.list_items.some(i => i.batch === 'plan-' + m.id); return `przepis${m.servings ? ' · ' + m.servings + ' porcji' : ''}${onList ? ' · składniki na liście' : ''}`; }
  return 'wpisane ręcznie';
}
function mealRow(m) {
  const r = S.recipes[m.recipe_id];
  return `<div class="meal wi ${m.done ? 'done' : ''}"><button class="ck ${m.done ? 'on' : ''}" data-act="meal-done" data-id="${esc(m.id)}" aria-label="${m.done ? 'Przywróć' : 'Zjedzone'}">${m.done ? CHECK : ''}</button>${pic(recipePic(m.title, r?.category, r && mealOf(r)))}<button class="nm" data-act="meal-open" data-id="${esc(m.id)}"><b>${esc(m.title)}</b><small>${mealSub(m)}</small></button><button class="btn sm ghost" data-act="meal-del" data-id="${esc(m.id)}" aria-label="Usuń z planu: ${esc(m.title)}">✕</button></div>`;
}
function renderPlan() {
  const days = L.weekDays(planStart(), 7), t0 = today(), ms = meals();
  $('#plweek').textContent = ui.planWeek ? `${dPL(days[0])} – ${dPL(days[6])}` : 'Najbliższe 7 dni';
  const toShop = ms.filter(m => days.includes(m.day) && m.recipe_id && !m.done && m.day >= t0 && !S.list_items.some(i => i.batch === 'plan-' + m.id)).length;
  const planned = ms.filter(m => days.includes(m.day)).length;
  $('#plsub').textContent = planned ? `${nOpen(planned, 'danie', 'dania', 'dań')} w planie${toShop ? ` · ${toShop} bez zakupów` : ''}` : 'Zaplanuj obiady z zamrażarki albo z przepisów';
  $('#pllist').innerHTML = days.map(d => {
    const dm = ms.filter(m => m.day === d).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    // pusty dzień to cienki wiersz; karta tylko dla dni z obiadem
    return `<div class="pday ${dm.length ? '' : 'slim'} ${d === t0 ? 'today' : ''} ${d < t0 ? 'past' : ''}"><h3>${esc(L.dayLabel(d, t0))}<button class="btn sm ${dm.length ? '' : 'ghost'}" data-act="meal-add" data-k="${d}">+ Dodaj</button></h3>${dm.map(mealRow).join('')}</div>`;
  }).join('');
}
function mealResults() {
  const q = fold(ui.sheet?.q || ''), liked = new Set(S.reactions.filter(r => r.liked || r.wanted).map(r => r.recipe_id));
  const rs = Object.values(S.recipes).filter(r => visible(r) && (!q || fold(r.name).includes(q)))
    .sort((a, b) => liked.has(b.id) - liked.has(a.id) || a.name.localeCompare(b.name, 'pl')).slice(0, 25);
  return rs.map(r => `<button type="button" data-act="meal-pick" data-k="r" data-id="${esc(r.id)}"><b>${esc(r.name)}</b><small>${liked.has(r.id) ? 'ulubione · ' : ''}${r.minutes ? r.minutes + ' min' : ''}</small></button>`).join('') || '<div class="sub" style="padding:12px">Brak przepisu o tej nazwie. Wpisz danie ręcznie.</div>';
}
function mealSheet() {
  const st = ui.sheet, tab = st.tab ||= S.freezer.length ? 'fz' : 'r';
  const fs = [...S.freezer].sort((a, b) => (a.frozen_on || '').localeCompare(b.frozen_on || ''));
  const tabs = [['fz', 'Z zamrażarki'], ['r', 'Z przepisów'], ['t', 'Wpisz']].map(([k, n]) => `<button type="button" class="chip" data-act="meal-tab" data-k="${k}" aria-pressed="${tab === k}">${n}</button>`).join('');
  let body = '';
  if (tab === 'fz') body = fs.length ? `<div class="pick">${fs.map(f => `<button type="button" data-act="meal-pick" data-k="fz" data-id="${esc(f.id)}"><b>${esc(f.name)}</b><small>${f.portions} porcji · zamrożone ${dPL(f.frozen_on)}</small></button>`).join('')}</div>` : '<div class="sub">Zamrażarka jest pusta.</div>';
  else if (tab === 'r') body = `<div class="row" style="flex-wrap:nowrap"><input class="input" id="ml-q" type="search" placeholder="Szukaj przepisu" value="${esc(st.q || '')}" autocomplete="off"><input class="input" id="ml-n" type="number" min="1" max="40" value="${esc(st.n || ui.portions)}" style="width:76px;flex:none" aria-label="Porcje"></div><div class="pick" id="ml-res">${mealResults()}</div>`;
  else body = `<form id="f-meal" class="row" style="flex-wrap:nowrap"><input class="input" id="ml-t" placeholder="np. pizza u mamy, zupa pomidorowa" maxlength="200" autocomplete="off"><button class="btn pri" type="submit">Dodaj</button></form>`;
  return `<div class="sheet-head"><div><h2>Obiad: ${esc(L.dayLabel(st.day).toLowerCase())}</h2><div class="sub" style="margin-top:4px">${dPL(st.day)}</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <div class="chips">${tabs}</div>${body}`;
}
function mealAdd(day, src, id) {
  const base = { id: newId(), day, done: false, created_by: ui.member || null };
  if (src === 'fz') { const f = S.freezer.find(x => x.id === id); if (!f) return; write({ t: 'hh_meals', kind: 'insert', rows: [{ ...base, freezer_id: f.id, recipe_id: null, title: cleanT(f.name, 200), servings: Math.min(2, f.portions || 2) }] }, `Zaplanowano: ${f.name}`); }
  else if (src === 'r') { const r = S.recipes[id]; if (!r) return; const n = scalable(r) ? Math.min(40, Math.max(1, Math.round(+$('#ml-n')?.value) || ui.portions)) : (r.base || 2); write({ t: 'hh_meals', kind: 'insert', rows: [{ ...base, recipe_id: r.id, freezer_id: null, title: cleanT(r.name, 200), servings: n }] }, `Zaplanowano: ${r.name}`); }
  else { const tt = cleanT(id, 200); if (!tt) return; write({ t: 'hh_meals', kind: 'insert', rows: [{ ...base, recipe_id: null, freezer_id: null, title: tt, servings: null }] }, `Zaplanowano: ${tt}`); }
  closeSheet();
}
function mealDone(id) {
  const m = meals().find(x => x.id === id); if (!m) return;
  if (m.done) { write({ t: 'hh_meals', kind: 'update', match: { id }, values: { done: false } }); return; }
  const ops = [{ t: 'hh_meals', kind: 'update', match: { id }, values: { done: true } }], f = m.freezer_id && S.freezer.find(x => x.id === m.freezer_id);
  let msg = 'Smacznego!';
  if (f) { const left = (f.portions || 0) - (m.servings || 2);
    ops.push(left > 0 ? { t: 'freezer', kind: 'update', match: { id: f.id }, values: { portions: left } } : { t: 'freezer', kind: 'delete', match: { id: f.id } });
    msg = left > 0 ? `Smacznego! W pudełku zostało ${left} porcji.` : 'Smacznego! Pudełko zjedzone.'; }
  write(ops, msg);
}
function planFill() {
  const t0 = today(), days = L.weekDays(planStart(), 7).filter(d => d >= t0);
  const add = L.fillFromFreezer(days, meals().filter(m => !m.done), S.freezer, 2);
  if (!add.length) { toast(S.freezer.length ? 'Wszystkie dni mają już obiad' : 'Zamrażarka jest pusta'); return; }
  write({ t: 'hh_meals', kind: 'insert', rows: add.map(x => ({ id: newId(), day: x.day, freezer_id: x.freezer_id, recipe_id: null, title: cleanT(x.title, 200), servings: x.servings, done: false, created_by: ui.member || null })) }, `Zaplanowano ${add.length} ${add.length === 1 ? 'obiad' : add.length < 5 ? 'obiady' : 'obiadów'} z zamrażarki`);
}
function planShop() {
  const t0 = today(), days = L.weekDays(planStart(), 7), rows = [];
  const todo = meals().filter(m => days.includes(m.day) && m.recipe_id && !m.done && m.day >= t0 && !S.list_items.some(i => i.batch === 'plan-' + m.id));
  for (const m of todo) {
    const r = S.recipes[m.recipe_id]; if (!r) continue; const n = scalable(r) ? (m.servings || ui.portions) : (r.base || 2), k = n / (r.base || 2);
    for (const i of r.ingredients || []) { const p = S.products[i.pid]; if (p) rows.push({ id: newId(), product_id: i.pid, qty: L.needOf(i, k, p) ?? 0, pantry: !!p.pantry, recipe_id: r.id, recipe_name: r.name, servings: n, batch: 'plan-' + m.id, member: ui.member || null }); }
  }
  if (!rows.length) { toast(todo.length ? 'Brak składników do dodania' : 'Składniki z planu są już na liście'); return; }
  write({ t: 'list_items', kind: 'insert', rows }, `Dodano składniki ${todo.length} ${todo.length === 1 ? 'dania' : 'dań'} do listy`);
}

/* ---------- ZAPASY DOMOWE ---------- */
const STARTER = ['Papier toaletowy', 'Ręczniki papierowe', 'Płyn do naczyń', 'Tabletki do zmywarki', 'Proszek do prania', 'Mydło w płynie', 'Pasta do zębów', 'Worki na śmieci', 'Kawa', 'Herbata', 'Cukier', 'Sól', 'Olej', 'Mąka', 'Ryż', 'Makaron', 'Mleko', 'Jajka', 'Masło'];
const stock = () => S.hh_stock || [];
function productByName(n) {
  const q = fold(n), ps = Object.values(S.products); if (!q) return null;
  return ps.find(p => fold(p.name) === q) || ps.filter(p => fold(p.name).startsWith(q + ' ')).sort((a, b) => a.name.length - b.name.length)[0] || null;
}
function productHits(q, n = 6) {
  q = fold(q); if (q.length < 2) return [];
  return Object.values(S.products).filter(p => fold(p.name).includes(q) || (p.kw || []).some(k => k.includes(q)))
    .map(p => ({ p, s: fold(p.name).startsWith(q) ? 0 : 1 })).sort((a, b) => a.s - b.s || a.p.name.localeCompare(b.p.name, 'pl')).slice(0, n).map(x => x.p);
}
const onListOpen = s => S.list_items.some(i => !i.done && (s.product_id ? i.product_id === s.product_id : fold(i.name) === fold(s.name)));
function stockDeal(s) {
  if (!s.product_id) return null; let best = null;
  for (const k of SK) { const pr = L.priceOf(s.product_id, k); if (pr?.promo && pr.regular > pr.p && (!best || pr.p < best.pr.p)) best = { s: k, pr }; }
  return best;
}
function stockRow(s) {
  const d = stockDeal(s), need = d ? L.promoMin(d.pr.note) : 1, bits = [];
  if (s.low) bits.push(onListOpen(s) ? 'na liście zakupów' : 'kończy się');
  if (d) bits.push(`<span class="stpr">promocja ${SN[d.s]} ${zl(d.pr.p)}${need > 1 ? ` przy ${need} ${S.products[s.product_id]?.loose ? 'kg' : 'szt.'}` : ''}${/kart[ąa]|aplikacj/i.test(d.pr.note || '') ? ' z kartą lub aplikacją' : ''}${d.pr.until ? ' do ' + dPL(d.pr.until) : ''}</span>`);
  return `<div class="stk wi">${itemPic(s.name, S.products[s.product_id])}<span><b>${esc(s.name)}</b>${bits.length ? `<small>${bits.join(' · ')}</small>` : ''}</span><span class="row" style="gap:6px;flex-wrap:nowrap">${s.low ? `<button class="btn sm low" data-act="stock-ok" data-id="${esc(s.id)}">Już jest</button>` : `<button class="btn sm" data-act="stock-low" data-id="${esc(s.id)}">Kończy się</button>`}<button class="btn sm ghost" data-act="stock-del" data-id="${esc(s.id)}" aria-label="Usuń z zapasów: ${esc(s.name)}">✕</button></span></div>`;
}
function renderStock() {
  const all = [...stock()].sort((a, b) => a.name.localeCompare(b.name, 'pl')), low = all.filter(s => s.low);
  $('#stsub').textContent = all.length ? `${all.length} ${all.length === 1 ? 'rzecz' : 'rzeczy'}${low.length ? ' · ' + low.length + ' kończy się' : ''}` : 'Rzeczy, które zawsze mają być w domu';
  if (!all.length) { $('#stlist').innerHTML = `<div class="empty"><h3>Co zawsze ma być w domu?</h3><div>Dodaj rzeczy, których nie może zabraknąć. Gdy coś się kończy, stuknij „Kończy się”: trafi na listę zakupów, a po zakupie samo wróci na stan. Podpowiem też, kiedy jest na nie promocja.</div><div class="row" style="justify-content:center;margin-top:12px"><button class="btn pri" data-act="stock-starter">Dodaj podstawowe (${STARTER.length})</button><button class="btn" data-act="stock-quick">Dodaj własną rzecz</button></div></div>`; return; }
  const groups = {};
  for (const s of all) { const c = s.cat || catOfItem(s.name, s.product_id ? S.products[s.product_id] : null); (groups[LIST_CATS.includes(c) ? c : 'Inne'] ??= []).push(s); }
  let h = low.length ? `<div class="grp"><div class="grp-h"><h3>Kończy się</h3><span class="cnt">${low.length}</span></div>${low.map(stockRow).join('')}</div>` : '';
  for (const c of LIST_CATS) if (groups[c]) h += `<div class="grp"><div class="grp-h"><h3>${pic(PIC_CATS[c] || PIC_CATS.Inne)}${esc(c)}</h3><span class="cnt">${groups[c].length}</span></div>${groups[c].map(stockRow).join('')}</div>`;
  $('#stlist').innerHTML = h + '<button class="addrow solo" data-act="stock-quick"><b>+</b>Dodaj do zapasów</button>';
}
function renderStockSugg() {
  const box = $('#stsugg'); if (!box) return;
  box.innerHTML = productHits($('#stock-q')?.value || '').map(p => `<button type="button" class="sg" data-act="stock-pick" data-pid="${esc(p.id)}"><span><b>${esc(p.name)}</b><small>${p.loose ? 'na wagę' : fmtPack(p)}</small></span></button>`).join('');
}
function stockRows(names) {
  const have = stock(), out = [], now = new Date().toISOString();
  for (const x of names) {
    const p = x.pid ? S.products[x.pid] : productByName(x.name), nm = cleanT(p?.name || x.name, 120);
    if (!nm || [...have, ...out].some(s => (p && s.product_id === p.id) || fold(s.name) === fold(nm))) continue;
    out.push({ id: newId(), product_id: p?.id || null, name: nm, cat: null, low: false, position: 0, updated_by: ui.member || null, updated_at: now });
  }
  return out;
}
function stockAdd(name, pid) {
  const rows = stockRows([{ name, pid }]);
  if (!rows.length) { toast('To już jest w zapasach'); return; }
  write({ t: 'hh_stock', kind: 'insert', rows }, `Dodano do zapasów: ${rows[0].name}`);
}
function stockLow(id, low) {
  const s = stock().find(x => x.id === id); if (!s) return;
  const ops = [{ t: 'hh_stock', kind: 'update', match: { id }, values: { low, updated_by: ui.member || null, updated_at: new Date().toISOString() } }];
  if (low && !onListOpen(s)) { const p = s.product_id && S.products[s.product_id];
    ops.push({ t: 'list_items', kind: 'insert', rows: [p ? { id: newId(), product_id: p.id, qty: p.pack || 1, pantry: false, name: p.name.slice(0, 200), member: ui.member || null } : { id: newId(), manual: true, name: s.name.slice(0, 200), member: ui.member || null }] }); }
  write(ops, low ? `${s.name}: dopisano do listy zakupów` : `${s.name}: jest w domu`);
}
// kupione rzeczy z listy wracają na stan w zapasach
function restockOps(items) {
  const hit = stock().filter(s => s.low && items.some(i => (s.product_id && i.product_id === s.product_id) || (i.name && fold(i.name) === fold(s.name))));
  return hit.length ? [{ t: 'hh_stock', kind: 'update', match: { id: hit.map(s => s.id) }, values: { low: false, updated_by: ui.member || null, updated_at: new Date().toISOString() } }] : [];
}

/* ---------- TABLICA DOMU ---------- */
const NOTE_COLORS = ['yellow', 'blue', 'green', 'pink', 'violet'];
const BOARD_TPL = [['note', 'Wi‑Fi', 'Sieć: \nHasło: ', 'blue'], ['note', 'Ważne telefony', 'Administracja: \nHydraulik: \nPrzychodnia: \nWeterynarz: ', 'pink'], ['note', 'Śmieci', 'Bio: \nPapier: \nPlastik: \nSzkło: \nZmieszane: ', 'green'],
  ['meter', 'Licznik prądu', 'kWh', 'yellow'], ['meter', 'Licznik wody', 'm³', 'blue'], ['meter', 'Licznik gazu', 'm³', 'violet']];
const board = () => S.hh_board || [];
function noteCard(n) {
  const c = NOTE_COLORS.includes(n.color) ? n.color : n.kind === 'meter' ? 'blue' : 'yellow', edit = `<button class="btn sm ghost" data-act="note-edit" data-id="${esc(n.id)}">Edytuj</button>`;
  if (n.kind === 'meter') {
    const rs = L.parseReadings(n.body), st = L.meterStats(rs), u = esc(n.unit || '');
    return `<div class="note" data-c="${c}"><h3>${esc(n.title)}${edit}</h3>
    ${st ? `<div class="mread"><span class="big">${num(st.last.v, 3)}</span><span class="sub">${u} · ${dPL(st.last.d)}</span>${st.diff != null ? `<span class="sub">+${num(st.diff, 2)} ${u} w ${st.days} ${st.days === 1 ? 'dzień' : 'dni'} · ${num(st.perDay, 2)} ${u}/dzień</span>` : ''}</div>` : '<div class="sub">Brak odczytów. Wpisz pierwszy stan licznika.</div>'}
    ${rs.length > 1 ? `<div class="hist">${rs.slice(-6, -1).reverse().map(r => `${dPL(r.d)}.${r.d.slice(2, 4)}: ${num(r.v, 3)}`).join(' · ')}</div>` : ''}
    <form data-form="reading" data-id="${esc(n.id)}"><input class="input" name="v" inputmode="decimal" placeholder="Nowy odczyt" aria-label="Nowy odczyt: ${esc(n.title)}" autocomplete="off"><button class="btn pri" type="submit">Zapisz</button></form></div>`;
  }
  return `<div class="note" data-c="${c}"><h3>${esc(n.title)}<span class="row" style="gap:6px;flex-wrap:nowrap">${n.body ? `<button class="btn sm ghost" data-act="note-copy" data-id="${esc(n.id)}">Kopiuj</button>` : ''}${edit}</span></h3>${n.body ? `<div class="body">${esc(n.body)}</div>` : ''}</div>`;
}
function renderBoard() {
  const ns = [...board()].sort((a, b) => b.pinned - a.pinned || a.position - b.position || String(a.created_at).localeCompare(String(b.created_at)));
  const have = new Set(ns.map(n => n.title)), tpl = BOARD_TPL.map((x, i) => [x, i]).filter(([x]) => !have.has(x[1]));
  $('#blist').innerHTML = (ns.length ? ns.map(noteCard).join('') : `<div class="empty"><h3>Wspólna tablica</h3><div>Hasło do Wi‑Fi, telefony do fachowców, dni wywozu śmieci i stany liczników: wszystko, czego szukacie w notatkach i SMS‑ach. Widzą to wszyscy domownicy.</div></div>`)
    + (tpl.length ? `<div class="sec"><h4>Szybko dodaj</h4><div class="chips">${tpl.map(([x, i]) => `<button class="chip" data-act="note-tpl" data-k="${i}">+ ${esc(x[1])}</button>`).join('')}</div></div>` : '');
}
function noteSheet() {
  const st = ui.sheet, n = st.id ? board().find(x => x.id === st.id) : null;
  const f = st.f ??= n ? { kind: n.kind, title: n.title, body: n.body, unit: n.unit || '', color: n.color || 'yellow', pinned: !!n.pinned } : { kind: 'note', title: '', body: '', unit: '', color: 'yellow', pinned: false };
  return `<div class="sheet-head"><div><h2>${n ? (f.kind === 'meter' ? 'Licznik' : 'Karteczka') : 'Nowa karteczka'}</h2></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-note" class="sec" style="gap:12px" novalidate>
    ${n ? '' : `<div class="chips"><button type="button" class="chip" data-act="note-kind" data-k="note" aria-pressed="${f.kind === 'note'}">Karteczka</button><button type="button" class="chip" data-act="note-kind" data-k="meter" aria-pressed="${f.kind === 'meter'}">Licznik</button></div>`}
    <div class="field"><label for="nt-title">Tytuł</label><input class="input" id="nt-title" maxlength="80" value="${esc(f.title)}" placeholder="${f.kind === 'meter' ? 'np. Licznik prądu' : 'np. Wi‑Fi'}" required></div>
    ${f.kind === 'meter' ? `<div class="field"><label for="nt-unit">Jednostka</label><input class="input" id="nt-unit" maxlength="10" value="${esc(f.unit)}" placeholder="kWh, m³"></div>
      ${n ? `<div class="field"><label for="nt-body">Odczyty (data i stan, jeden w linii)</label><textarea class="input" id="nt-body" maxlength="4000">${esc(f.body)}</textarea></div>` : ''}`
    : `<div class="field"><label for="nt-body">Treść</label><textarea class="input" id="nt-body" maxlength="4000">${esc(f.body)}</textarea></div>`}
    <div class="field"><label>Kolor</label><div class="ncolors">${NOTE_COLORS.map(c => `<button type="button" data-c="${c}" data-act="note-color" data-k="${c}" aria-pressed="${f.color === c}" aria-label="${({ yellow: "żółty", blue: "niebieski", green: "zielony", pink: "różowy", violet: "fioletowy" })[c]}"></button>`).join('')}</div></div>
    <label class="row" style="gap:10px;align-items:center"><input type="checkbox" id="nt-pin" ${f.pinned ? 'checked' : ''} style="width:22px;height:22px"> Pokaż na ekranie Dziś</label>
    <div class="row"><button class="btn pri" type="submit">${n ? 'Zapisz' : 'Dodaj'}</button>${n ? (st.confirmDel ? `<button type="button" class="btn danger" data-act="note-del" data-id="${esc(n.id)}">Tak, usuń</button>` : `<button type="button" class="btn ghost danger" data-act="note-ask-del">Usuń</button>`) : ''}</div>
  </form>`;
}
function readNoteForm() {
  const f = ui.sheet.f; f.title = $('#nt-title')?.value ?? f.title; f.body = $('#nt-body')?.value ?? f.body; f.unit = $('#nt-unit')?.value ?? f.unit; f.pinned = !!$('#nt-pin')?.checked;
}
function saveNote() {
  readNoteForm(); const st = ui.sheet, f = st.f, title = cleanT(f.title, 80);
  if (!title) { toast('Wpisz tytuł'); return; }
  const v = { title, body: String(f.body || '').replace(/\r/g, '').slice(0, 4000), unit: f.kind === 'meter' ? cleanT(f.unit, 10) || null : null, color: f.color, pinned: f.pinned, updated_by: ui.member || null, updated_at: new Date().toISOString() };
  if (st.id) write({ t: 'hh_board', kind: 'update', match: { id: st.id }, values: v }, 'Zapisano');
  else write({ t: 'hh_board', kind: 'insert', rows: [{ id: newId(), kind: f.kind, ...v, position: board().length }] }, `Dodano: ${title}`);
  closeSheet();
}
function saveReading(form) {
  const n = board().find(x => x.id === form.dataset.id), v = parseFloat(String(form.elements.v.value).replace(/\s/g, '').replace(',', '.'));
  if (!n) return; if (!isFinite(v) || v < 0) { toast('Wpisz stan licznika (liczbę)'); return; }
  const last = L.parseReadings(n.body).at(-1);
  write({ t: 'hh_board', kind: 'update', match: { id: n.id }, values: { body: L.addReading(n.body, today(), v), updated_by: ui.member || null, updated_at: new Date().toISOString() } }, last && v < last.v ? 'Zapisano, ale stan jest mniejszy niż poprzednio. Sprawdź odczyt.' : 'Zapisano odczyt');
}

/* ---------- POWIADOMIENIA (Web Push) ---------- */
const pushOk = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!CFG.vapid;
const pushKey = () => 'push_' + (house?.id || '');
const vapidKey = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
async function pushRow() {
  const id = lsGet(pushKey(), null); if (!id || !db) return null;
  const { data: rows } = await db.from('hh_push').select('id,hour,tasks,meals,freezer,gone_at').eq('id', id).limit(1);
  const data = rows?.[0];
  if (!data || data.gone_at) { lsSet(pushKey(), null); return null; }
  return data;
}
function openPush() {
  ui.sheet = { type: 'push', loading: pushOk() }; drawSheet();
  if (pushOk()) pushRow().catch(() => null).then(r => { if (ui.sheet?.type === 'push') { ui.sheet.loading = false; ui.sheet.row = r; drawSheet(); } });
}
function pushSheet() {
  const st = ui.sheet, r = st.row;
  let body;
  if (!pushOk()) body = `<div class="box sub">${isIOS && !isStandalone() ? 'Na iPhonie powiadomienia działają w aplikacji dodanej do ekranu początkowego. W Safari stuknij <b>Udostępnij</b> → <b>Do ekranu początkowego</b>, otwórz Domownika z ikony i wróć tutaj.' : 'Ta przeglądarka nie obsługuje powiadomień.'}</div>`;
  else if (st.loading) body = '<div class="sub">Sprawdzam…</div>';
  else if (!r) body = `<div class="box sub">Raz dziennie, o wybranej godzinie: Twoje zadania na dziś, obiad z planu i pudełka z zamrażarki do szybkiego zjedzenia. Gdy nie ma nic do zrobienia, telefon milczy.</div>
    ${'Notification' in window && Notification.permission === 'denied' ? '<div class="banner">Powiadomienia dla Domownika są zablokowane. Włącz je w Ustawieniach telefonu → Powiadomienia → Domownik.</div>' : ''}
    <button class="btn pri" data-act="push-on">Włącz powiadomienia</button>`;
  else body = `<div class="field"><label for="pu-hour">Godzina powiadomienia</label><select class="input" id="pu-hour">${Array.from({ length: 18 }, (_, i) => i + 5).map(h => `<option value="${h}" ${r.hour === h ? 'selected' : ''}>${h}:00</option>`).join('')}</select></div>
    ${[['tasks', 'Moje zadania na dziś i zaległe'], ['meals', 'Obiad z planu'], ['freezer', 'Pudełka w zamrażarce do zjedzenia wkrótce']].map(([k, n]) => `<label class="row" style="gap:10px;align-items:center"><input type="checkbox" class="pu-k" data-k="${k}" ${r[k] ? 'checked' : ''} style="width:22px;height:22px"> ${n}</label>`).join('')}
    <div class="row"><button class="btn" data-act="push-test">Wyślij próbne</button><button class="btn ghost danger" data-act="push-off">Wyłącz na tym telefonie</button></div>`;
  return `<div class="sheet-head"><div><h2>Powiadomienia</h2><div class="sub" style="margin-top:4px">${r ? 'Włączone na tym telefonie' : 'Poranne przypomnienie o sprawach domu'}</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div><div class="sec" style="gap:12px">${body}</div>`;
}
async function pushOn() {
  try {
    const perm = await Notification.requestPermission(); // pierwsze wywołanie: jeszcze w geście użytkownika (wymóg iOS)
    if (perm !== 'granted') { toast('Powiadomienia są zablokowane w ustawieniach telefonu'); drawSheet(); return; }
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidKey(CFG.vapid) });
    const j = sub.toJSON(), id = newId(), row = { id, hour: 8, tasks: true, meals: true, freezer: true };
    const { error } = await db.from('hh_push').insert({ ...row, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
    if (error) throw error;
    lsSet(pushKey(), id); if (ui.sheet?.type === 'push') { ui.sheet.row = row; drawSheet(); }
    toast('Powiadomienia włączone'); renderMore();
  } catch (e) { console.warn('push', e); toast('Nie udało się włączyć powiadomień'); }
}
async function pushOff() {
  const id = lsGet(pushKey(), null);
  try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (sub && !knownHouses().some(h => h.key !== house.key && lsGet('push_' + h.id, null))) await sub.unsubscribe(); } catch { }
  if (id) await db.from('hh_push').delete().eq('id', id);
  lsSet(pushKey(), null); if (ui.sheet?.type === 'push') { ui.sheet.row = null; drawSheet(); } toast('Powiadomienia wyłączone'); renderMore();
}
async function pushSet(values) {
  const r = ui.sheet?.row; if (!r) return; Object.assign(r, values);
  const { error } = await db.from('hh_push').update(values).eq('id', r.id);
  toast(error ? 'Nie udało się zapisać' : 'Zapisano');
}
async function pushTest() {
  const id = lsGet(pushKey(), null); if (!id) return;
  try {
    const r = await fetch(CFG.url + '/functions/v1/powiadomienia/test', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: CFG.anon, 'x-dom': house.key }, body: JSON.stringify({ id }) });
    const j = await r.json().catch(() => ({}));
    toast(j.ok ? 'Wysłane. Za chwilę zobaczysz powiadomienie.' : r.status === 429 ? 'Spróbuj ponownie za minutę' : 'Nie udało się wysłać (' + (j.status || r.status) + ')');
    if (j.status === 404 || j.status === 410) { lsSet(pushKey(), null); ui.sheet.row = null; drawSheet(); }
  } catch { toast('Brak połączenia'); }
}

/* ---------- NOWA IKONA NA EKRANIE (bez utraty domu) ---------- */
// Link z kluczem TEGO telefonu po „#”: otwarty w Safari wchodzi prosto do domu, a ikona dodana stamtąd go zapamięta.
const myLink = () => `${location.origin}${location.pathname}#dom=${house.key}`;
function reiconSheet() {
  const ios = isIOS;
  return `<div class="sheet-head"><div><h2>Ikona na ekranie</h2><div class="sub" style="margin-top:4px">Dodaj aplikację od nowa (np. z nową ikoną) bez utraty domu</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <div class="sec" style="gap:12px">
    <ol class="isteps">
      <li><button class="btn pri sm" data-act="copy-mylink">Kopiuj link do mojego domu</button></li>
      <li>Otwórz <b>${ios ? 'Safari albo Chrome' : 'Chrome'}</b>, wklej link w pasku adresu i otwórz go. Zobaczysz swój dom.</li>
      <li>${ios ? 'Stuknij <b>Udostępnij</b> (kwadrat ze strzałką; w Chrome jest w pasku adresu) → <b>Do ekranu początkowego</b> → <b>Dodaj</b>.' : 'Stuknij <b>⋮</b> → <b>Dodaj do ekranu głównego</b>.'}</li>
      <li>Otwórz nową ikonę. Starą usuń: przytrzymaj ją → <b>${ios ? 'Usuń zakładkę' : 'Usuń'}</b>.</li>
    </ol>
    <div class="box sub">Lista, zadania i cała reszta są na serwerze, więc nic nie zginie. Jeśli masz włączone powiadomienia, włącz je ponownie w nowej ikonie.</div>
    <div class="banner">Ten link działa jak klucz Twojego telefonu do domu. Nie wysyłaj go nikomu – domowników zapraszaj przez „Dom i domownicy”.</div>
  </div>`;
}

/* ---------- ZGŁOSZENIA UWAG I BŁĘDÓW ---------- */
const APP_VER = '2026-12-06';
const FB_KINDS = { blad: 'Błąd', pomysl: 'Pomysł', inne: 'Inne' };
const FB_STATUS = { nowe: ['Wysłane', 'muted'], przyjete: ['Przyjęte', 'want'], zrobione: ['Zrobione', 'promo'], odrzucone: ['Nie tym razem', 'muted'] };
const recentErrors = [];
const noteError = m => { const s = String(m || '').replace(/[0-9a-f]{32,}/gi, '…').slice(0, 200); if (s && !recentErrors.includes(s)) { recentErrors.push(s); if (recentErrors.length > 5) recentErrors.shift(); } };
window.addEventListener('error', e => noteError(e.message + (e.filename ? ` @${e.filename.split('/').pop()}:${e.lineno}` : '')));
window.addEventListener('unhandledrejection', e => noteError('promise: ' + (e.reason?.message || e.reason)));
const feedback = () => [...(S.feedback || [])].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
const fbUnseen = () => feedback().filter(f => f.reply && String(f.updated_at) > lsGet('fbSeen', '')).length;
function fbDiag() {
  return { wersja: APP_VER, urzadzenie: deviceLabel(), ekran: ui.tab, szer: innerWidth, motyw: document.documentElement.dataset.theme || '', online: navigator.onLine, bledy: recentErrors.slice() };
}
function fbItem(f, admin) {
  const [st, cls] = FB_STATUS[f.status] || FB_STATUS.nowe;
  const when = f.created_at ? new Date(f.created_at).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short' }) : 'teraz';
  return `<div class="fb"><div class="fb-h"><span class="pill ${cls}">${st}</span><small>${FB_KINDS[f.kind] || ''} · ${when}${admin ? ` · ${esc(f.dom || '')}${f.author ? ' · ' + esc(f.author) : ''}` : ''}</small></div>
    <div class="fb-b">${esc(f.body)}</div>
    ${admin && f.diag ? `<div class="fb-d">${esc(Object.entries(f.diag).map(([k, v]) => `${k}: ${Array.isArray(v) ? (v.join(' | ') || '–') : v}`).join(' · '))}</div>` : ''}
    ${admin ? `<form class="fb-a" data-form="fbans" data-id="${esc(f.id)}"><div class="chips">${Object.entries(FB_STATUS).map(([k, [n]]) => `<button type="button" class="chip" data-act="fb-st" data-id="${esc(f.id)}" data-k="${k}" aria-pressed="${f.status === k}">${n}</button>`).join('')}</div><textarea class="input" name="r" maxlength="1000" placeholder="Odpowiedź (zobaczy ją zgłaszający)" style="min-height:70px">${esc(f.reply || '')}</textarea><button class="btn sm pri" type="submit">Zapisz</button></form>`
      : f.reply ? `<div class="fb-r"><b>Odpowiedź:</b> ${esc(f.reply)}</div>` : ''}</div>`;
}
function fbSheet() {
  const st = ui.sheet, mine = feedback();
  return `<div class="sheet-head"><div><h2>Zgłoś uwagę lub błąd</h2><div class="sub" style="margin-top:4px">Coś nie działa, czegoś brakuje albo masz pomysł? Każde zgłoszenie czytam.</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-fb" class="sec" style="gap:12px" novalidate>
    <div class="chips">${Object.entries(FB_KINDS).map(([k, n]) => `<button type="button" class="chip" data-act="fb-kind" data-k="${k}" aria-pressed="${st.kind === k}">${n}</button>`).join('')}</div>
    <textarea class="input" id="fb-body" maxlength="2000" placeholder="${st.kind === 'blad' ? 'Co się stało? Co robiłeś/aś tuż przed? Na którym ekranie?' : st.kind === 'pomysl' ? 'Co by Ci się przydało w Domowniku?' : 'Napisz, o co chodzi'}">${esc(st.body || '')}</textarea>
    <label class="row" style="gap:10px;align-items:center;font-size:14px;flex-wrap:nowrap"><input type="checkbox" id="fb-diag" ${st.diag !== false ? 'checked' : ''} style="width:22px;height:22px;flex:none"> Dołącz informacje techniczne (wersja, telefon, ostatnie błędy)</label>
    <button class="btn pri" type="submit">Wyślij</button>
  </form>
  ${mine.length ? `<div class="sec"><h4>Twoje zgłoszenia</h4><div class="fbs">${mine.map(f => fbItem(f, false)).join('')}</div></div>` : ''}`;
}
function openFb() {
  const last = feedback().filter(f => f.reply).map(f => String(f.updated_at)).sort().pop();
  if (last) lsSet('fbSeen', last);
  ui.sheet = { type: 'fb', kind: 'blad' }; drawSheet(); renderMore();
}
function sendFb() {
  const st = ui.sheet, body = String($('#fb-body').value || '').replace(/\r/g, '').trim().slice(0, 2000);
  if (body.length < 3) { toast('Napisz kilka słów'); return; }
  write({ t: 'feedback', kind: 'insert', rows: [{ id: newId(), author: (ui.member || '').replace(/[<>{}]/g, '').slice(0, 40) || null, kind: st.kind, body, diag: $('#fb-diag').checked ? fbDiag() : null }] }, 'Dziękuję! Zgłoszenie wysłane.');
  ui.sheet = { type: 'fb', kind: st.kind }; drawSheet();
}
// panel autora aplikacji: wszystkie zgłoszenia (rola sprawdzana w bazie, is_admin)
async function checkAdmin() { try { const { data } = await db.rpc('is_admin'); ui.admin = data === true; if (ui.admin) renderMore(); } catch { } }
async function openFbAdmin() {
  ui.sheet = { type: 'fbadmin', loading: true }; drawSheet();
  const { data, error } = await db.rpc('feedback_all');
  if (ui.sheet?.type !== 'fbadmin') return;
  ui.sheet = { type: 'fbadmin', list: error ? null : data, filter: ui.sheet.filter || 'nowe' }; drawSheet();
}
function fbAdminSheet() {
  const st = ui.sheet, all = st.list || [], f = st.filter || 'nowe', list = f === 'all' ? all : all.filter(x => x.status === f || st.touched?.has(x.id)); // zmienione zostają na ekranie do zmiany filtra
  return `<div class="sheet-head"><div><h2>Zgłoszenia użytkowników</h2><div class="sub" style="margin-top:4px">${st.loading ? 'Wczytuję…' : st.list ? `Nowe: ${all.filter(x => x.status === 'nowe').length} · wszystkie: ${all.length}` : 'Nie udało się wczytać'}</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <div class="chips">${[['nowe', 'Nowe'], ['przyjete', 'Przyjęte'], ['zrobione', 'Zrobione'], ['all', 'Wszystkie']].map(([k, n]) => `<button class="chip" data-act="fb-filter" data-k="${k}" aria-pressed="${f === k}">${n}</button>`).join('')}</div>
  <div class="fbs">${list.map(x => fbItem(x, true)).join('') || '<div class="sub">Brak zgłoszeń.</div>'}</div>`;
}
async function fbAnswer(id, status, reply) {
  const x = (ui.sheet?.list || []).find(y => y.id === id); if (!x) return;
  const { error } = await db.rpc('feedback_answer', { p_id: id, p_status: status ?? x.status, p_reply: reply ?? x.reply ?? '' });
  if (error) { toast('Nie udało się zapisać'); return; }
  if (status) x.status = status; if (reply != null) x.reply = reply.trim() || null;
  if (ui.sheet?.type === 'fbadmin') (ui.sheet.touched ??= new Set()).add(id);
  // bez przerysowania arkusza (nie gubi wpisywanej odpowiedzi): tylko status przy tym zgłoszeniu
  const card = document.querySelector(`#sheet [data-form="fbans"][data-id="${id}"]`)?.closest('.fb');
  if (card) { card.querySelectorAll('[data-act="fb-st"]').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === x.status)); const [n, cls] = FB_STATUS[x.status]; const p = card.querySelector('.fb-h .pill'); p.textContent = n; p.className = 'pill ' + cls; }
  toast('Zapisano'); renderMore();
}

/* ---------- SKRZYNKA PARAGONÓW (skrót „Do Domownika” na iPhonie) ---------- */
// Skrót wysyła e-paragon do funkcji „paragon”; tu, po otwarciu aplikacji, odczytujemy go jak ręcznie dodany plik.
// Pewne paragony (suma pozycji = kwota, znany sklep, nie duplikat) zapisują się same; resztę pokazujemy do sprawdzenia.
let inboxVer = null, inboxBusy = false;
const inboxReview = []; // [{ id, draft, text, source }]
// identyfikator tego telefonu: po ponownym uruchomieniu aplikacji może od razu wrócić do zajętego pliku
const inboxDevice = () => { let d = lsGet('inboxDev', ''); if (!/^[0-9a-f-]{36}$/.test(d)) { d = newId(); lsSet('inboxDev', d); } return d; };
const inboxUrl = token => `${CFG.url}/functions/v1/paragon?k=${token}`;
function b64File(b64, mime, name) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new File([u], name, { type: mime }); }
// tekst z plików → szkic paragonu (ten sam odczyt co przy ręcznym dodaniu)
async function enrichDraft(text) {
  const r = RC.parseReceipt(text, L.today());
  const catalog = Object.values(S.products).filter(p => !p.pantry);
  await load('hh_aliases', 'r' + Date.now()).catch(() => { });
  const aliases = new Map((S.hh_aliases || []).map(a => [a.raw, a]));
  r.items.forEach(it => {
    it.raw = it.name; const al = aliases.get(RC.aliasKey(it.name));
    it.name = al?.name || RC.expandName(it.name);
    const p = RC.matchProduct(it.name, catalog) || RC.matchProduct(it.raw, catalog); it.product_id = p?.id || null;
    it.category = al?.category || RC.categoryOf(it.name, p) || RC.categoryOf(it.raw, p);
    it.auto = { name: it.name, category: it.category }; it.learned = !!al;
  });
  return r;
}
const isDupReceipt = d => S.receipts.some(r => r.store === d.store && r.bought_on === d.bought_on && Math.abs(+r.total - +d.total) < 0.01);
function draftSure(d) {
  const sum = d.items.reduce((t, i) => t + (+i.total || 0), 0);
  return d.items.length > 0 && +d.total > 0 && d.bought_on && RC.STORE_NAMES[d.store] && Math.abs(sum - +d.total) <= 0.05;
}
async function checkInbox(force) {
  if (inboxBusy || !db || !navigator.onLine) return;
  inboxBusy = true;
  try {
    const { data: rows } = await db.from('receipt_inbox').select('id,member_id,kind,mime,created_at,claimed_at').order('created_at').limit(10);
    const fresh = (rows || []).filter(r => r.kind !== 'json' && !inboxReview.some(x => x.id === r.id)); // JSON z Biedronki: odczyt w przygotowaniu
    let saved = 0, dups = 0;
    if (fresh.length) toast(`Odczytuję ${fresh.length === 1 ? 'paragon' : fresh.length + ' paragony'} ze skrótu…`);
    for (const row of fresh) {
      const { data: got } = await db.rpc('inbox_take', { p_id: row.id, p_device: inboxDevice() });
      if (!got?.data) continue; // zajęty przez inny telefon
      try {
        const f = b64File(got.data, got.mime, got.kind === 'pdf' ? 'paragon.pdf' : 'paragon');
        const read = () => got.kind === 'pdf' ? RC.pdfText(f, () => { }) : RC.imageText(f, () => { });
        let text; try { text = await read(); } catch (e) { console.warn('skrzynka – ponawiam odczyt', e); text = await read(); }
        const d = await enrichDraft(text), source = got.kind === 'pdf' ? 'pdf' : 'zdjęcie';
        // ten sam paragon zapisany już albo wysłany drugi raz do skrótu
        if (isDupReceipt(d) || inboxReview.some(x => x.draft && x.draft.store === d.store && x.draft.bought_on === d.bought_on && Math.abs(+x.draft.total - +d.total) < 0.01)) { dups++; await db.from('receipt_inbox').delete().eq('id', row.id); continue; }
        if (draftSure(d)) { saveDraft(d, source, memberName(row.member_id) || ui.member); saved++; await db.from('receipt_inbox').delete().eq('id', row.id); continue; }
        inboxReview.push({ id: row.id, draft: d, text, source });
      } catch (e) { console.warn('skrzynka', e); inboxReview.push({ id: row.id, error: true, why: `${e?.name || 'Error'}: ${e?.message || e}`.slice(0, 300), kind: got.kind, size: got.data.length }); }
    }
    if (saved || dups) toast([saved ? `Zapisano ${saved === 1 ? 'paragon' : saved + (saved < 5 ? ' paragony' : ' paragonów')} ze skrótu` : '', dups ? `${dups} już był${dups === 1 ? '' : 'y'} zapisany` : ''].filter(Boolean).join(' · '));
    if (fresh.length) { renderAll(); }
  } catch (e) { console.warn('skrzynka', e); }
  finally { inboxBusy = false; }
}
function inboxCard() {
  const n = inboxReview.length; if (!n) return '';
  return `<div class="dcard"><h3>${n === 1 ? 'Paragon do sprawdzenia' : `${n} paragony do sprawdzenia`}<button class="btn sm pri" data-act="inbox-open">Sprawdź</button></h3><div class="sub">Ze skrótu „Do Domownika”. Nie wszystko udało się odczytać na pewno – zerknij i zapisz.</div></div>`;
}
function openInbox() {
  const x = inboxReview[0]; if (!x) return;
  setTab('wydatki');
  ui.sheet = x.error ? { type: 'rimport', inboxId: x.id, retry: true, why: x.why, fkind: x.kind, fsize: x.size, error: 'Nie udało się odczytać tego pliku ze skrótu. Spróbuj jeszcze raz – a jeśli dalej nie wyjdzie, odrzuć go i dodaj paragon ręcznie.' } : { type: 'rimport', draft: x.draft, text: x.text, source: x.source, inboxId: x.id };
  drawSheet();
}
async function inboxDone(id) {
  const i = inboxReview.findIndex(x => x.id === id); if (i >= 0) inboxReview.splice(i, 1);
  await db.from('receipt_inbox').delete().eq('id', id);
  renderAll();
}
// arkusz skrótu: link z kluczem (tylko do wrzucania paragonów) i instrukcja dla aplikacji Skróty
async function openShortcut() {
  ui.sheet = { type: 'shortcut', loading: true }; drawSheet();
  const { data } = await db.rpc('inbox_token_info').then(r => r, () => ({}));
  if (ui.sheet?.type === 'shortcut') { ui.sheet = { type: 'shortcut', info: data || null }; drawSheet(); }
}
function shortcutSheet() {
  const st = ui.sheet;
  const steps = [
    'Otwórz aplikację <b>Skróty</b> i stuknij <b>+</b>, żeby utworzyć nowy skrót.',
    'Dodaj czynność <b>Pobierz zawartość adresu URL</b> i w polu adresu wklej skopiowany link.',
    'Rozwiń tę czynność (strzałka): <b>Metoda</b> → POST, <b>Treść żądania</b> → Plik, a jako plik wybierz <b>Wejście skrótu</b>.',
    'Dodaj czynność <b>Pokaż powiadomienie</b> i wstaw do niej <b>Zawartość adresu URL</b>.',
    'Nazwij skrót <b>Do Domownika</b>, a w jego ustawieniach (ikona ⓘ) włącz <b>Pokaż w arkuszu udostępniania</b> dla typów <b>PDF</b>, <b>Obrazy</b> i <b>Pliki</b> (Pliki są potrzebne dla e-paragonu JSON z Biedronki).',
    'Po zakupach: w aplikacji Biedronki albo Lidla otwórz e-paragon → <b>Udostępnij</b> → <b>Do Domownika</b>. Działa też ze zrzutem ekranu.',
  ];
  return `<div class="sheet-head"><div><h2>Skrót „Do Domownika”</h2><div class="sub" style="margin-top:4px">E-paragon z aplikacji sklepu jednym stuknięciem, bez zdjęć i pobierania plików</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <div class="sec" style="gap:12px">
    ${st.loading ? '<div class="sub">Sprawdzam…</div>' : st.token ? `<div class="box sub" style="word-break:break-all;font-family:var(--f-mono);font-size:12px">${esc(inboxUrl(st.token))}</div><button class="btn pri" data-act="sc-copy">Kopiuj link</button><div class="banner">Link działa tylko do wrzucania paragonów do Waszego domu. Nie udostępniaj go – w razie czego wyłącz skrót niżej.</div>`
      : `<div class="sub">${st.info ? `Skrót na tym telefonie jest podłączony${st.info.last_used_at ? `, ostatnio użyty ${new Date(st.info.last_used_at).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' })}` : ''}. Nowy link wyłączy poprzedni.` : 'Utwórz link i wklej go w skrócie. Paragony zapiszą się same przy najbliższym otwarciu Domownika.'}</div><button class="btn pri" data-act="sc-new">${st.info ? 'Utwórz nowy link' : 'Utwórz link do skrótu'}</button>`}
    <ol class="isteps">${steps.map(s => `<li>${s}</li>`).join('')}</ol>
    <div class="sub">Plik ze skrótu czeka w skrzynce Waszego domu, a po zapisaniu paragonu jest usuwany. Pewne paragony zapisują się bez pytania. Jeśli suma pozycji nie zgadza się z kwotą albo czegoś nie odczytam, zobaczysz kartę „Paragon do sprawdzenia”.</div>
    ${st.info || st.token ? `<button class="btn ghost danger sm" data-act="sc-off" style="align-self:flex-start">Wyłącz skrót</button>` : ''}
  </div>`;
}

/* ---------- OSTATNIE ZMIANY: komunikat po aktualizacji i lista z ostatniego tygodnia ---------- */
// Każda zmiana widoczna dla użytkowników (nie poprawki techniczne) dostaje tu wpis z datą i godziną publikacji.
// Komunikat pokazuje wpisy nowsze niż ostatnio widziane; lista (Więcej → Ostatnie zmiany) tylko z ostatnich 7 dni.
// Wpisy starsze niż tydzień usuwaj stąd przy kolejnej zmianie (aplikacja i tak ich już nie pokazuje).
// Pola: d – data publikacji (czas polski), ic – ikona, t – tytuł, x – opis, go – ekran albo @akcja, hello – część startu Domownika.
const CHANGES = [
  { d: '2027-01-01T12:32', ic: 'spark', t: 'Wygodniej jednym kciukiem', x: 'Zamykanie, pole do wpisywania i „Zapisz” są teraz na dole okna. Okno zamkniesz też, przeciągając je w dół albo gestem „wstecz”. Przełącznik Kuchni i wyszukiwanie są przy dolnym menu.', go: '@list-quick' },
  { d: '2027-01-01T12:12', ic: 'cart', t: 'Ostatnio na liście', x: 'Pod listą zakupów i po stuknięciu + są rzeczy, które ostatnio na niej były. Jedno stuknięcie dopisuje je z poprzednią ilością.', go: 'lista' },
  { d: '2027-01-01T10:43', ic: 'palette', t: 'Nowe kolory i obrazki', x: 'Cieplejsze tło, wyraźniejsze przyciski i kolorowe obrazki przy produktach, zadaniach i przepisach. Poprzednie kolory znajdziesz w Więcej → Wygląd.', go: '@look' },
  { d: '2027-01-01T10:32', ic: 'clean', t: 'Zadania w kolorach domowników', x: 'Kafelek zadania ma teraz odcień osoby, która je wykonuje. Kolor zmienisz w ustawieniach domu: stuknij kółko z inicjałem przy imieniu.', go: 'zadania' },
];
// testy podstawiają własną listę (window.__changes), żeby nie zależeć od bieżących wpisów
const NEWS = window.__changes || CHANGES;
const latestChange = () => NEWS.map(c => c.d).sort().pop() || '';
const newsNow = () => window.__newsNow || Date.now(); // testy mogą ustawić „teraz”
// ostatnio widziany wpis; dawny zapis liczbowy (komunikat w wersji 1) = widziane wpisy z 6 grudnia do 12:00
function newsSeen() { const v = lsGet('newsSeen', ''); return typeof v === 'number' ? (v >= 1 ? '2026-12-06T12:00' : '') : String(v || ''); }
function changeRow(c) { const k = c.go || ''; return `<button class="mitem" ${k[0] === '@' ? `data-act="news-act" data-k="${k.slice(1)}"` : `data-act="news-go" data-k="${k}"`}>${icon(c.ic)}<span><b>${esc(c.t)}</b><small>${esc(c.x)}</small></span></button>`; }
function newsSheet() {
  const st = ui.sheet, now = newsNow();
  if (st.all) { // Więcej → Ostatnie zmiany: wpisy z 7 dni, dniami
    const list = L.recentChanges(NEWS, now), days = [...new Set(list.map(c => c.d.slice(0, 10)))];
    return `<div class="sheet-head"><div><h2>Ostatnie zmiany</h2><div class="sub" style="margin-top:4px">Nowości z ostatniego tygodnia</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
    ${days.map(d => `<div class="sec"><h4>${esc(L.dayLabel(d, today()))}</h4><div class="news">${list.filter(c => c.d.startsWith(d)).map(changeRow).join('')}</div></div>`).join('') || '<div class="sub">W ostatnim tygodniu nic się nie zmieniło.</div>'}`;
  }
  const list = st.list || [], hello = list.some(c => c.hello);
  return `<div class="sheet-head"><div><span class="pill want">Nowa wersja</span><h2 style="margin-top:8px">${hello ? 'Witaj w Domowniku' : 'Co nowego'}</h2><div class="sub" style="margin-top:4px">${hello ? 'Aplikacja urosła z obiadów na zapas do jednego miejsca na sprawy całego domu. Oto co nowego:' : 'Od Twojej ostatniej wizyty:'}</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <div class="news">${list.map(changeRow).join('')}</div>
  <button class="btn pri" data-act="close" style="width:100%">${hello ? 'Zaczynamy' : 'Super'}</button>`;
}
function showNews(all) {
  const list = L.unseenChanges(NEWS, newsSeen(), newsNow());
  lsSet('newsSeen', latestChange());
  ui.sheet = all ? { type: 'news', all: true } : { type: 'news', list }; drawSheet(); renderMore();
}

/* ---------- PRICES ---------- */
function renderStores() {
  const runs = S.scrape_runs || [];
  // stan gazetek: jedna cienka linia na sklep (kropka: zielona – aktualna, bursztynowa – poprzednia, czerwona – błąd)
  $('#pstores').innerHTML = `<div class="stl">${STORES.map(s => {
    const ok = runs.find(r => r.store === s.k && r.status === 'ok'), last = runs.find(r => r.store === s.k);
    const err = last && last.status !== 'ok', warn = last?.status === 'ostrzezenie';
    const state = warn ? 'warn' : !ok ? (err ? 'err' : 'none') : err ? 'err' : 'ok';
    const txt = warn ? `mniej ofert niż zwykle${ok ? ` – gazetka do ${dPL(ok.valid_to)}` : ''}` : !ok ? (err ? 'nie udało się pobrać' : 'jeszcze nie pobrano')
      : `do ${dPL(ok.valid_to)} · ${nOpen(ok.matched, 'oferta', 'oferty', 'ofert')}${err ? ' · ostatnia próba: błąd' : ''}`;
    return `<div class="stl-r"><span class="dot ${state}" aria-hidden="true"></span><b class="store ${s.k}">${s.n}</b><span>${txt}</span></div>`;
  }).join('')}</div>`;
  $('#pm-offers').setAttribute('aria-pressed', ui.pmode === 'offers'); $('#pm-table').setAttribute('aria-pressed', ui.pmode === 'table');
}
function renderPrices() {
  renderStores();
  const box = $('#plist'), q = ui.pq.trim().toLowerCase();
  if (ui.pmode === 'offers') {
    // szukamy w nazwie oferty i produktu; gdy coś pasuje całym słowem („sok”), pomijamy trafienia w środku innych słów („Sokołów”)
    const fq = fold(q), hay = o => fold(o.name + ' ' + (S.products[o.product_id]?.name || ''));
    const bad = o => { const b = S.bad?.[o.product_id]?.[o.store]; return b && Math.abs(+b.price - +(o.price_for_pack ?? o.price)) < 0.005; };
    let offs = (S.offers || []).filter(o => !bad(o) && (!q || hay(o).includes(fq)));
    if (q) { const re = new RegExp(`(^|[^a-z0-9])${fq.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`); const whole = offs.filter(o => re.test(hay(o))); if (whole.length) offs = whole; }
    if (!offs.length) { box.innerHTML = `<div class="empty"><h3>${q ? 'Brak takich ofert' : 'Brak promocji'}</h3><div>${q ? 'Spróbuj innej nazwy.' : 'Promocje pojawią się po pierwszym automatycznym pobraniu ofert (codziennie rano).'}</div></div>`; return; }
    box.innerHTML = STORES.map(s => {
      const os = offs.filter(o => o.store === s.k).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
      if (!os.length) return '';
      return `<div class="grp"><div class="grp-h"><h3 class="store ${s.k}">${s.n}</h3><span class="sub">${nOpen(os.length, 'oferta', 'oferty', 'ofert')}</span></div>${os.map(o => `<div class="offer wi"${S.products[o.product_id] ? ` data-act="price" data-pid="${esc(o.product_id)}" data-s="${o.store}" role="button" tabindex="0"` : ''}>${itemPic(S.products[o.product_id]?.name || o.name, S.products[o.product_id])}<div class="nm">${esc(S.products[o.product_id]?.name || o.name)}<small>${esc(o.name)}${o.unit_info ? ' · ' + esc(o.unit_info) : ''}${o.valid_from || o.valid_to ? ` · ${dPL(o.valid_from)}–${dPL(o.valid_to)}` : ''}${o.note ? ' · ' + esc(o.note) : ''}</small></div><div class="pr">${o.price != null ? zs(o.price) + ' zł' : ''}${o.regular ? `<small>${zs(o.regular)} zł</small>` : ''}</div></div>`).join('')}</div>`;
    }).join('');
    return;
  }
  const all = Object.values(S.products).filter(p => !q || p.name.toLowerCase().includes(q));
  const priced = all.filter(p => !p.pantry), pantry = all.filter(p => p.pantry);
  // kolumny: trzy główne sklepy oraz Intermarché i Rossmann, jeśli mają ceny któregoś z pokazanych produktów
  const vis = SK.filter(s => MAIN_STORES.includes(s) || priced.some(p => L.priceOf(p.id, s)));
  let h = `<div class="sub">Czerwone ceny pochodzą z aktualnych ofert sklepów. „Gazetka” to cena regularna przekreślona w ostatniej gazetce, a „szac.” to cena orientacyjna: stuknij, żeby wpisać prawdziwą. Wpisane ceny widzi tylko Wasz dom.</div><div class="ptable" style="--nst:${vis.length};--stw:${vis.length > 3 ? 52 : 64}px"><div class="prow head"><span>Produkt</span>${vis.map(k => `<span class="store ${k}" style="text-align:center">${k === 'i' ? 'Inter­marché' : SN[k]}</span>`).join('')}</div>`;
  const cats = [...new Set([...PCATS, ...priced.map(p => p.cat || 'inne')])];
  for (const c of cats) {
    const ps = priced.filter(p => (p.cat || 'inne') === c).sort((a, b) => a.name.localeCompare(b.name, 'pl')); if (!ps.length) continue;
    h += `<div class="prow cat">${esc(c)}</div>` + ps.map(p => {
      const vals = vis.map(s => L.priceOf(p.id, s)), have = vals.filter(Boolean), min = Math.min(...have.map(v => v.p));
      return `<div class="prow"><div class="nm">${esc(p.name)}<small>${p.loose ? 'za kg' : fmtPack(p)}</small></div>${vis.map((s, i) => {
        const v = vals[i];
        const cls = !v ? 'none' : v.promo ? 'promo' : (v.p === min && have.length > 1 ? 'cheap' : '');
        const tag = !v ? '' : v.promo ? (v.until ? 'do ' + dPL(v.until) : v.habit ? 'stała promo' : v.src === 'paragon' ? 'promo z paragonu' : 'promo') : v.src === 'paragon' ? 'paragon' : v.own ? 'Wasza' : v.rsrc === 'gazetka' ? 'gazetka' : 'szac.';
        return `<button class="pc ${cls}" data-act="price" data-pid="${esc(p.id)}" data-s="${s}">${v ? zs(v.p) : '+'}<small>${tag}</small></button>`;
      }).join('')}</div>`;
    }).join('');
  }
  h += '</div>';
  if (pantry.length) h += `<details><summary>Spiżarnia (${pantry.length}) · bez liczenia kosztu</summary><div class="sub">${pantry.map(p => esc(p.name)).join(', ')}</div></details>`;
  box.innerHTML = h;
}
function priceSheet() {
  const { pid, s } = ui.sheet, p = S.products[pid]; if (!p) return closeSheet(); const v = L.priceOf(pid, s), row = { regular: v?.regular ?? (v && !v.promo ? v.p : null) };
  return `<div class="sheet-head"><div><h2>${esc(p.name)}</h2><div class="sub" style="margin-top:4px">cena regularna ${p.loose ? 'za 1 kg' : 'za opakowanie ' + fmtPack(p)}</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-price" class="sec" style="gap:12px">
   <div class="chips">${SK.map(k => `<button type="button" class="chip" data-act="price" data-pid="${esc(pid)}" data-s="${k}" aria-pressed="${k === s}">${SN[k]}</button>`).join('')}</div>
   ${v?.promo ? `<div class="banner">Teraz w promocji: <b>${zs(v.p)} zł</b>${v.until ? ' do ' + dPL(v.until) : ''}${v.note ? ' · ' + esc(v.note) : ''}. ${v.src === 'paragon' ? 'Ta cena jest z Waszych paragonów.' : 'Promocje aktualizują się same z gazetek.'}</div>` : ''}
   ${v?.promo && v.src !== 'paragon' ? `<button class="btn" type="button" data-act="bad-offer" data-pid="${esc(pid)}" data-s="${s}">Zła cena albo inny produkt? Nie licz tej promocji</button>` : ''}
   ${L.hiddenOffer(pid, s) ? `<div class="banner">Promocja <b>${zs(+S.prices[pid][s].promo)} zł</b> oznaczona jako błędna, nie liczę jej. <button class="btn sm" type="button" data-act="bad-undo" data-pid="${esc(pid)}" data-s="${s}">Przywróć</button></div>` : ''}
   <div class="field"><label for="pp">Cena regularna (zł)</label><input class="input" id="pp" inputmode="decimal" value="${row.regular != null ? String(row.regular).replace('.', ',') : ''}" placeholder="np. 6,99"></div>
   <button class="btn pri" type="submit">Zapisz cenę</button></form>
  ${historyHtml(pid)}`;
}
function savePrice() {
  const { pid, s } = ui.sheet, v = L.parsePL($('#pp').value); if (v == null || !(v > 0 && v < 10000)) return toast('Wpisz cenę, np. 6,99');
  closeSheet();
  write({ t: 'hh_prices', kind: 'upsert', rows: [{ product_id: pid, store: s, regular: v, src: 'ręcznie', seen_on: L.today(), updated_at: new Date().toISOString() }] }, 'Zapisano cenę');
}

/* ---------- WYDATKI: paragony, budżet, analizy ---------- */
const MONTHS = ['styczeń', 'luty', 'marzec', 'kwiecień', 'maj', 'czerwiec', 'lipiec', 'sierpień', 'wrzesień', 'październik', 'listopad', 'grudzień'];
const shiftMonth = (m, d) => { const [y, mo] = m.split('-').map(Number); const t = new Date(y, mo - 1 + d, 1); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`; };
const monthName = m => { const [y, mo] = m.split('-').map(Number); return `${MONTHS[mo - 1]} ${y}`; };
const STORE_OPTS = Object.entries(RC.STORE_NAMES);
const paragonow = n => `${n} ${n === 1 ? 'paragon' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'paragony' : 'paragonów'}`;
const CAT_NAMES = ['Mięso i ryby', 'Nabiał', 'Warzywa i owoce', 'Pieczywo', 'Mrożonki', 'Spiżarnia', 'Napoje', 'Słodycze i przekąski', 'Alkohol', 'Chemia i higiena', 'Dziecko i zwierzęta', 'Dom', 'Inne'];
const bars = (rows, max) => `<div class="bars">${rows.map(([n, v, cls]) => `<div class="bar"><span class="${cls || ''}">${esc(n)}</span><b>${zs(v)} zł</b><span class="t"><i style="width:${Math.max(2, Math.round(v / max * 100))}%"></i></span></div>`).join('')}</div>`;

function renderSpend() {
  const box = $('#wlist'); if (!box) return;
  const recs = S.receipts.filter(r => (r.bought_on || '').startsWith(ui.month));
  const spent = recs.reduce((t, r) => t + +r.total, 0), budget = +S.settings.budget || 0;
  { const [y, mo] = ui.month.split('-').map(Number), last = new Date(y, mo, 0).getDate();
    const wk = [[1, 7], [8, 14], [15, 21], [22, last]].map(([a, b]) => ({ a, b, v: recs.filter(r => { const d = +String(r.bought_on).slice(8, 10); return d >= a && d <= b; }).reduce((t, r) => t + +r.total, 0) }));
    const mx = Math.max(...wk.map(x => x.v), 1), tdy = today(), cur = tdy.startsWith(ui.month) ? +tdy.slice(8, 10) : 0;
    $('#wchart').innerHTML = recs.length ? wk.map(x => `<div class="wk ${cur >= x.a && cur <= x.b ? 'now' : ''}"><small class="num">${x.v ? Math.round(x.v) + ' zł' : ''}</small><i style="height:${Math.max(4, Math.round(x.v / mx * 64))}px"></i><span>${x.a}–${x.b}</span></div>`).join('') : '';
    $('#wsub').textContent = recs.length ? `${monthName(ui.month)} · ${zl(spent)}` : 'Z paragonów Waszego domu'; }
  const scRow = isAndroid
    ? `<div class="sc-row"><span class="sub">E-paragon z aplikacji sklepu: „Udostępnij” → <b>Domownik</b>${isStandalone() ? '' : ' (działa, gdy Domownik jest dodany do ekranu głównego z Chrome)'}</span></div>`
    : `<div class="sc-row"><button class="btn sm" data-act="shortcut">Skrót „Do Domownika”</button><span class="sub">e-paragony jednym stuknięciem</span></div>`;
  let h = inboxCard() + scRow + `<div class="month"><button data-act="month" data-d="-1" aria-label="Poprzedni miesiąc">‹</button><b>${monthName(ui.month)}</b><button data-act="month" data-d="1" aria-label="Następny miesiąc">›</button></div>`;
  const pct = budget ? spent / budget : 0;
  h += `<div class="budget"><div class="row" style="justify-content:space-between;align-items:baseline"><span class="big num">${zl(spent)}</span><button class="btn sm" data-act="budget">${budget ? 'Budżet ' + zs(budget) + ' zł' : 'Ustaw budżet'}</button></div>
    ${budget ? `<div class="meter ${pct > 1 ? 'over' : pct > 0.85 ? 'warn' : ''}"><i style="width:${Math.min(100, pct * 100)}%"></i></div><div class="sub">${pct > 1 ? `Budżet przekroczony o ${zl(spent - budget)}` : `Zostało ${zl(budget - spent)}`} · ${paragonow(recs.length)}</div>` : `<div class="sub">${paragonow(recs.length)} w tym miesiącu</div>`}</div>`;
  if (!S.receipts.length) {
    h += `<div class="empty"><h3>Dodaj pierwszy paragon</h3><ol class="steps">
      <li><b>E-paragon z aplikacji sklepu</b><span>${isAndroid ? 'Biedronka, Lidl: „Udostępnij” → Domownik' : 'Biedronka, Lidl: udostępnij do skrótu „Do Domownika”'}</span></li>
      <li><b>Zrzut ekranu albo PDF</b><span>długi paragon złapiesz w kilku zrzutach</span></li>
      <li><b>Zdjęcie papierowego paragonu</b><span>telefon sam odczyta pozycje i ceny</span></li></ol>
      <label class="btn pri" for="rfile">+ Paragon</label><div class="sub">Paragon dodany tutaj odczytuje telefon, bez wysyłania pliku. Pliki ze skrótu czekają w skrzynce Waszego domu tylko do odczytu, potem są usuwane.</div></div>`;
    box.innerHTML = h; return;
  }
  if (recs.length) {
    const byStore = {}; recs.forEach(r => byStore[r.store_name] = (byStore[r.store_name] || 0) + +r.total);
    const ids = new Set(recs.map(r => r.id)), byCat = {};
    S.receipt_items.filter(i => ids.has(i.receipt_id)).forEach(i => byCat[i.category || 'Inne'] = (byCat[i.category || 'Inne'] || 0) + +i.total);
    const ss = Object.entries(byStore).sort((a, b) => b[1] - a[1]), cs = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const codeOf = Object.fromEntries(STORE_OPTS.map(([k, n]) => [n, k]));
    h += `<div class="sec"><h4>Sklepy</h4><div class="box">${bars(ss.map(([n, v]) => [n, v, 'store ' + (codeOf[n] || '')]), ss[0][1])}</div></div>`;
    if (cs.length) h += `<div class="sec"><h4>Kategorie</h4><div class="box">${bars(cs, cs[0][1])}</div></div>`;
  }
  h += `<div class="grp"><div class="grp-h"><h3>Paragony</h3><span class="sub">${recs.length ? monthName(ui.month) : 'brak w tym miesiącu'}</span></div>${recs.map(r => {
    const n = S.receipt_items.filter(i => i.receipt_id === r.id).length;
    return `<button class="rc" data-act="open-receipt" data-id="${esc(r.id)}"><span class="d">${dPL(r.bought_on)}</span><span><span class="store ${esc(r.store)}">${esc(r.store_name)}</span><span class="sub"> · ${n} poz.${r.member ? ' · ' + esc(r.member) : ''}</span></span><b>${zs(+r.total)}</b></button>`;
  }).join('')}</div>`;
  box.innerHTML = h;
}

function budgetSheet() {
  return `<div class="sheet-head"><div><h2>Budżet na zakupy</h2><div class="sub" style="margin-top:4px">Miesięczny limit dla całego domu</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-budget" class="sec" style="gap:12px"><div class="field"><label for="b-val">Kwota na miesiąc (zł)</label><input class="input" id="b-val" inputmode="decimal" value="${S.settings.budget ? String(S.settings.budget).replace('.', ',') : ''}" placeholder="np. 1500"></div>
  <button class="btn pri" type="submit">Zapisz</button></form>`;
}
function saveBudget() {
  const v = L.parsePL($('#b-val').value);
  if (v != null && !(v >= 0 && v < 1000000)) return toast('Wpisz kwotę mniejszą niż milion zł.');
  closeSheet();
  write({ t: 'hh_settings', kind: 'upsert', rows: [{ budget: v }] }, 'Zapisano budżet');
}

// Odczyt wybranych plików: PDF → tekst; zdjęcia/zrzuty → OCR w telefonie. Kilka zrzutów = jeden paragon.
async function importReceipt(files) {
  setTab('wydatki');
  ui.sheet = { type: 'rimport', busy: true, progress: 0, msg: 'Wczytuję narzędzia do odczytu…' }; drawSheet();
  try {
    const texts = [];
    for (const [i, f] of files.entries()) {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) { ui.sheet.msg = 'Czytam PDF…'; drawSheet(); texts.push(await RC.pdfText(f, p => { if (ui.sheet?.type !== 'rimport') return; ui.sheet.msg = 'Rozpoznaję tekst z PDF…'; const b = $('#rprog'); if (b) b.style.width = Math.round(p * 100) + '%'; else drawSheet(); })); }
      else {
        ui.sheet.msg = files.length > 1 ? `Rozpoznaję tekst (${i + 1} z ${files.length})…` : 'Rozpoznaję tekst…'; drawSheet();
        texts.push(await RC.imageText(f, p => { if (ui.sheet?.type !== 'rimport') return; ui.sheet.progress = (i + p) / files.length; const b = $('#rprog'); if (b) b.style.width = Math.round(ui.sheet.progress * 100) + '%'; }));
      }
    }
    const text = files.length > 1 ? RC.joinShots(texts) : texts.join('\n');
    const r = await enrichDraft(text);
    ui.sheet = { type: 'rimport', draft: r, text, source: files.some(f => /pdf/i.test(f.type)) ? 'pdf' : 'zdjęcie' };
  } catch (e) {
    console.error(e);
    ui.sheet = { type: 'rimport', error: navigator.onLine ? 'Nie udało się odczytać paragonu. Spróbuj wyraźniejszego zrzutu albo pliku PDF.' : 'Do pierwszego odczytu potrzebny jest internet (telefon pobiera narzędzie do rozpoznawania tekstu).' };
  }
  drawSheet();
}
function readForm() {
  const d = ui.sheet?.draft; if (!d || !$('#r-store')) return;
  d.store = $('#r-store').value; d.store_name = RC.STORE_NAMES[d.store] || d.store_name; d.bought_on = $('#r-date').value || d.bought_on; d.total = L.parsePL($('#r-total').value) ?? d.total;
  d.items.forEach((it, i) => { const n = $('#ri-n' + i), v = $('#ri-v' + i), c = $('#ri-c' + i); if (n) it.name = n.value; if (v) it.total = L.parsePL(v.value) ?? 0; if (c) it.category = c.value; });
}
function importSheet() {
  const st = ui.sheet;
  const head = t => `<div class="sheet-head"><div><h2>${t}</h2></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>`;
  if (st.error) return head('Paragon') + `<div class="banner">${esc(st.error)}</div>${st.retry ? `<button class="btn pri" data-act="inbox-retry">Spróbuj ponownie</button>` : ''}${st.inboxId ? `<button class="btn danger" data-act="inbox-drop">Odrzuć plik ze skrótu</button>` : ''}<label class="btn${st.retry ? '' : ' pri'}" for="rfile">Wybierz inny plik</label>${st.why ? `<button class="btn ghost sm" data-act="rerr-send" style="align-self:flex-start">Wyślij szczegóły błędu autorowi aplikacji</button>` : ''}`;
  if (st.busy) return head('Odczytuję paragon') + `<div class="sec"><div class="sub">${esc(st.msg)}</div><div class="prog"><i id="rprog" style="width:${Math.round((st.progress || 0) * 100)}%"></i></div><div class="sub">Pierwszy odczyt zdjęcia trwa dłużej: telefon pobiera narzędzie do rozpoznawania polskiego tekstu (ok. 2 MB).</div></div>`;
  const d = st.draft, sum = d.items.reduce((t, i) => t + (+i.total || 0), 0);
  const dup = S.receipts.find(r => r.store === d.store && r.bought_on === d.bought_on && Math.abs(+r.total - +d.total) < 0.01);
  const diff = Math.abs(sum - (+d.total || 0));
  return head('Sprawdź paragon') + `
  <div class="sub">Popraw, jeśli coś się nie zgadza, i zapisz.${d.items.some(i => i.product_id) ? ' Ceny produktów z przepisów trafią do Waszych cen.' : ''}</div>
  <div class="grid2"><div class="field"><label for="r-store">Sklep</label><select class="input" id="r-store">${STORE_OPTS.map(([k, n]) => `<option value="${k}" ${k === d.store ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
  <div class="field"><label for="r-date">Data</label><input class="input" id="r-date" type="date" value="${esc(d.bought_on || '')}"></div></div>
  <div class="field"><label for="r-total">Do zapłaty (zł)</label><input class="input" id="r-total" inputmode="decimal" value="${String(d.total ?? '').replace('.', ',')}"></div>
  ${dup ? `<div class="warnbox">Ten paragon chyba już jest: ${esc(dup.store_name)}, ${dPL(dup.bought_on)}, ${zs(+dup.total)} zł.</div>` : ''}
  ${!d.items.length ? `<div class="warnbox">Nie rozpoznałem pozycji. Możesz dopisać je ręcznie albo spróbować wyraźniejszego zrzutu.</div>` : diff > 0.05 ? `<div class="warnbox">Suma pozycji (${zs(sum)} zł) różni się od kwoty do zapłaty o ${zs(diff)} zł. Sprawdź ceny poniżej.</div>` : `<div class="sub" style="color:var(--good)">✓ Suma pozycji zgadza się z paragonem</div>`}
  <div class="box" style="padding-block:4px">${d.items.map((it, i) => {
    const p = S.products[it.product_id];
    return `<div class="ri"><input class="input" id="ri-n${i}" value="${esc(it.name)}" aria-label="Nazwa">${it.raw && it.raw !== it.name ? `<small class="raw">${it.learned ? 'zapamiętane' : 'rozwinięte'} z „${esc(it.raw)}”</small>` : ''}<input class="input num" id="ri-v${i}" inputmode="decimal" value="${String(it.total).replace('.', ',')}" aria-label="Kwota"><button class="x" data-act="ri-del" data-i="${i}" aria-label="Usuń pozycję">✕</button>
      <div class="meta">${it.qty !== 1 ? `<span>${num(it.qty, 3)} ${it.weighed ? 'kg' : 'szt.'} × ${zs(it.unit_price)}</span>` : ''}${it.discount ? `<span style="color:var(--promo)">rabat ${zs(it.discount)}</span>` : ''}${p ? `<span class="pill want">${esc(p.name)}</span>` : ''}<select class="input" id="ri-c${i}" aria-label="Kategoria">${CAT_NAMES.map(c => `<option ${c === it.category ? 'selected' : ''}>${c}</option>`).join('')}</select></div></div>`;
  }).join('')}</div>
  <button class="btn sm ghost" data-act="ri-add" style="align-self:flex-start">+ Dodaj pozycję</button>
  <button class="btn pri" data-act="save-receipt">Zapisz paragon</button>${st.inboxId ? `<button class="btn ghost danger sm" data-act="inbox-drop" style="align-self:flex-start">Odrzuć (nie zapisuj)</button>` : ''}
  ${st.text ? `<button class="btn ghost sm" data-act="rtext-send" style="align-self:flex-start">Źle odczytany? Wyślij odczyt autorowi aplikacji</button>` : ''}
  <details><summary class="sub">Odczytany tekst</summary><pre class="sub" style="white-space:pre-wrap;font-size:11.5px">${esc(st.text || '')}</pre></details>`;
}
async function saveReceipt() {
  readForm(); const d = ui.sheet.draft, src = ui.sheet.source, inboxId = ui.sheet.inboxId;
  if (!d.bought_on) return toast('Wpisz datę zakupów.');
  if (!(+d.total > 0)) return toast('Wpisz kwotę do zapłaty.');
  if (!(+d.total < 100000)) return toast('Kwota do zapłaty wygląda na błędną.');
  ui.month = d.bought_on.slice(0, 7); closeSheet();
  saveDraft(d, src);
  if (inboxId) inboxDone(inboxId);
}
// zapis szkicu paragonu (ręcznie sprawdzonego albo pewnego ze skrótu)
function saveDraft(d, src, member = ui.member) {
  const id = newId();
  const items = d.items.filter(i => i.name.trim() && +i.total > 0 && +i.total < 100000).map(i => ({ id: newId(), receipt_id: id, name: i.name.trim().slice(0, 120), qty: +i.qty > 0 && +i.qty < 10000 ? +i.qty : 1, weighed: !!i.weighed, unit_price: i.unit_price ?? null, total: +i.total, discount: +i.discount > 0 ? +i.discount : 0, product_id: i.product_id || null, category: (i.category || 'Inne').slice(0, 40) }));
  // prawdziwe ceny regularne (bez rabatu) dla produktów z katalogu w Biedronce, Lidlu i Kauflandzie
  const prices = [];
  if (SK.includes(d.store)) for (const i of items) {
    const p = S.products[i.product_id]; if (!p) continue;
    const ref = SK.map(s => S.prices[p.id]?.[s]?.regular).filter(Boolean).map(Number), avg = ref.length ? ref.reduce((a, b) => a + b) / ref.length : null;
    const v = RC.packPrice({ ...i, discount: 0 }, p, avg); if (v == null) continue;
    const cur = S.hhp[p.id]?.[d.store];
    if (cur?.seen_on && cur.seen_on > d.bought_on) continue;
    // cena po rabacie z paragonu (np. filet w promocji) – pokazujemy ją przez kilka dni jako promocję w tym sklepie
    const pv = i.discount > 0 ? RC.packPrice(i, p, avg) : null, promo = pv != null && pv < v - 0.005 ? pv : null;
    if (!prices.some(x => x.product_id === p.id)) prices.push({ product_id: p.id, store: d.store, regular: v, promo, promo_on: promo != null ? d.bought_on : null, src: 'paragon', seen_on: d.bought_on, updated_at: new Date().toISOString() });
  }
  // trzy zapisy w kolejności (paragon, pozycje, ceny); bez internetu czekają w telefonie
  const ops = [{ t: 'receipts', kind: 'insert', rows: [{ id, store: String(d.store).slice(0, 10), store_name: String(RC.STORE_NAMES[d.store] || d.store_name || 'Inny sklep').slice(0, 60), bought_on: d.bought_on, total: +d.total, source: src, member: member || null }] }];
  if (items.length) ops.push({ t: 'receipt_items', kind: 'insert', rows: items });
  // nauka nazw: każda poprawiona nazwa albo kategoria pozycji zapamiętuje się dla skrótu z paragonu (u wszystkich domowników)
  if (house.id) {
    const learn = [], now = new Date().toISOString();
    for (const it of d.items) {
      if (!it.raw || !it.name.trim() || !it.auto) continue;
      const name = it.name.trim().replace(/[<>{}]/g, ' ').slice(0, 120), raw = RC.aliasKey(it.raw);
      if (raw.length < 2 || (name === it.auto.name && it.category === it.auto.category)) continue;
      learn.push({ household_id: house.id, raw, name, category: it.category || null, updated_at: now });
    }
    if (learn.length) ops.push({ t: 'hh_aliases', kind: 'upsert', rows: [...new Map(learn.map(x => [x.raw, x])).values()] });
  }
  if (prices.length) ops.push({ t: 'hh_prices', kind: 'upsert', rows: prices });
  write(ops, `Zapisano paragon${prices.length ? ` · zaktualizowano ${prices.length} cen` : ''}`);
}
function receiptSheet() {
  const r = S.receipts.find(x => x.id === ui.sheet.id); if (!r) return closeSheet();
  const items = S.receipt_items.filter(i => i.receipt_id === r.id);
  return `<div class="sheet-head"><div><h2>${esc(r.store_name)} · ${zs(+r.total)} zł</h2><div class="sub" style="margin-top:4px">${dPL(r.bought_on)}.${r.bought_on.slice(0, 4)}${r.member ? ' · dodał(a): ' + esc(r.member) : ''}</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <div class="box" style="padding-block:4px"><ul class="ing">${items.map(i => `<li><span class="nm">${esc(i.name)}<small>${esc(i.category || 'Inne')}${+i.qty !== 1 ? ` · ${num(+i.qty, 3)} ${i.weighed ? 'kg' : 'szt.'} × ${zs(+i.unit_price)}` : ''}${+i.discount ? ` · rabat ${zs(+i.discount)}` : ''}</small></span><span class="q">${zs(+i.total)}</span></li>`).join('') || '<li class="sub">Brak pozycji</li>'}</ul></div>
  ${ui.sheet.confirmDel ? `<div class="row"><span class="sub">Usunąć ten paragon?</span><button class="btn sm danger" data-act="del-receipt">Tak, usuń</button></div>` : `<button class="btn sm ghost danger" data-act="ask-del-receipt" style="align-self:flex-start">Usuń paragon</button>`}`;
}
// Historia cen produktu z Waszych paragonów (w okienku ceny).
function historyHtml(pid) {
  const rec = Object.fromEntries(S.receipts.map(r => [r.id, r]));
  const rows = S.receipt_items.filter(i => i.product_id === pid && rec[i.receipt_id]).map(i => ({ i, r: rec[i.receipt_id] })).sort((a, b) => b.r.bought_on.localeCompare(a.r.bought_on)).slice(0, 12);
  if (!rows.length) return '';
  return `<div class="sec"><h4>Wasze zakupy</h4><div class="box" style="padding-block:4px"><ul class="ing">${rows.map(({ i, r }) => `<li><span class="nm">${dPL(r.bought_on)} · <span class="store ${esc(r.store)}">${esc(r.store_name)}</span><small>${esc(i.name)}</small></span><span class="q">${+i.qty !== 1 ? zs(+i.unit_price) + (i.weighed ? '/kg' : '/szt.') : zs(+i.total) + ' zł'}</span></li>`).join('')}</ul></div></div>`;
}

/* ---------- sheet & routing ---------- */
function drawSheet() {
  const st = ui.sheet, el = $('#sheet'), inn = $('#sheet-in'); if (!st) { el.hidden = true; return; }
  const html = st.type === 'taskq' ? taskqSheet() : st.type === 'listq' ? listqSheet() : st.type === 'stockq' ? stockqSheet() : st.type === 'recipe' ? recipeSheet() : st.type === 'price' ? priceSheet() : st.type === 'look' ? lookSheet() : st.type === 'task' ? taskSheet() : st.type === 'tlistedit' ? tlistEditSheet() : st.type === 'meal' ? mealSheet() : st.type === 'push' ? pushSheet() : st.type === 'news' ? newsSheet() : st.type === 'shortcut' ? shortcutSheet() : st.type === 'reicon' ? reiconSheet() : st.type === 'fb' ? fbSheet() : st.type === 'fbadmin' ? fbAdminSheet() : st.type === 'note' ? noteSheet() : st.type === 'tlistnew' ? tlistSheet() : st.type === 'paste' ? pasteSheet() : st.type === 'ask' ? askSheet() : st.type === 'own' ? ownSheet() : st.type === 'item' ? itemSheet() : st.type === 'rimport' ? importSheet() : st.type === 'receipt' ? receiptSheet() : st.type === 'budget' ? budgetSheet() : whoSheet();
  if (!ui.sheet) return; inn.innerHTML = html; inn.classList.toggle('qa', st.type === 'listq' || st.type === 'stockq'); el.hidden = false; document.body.style.overflow = 'hidden'; fitSheet(); thumbBar(); backGuard();
  if (st.type === 'recipe') drawRecipeDyn();
  if (st.type === 'own') renderOwnPrev();
  if (st.type === 'item' && st.pid) itemHint();
  if (st.type === 'listq') renderSugg();
  const qf = { taskq: '#task-q', listq: '#manual', stockq: '#stock-q' }[st.type]; if (qf) $(qf)?.focus();
}
/* Obsługa jednym kciukiem: zamykanie i główny przycisk arkusza są w pasku na dole (nad klawiaturą), a nie u góry ekranu. */
function thumbBar() {
  const inn = $('#sheet-in'), x = inn.querySelector('.sheet-head .x'), out = b => b && !b.closest('.sheet-foot') ? b : null;
  const main = out(inn.querySelector('[data-act="to-list"]')) || out([...inn.querySelectorAll('[data-act="save-receipt"],.btn.pri[data-act="close"],form:not(.row):not([data-form]):not(#f-who):not(#f-task) .btn.pri[type="submit"]')].find(out));
  let f = inn.querySelector('.sheet-foot'); if (!x && !main) return;
  if (!f) { f = document.createElement('div'); f.className = 'sheet-foot'; }
  inn.append(f); if (x) f.prepend(x);
  if (main) { const form = main.closest('form'); if (form?.id) main.setAttribute('form', form.id); main.removeAttribute('style'); f.querySelector('.btn.pri')?.remove(); f.append(main); }
  const c = f.querySelector('.x'); if (c) { const solo = !f.querySelector('.btn.pri'); c.classList.toggle('solo', solo); c.textContent = solo ? 'Zamknij' : '✕'; }
}
/* Gest „wstecz” (przeciągnięcie od krawędzi, przycisk w Androidzie) zamyka otwarte okno zamiast wychodzić z aplikacji. */
let popping = false;
try { history.scrollRestoration = 'manual'; } catch { }
function backGuard() { if (!popping && !history.state?.sheet) history.pushState({ sheet: 1 }, '', location.href); }
function backRelease() { setTimeout(() => { if (!ui.sheet && !popping && history.state?.sheet) { popping = true; history.back(); } }, 350); }
addEventListener('popstate', () => {
  const ours = popping; popping = false;
  if (!$('#app').hidden && TABS.includes(ui.tab) && (ours || ui.sheet) && location.hash !== '#' + ui.tab) history.replaceState(history.state, '', '#' + ui.tab);
  if (ours) { if (ui.sheet) backGuard(); } else if (ui.sheet && !history.state?.sheet) closeSheet();
});
/* Przeciągnięcie okna w dół zamyka je: za nagłówek zawsze, za treść tylko gdy jest przewinięta do góry i nic nie jest wpisane. */
{
  const inn = $('#sheet-in'); let g = null;
  const atTop = n => (getComputedStyle(n).flexDirection === 'column-reverse' ? n.scrollHeight - n.clientHeight + n.scrollTop : n.scrollTop) <= 1;
  const free = t => { for (let n = t; n && n !== inn.parentNode; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY) && !atTop(n)) return false; return true; };
  const typed = () => [...inn.querySelectorAll('input:not([type=checkbox]),textarea')].some(i => i.value !== i.defaultValue);
  const reset = () => { inn.style.transition = inn.style.transform = ''; };
  inn.addEventListener('touchstart', e => {
    const t = e.target; g = null; if (!ui.sheet || e.touches.length !== 1) return;
    if (!t.closest('.sheet-head') && (t.closest('textarea,select,input,.sheet-foot') || !free(t) || (typed() && !inn.classList.contains('qa')))) return;
    g = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: e.timeStamp, d: 0, on: false };
  }, { passive: true });
  inn.addEventListener('touchmove', e => {
    if (!g) return; const dx = e.touches[0].clientX - g.x, dy = e.touches[0].clientY - g.y;
    if (!g.on) { if (!dx && !dy) return; if (e.touches.length > 1 || dy <= 0 || Math.abs(dx) > dy || !e.cancelable) { g = null; return; } g.on = true; inn.style.transition = 'none'; }
    e.preventDefault(); g.d = Math.max(0, dy); inn.style.transform = g.d > 6 ? `translateY(${g.d}px)` : '';
  }, { passive: false });
  const end = e => {
    if (!g) return; const { d, t, on } = g; g = null; if (!on) return;
    const go = e.type === 'touchend' && (d > 120 || (d > 40 && d / Math.max(1, e.timeStamp - t) > .5)), st = ui.sheet;
    inn.style.transition = 'transform .18s ease-out'; inn.style.transform = go ? 'translateY(100%)' : '';
    setTimeout(() => { if (go && ui.sheet === st) closeSheet(); reset(); }, 180);
  };
  inn.addEventListener('touchend', end); inn.addEventListener('touchcancel', end);
}
function whoSheet() {
  const st = ui.sheet;
  return `<div class="sheet-head"><div><h2>${esc(house.name)}</h2><div class="sub" style="margin-top:4px">Ustawienia domu i zaproszenia</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  ${membersHtml(st)}
  <div class="sec"><h4>Zaproś domownika</h4><div class="box sub">Wyślij link osobie, z którą dzielisz dom. Zobaczy Wasze zakupy, zadania, zapasy, plan obiadów, zamrażarkę i tablicę domu. Każdy link jest nowy i ważny 14 dni. Znajomemu z innego domu wyślij zwykły adres aplikacji, żeby założył własny dom.</div>
   <div class="row"><button class="btn pri" type="button" data-act="invite" style="flex:1">Wyślij zaproszenie</button><button class="btn" type="button" data-act="share-app">Adres dla znajomego</button></div></div>
  <form id="f-who" class="sec" style="gap:12px"><h4>Ty i Twój dom</h4>
   <div class="field"><label for="w-name">Twoje imię (widoczne dla domowników)</label><input class="input" id="w-name" value="${esc(ui.member)}" autocomplete="given-name" maxlength="40"></div>
   <div class="field"><label for="w-house">Nazwa domu</label><input class="input" id="w-house" value="${esc(house.name)}" maxlength="60"></div>
   <button class="btn pri" type="submit">Zapisz</button></form>
  ${knownHtml(house.key, 'who')}
  <div class="sec"><h4>Dane domu</h4><div class="box sub">Kopia zakupów, zadań, zapasów, planu obiadów, tablicy domu, zamrażarki, paragonów, cen i ustawień domu w pliku JSON.</div>
   <button class="btn ghost" type="button" data-act="export" style="align-self:flex-start">Pobierz dane domu</button></div>
  <div class="sec"><h4>Ten telefon</h4>${st.confirmLeave ? `<div class="banner">Ten telefon przestanie widzieć dane domu. Wrócisz do niego tylko z linkiem zaproszenia od domownika.${pendingOps.some(o => o.key === house.key) ? ' Uwaga: część zmian nie została jeszcze wysłana i przepadnie.' : ''}</div><div class="row"><button class="btn danger" type="button" data-act="leave">Tak, opuść dom</button><button class="btn" type="button" data-act="cancel-leave">Anuluj</button></div>` : `<button class="btn ghost danger" type="button" data-act="ask-leave">Opuść dom na tym telefonie</button>`}</div>
  <div class="sec"><h4>Usunięcie domu</h4>${st.confirmDelete ? `<div class="banner">Z serwera znikną zakupy, zadania, zapasy, plan obiadów, tablica domu, zamrażarka, paragony, ceny, prośby, powiadomienia i ustawienia domu, a wszyscy domownicy stracą do niego dostęp. Tego nie da się cofnąć.</div><div class="row"><button class="btn danger" type="button" data-act="delete-house">Tak, usuń dom i dane</button><button class="btn" type="button" data-act="cancel-delete">Anuluj</button></div>` : `<button class="btn ghost danger" type="button" data-act="ask-delete" style="align-self:flex-start">Usuń dom i wszystkie jego dane</button>`}</div>`;
}
/* domy zapamiętane na tym telefonie (zaproszenie do innego domu nie kasuje poprzedniego) */
const knownHouses = () => (lsGet('houses', []) || []).filter(h => keyFrom(h?.key));
function remember(h) { lsSet('houses', [{ key: h.key, name: h.name, id: h.id, member: h.member, member_id: h.member_id }, ...knownHouses().filter(x => x.key !== h.key)].slice(0, 8)); }
function forget(key) { lsSet('houses', knownHouses().filter(x => x.key !== key)); }
function knownHtml(exceptKey, where) {
  const hs = knownHouses().filter(h => h.key !== exceptKey); if (!hs.length) return '';
  return `<div class="sec"><h4>${where === 'who' ? 'Inne domy na tym telefonie' : 'Twoje domy na tym telefonie'}</h4><div class="box">${hs.map(h => `<div class="hrow"><b>${esc(h.name)}</b><div class="row"><button class="btn sm pri" type="button" data-act="open-known" data-k="${esc(h.key)}">${where === 'who' ? 'Przełącz' : 'Otwórz'}</button><button class="btn sm ghost" type="button" data-act="forget-known" data-k="${esc(h.key)}" aria-label="Zapomnij ten dom">✕</button></div></div>`).join('')}</div></div>`;
}
function lookSheet() {
  const t = lsGet('theme', 'light'), a = lsGet('accent', 'domowy'), P = window.THEME?.presets || {};
  return `<div class="sheet-head"><div><h2>Wygląd</h2><div class="sub" style="margin-top:4px">Zmiana działa od razu, tylko na tym telefonie</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <div class="sec"><h4>Motyw</h4><div class="chips">${[['light', 'Jasny'], ['dark', 'Ciemny'], ['auto', 'Jak w telefonie']].map(([k, n]) => `<button class="chip" data-act="set-theme" data-k="${k}" aria-pressed="${t === k}">${n}</button>`).join('')}</div></div>
  <div class="sec"><h4>Kolory</h4><div class="swatches">${Object.entries(P).map(([k, p]) => `<button class="sw" data-act="set-accent" data-k="${k}" aria-pressed="${a === k}"><i><b style="background:${p.l[0]}"></b><b style="background:${p.l[1]}"></b></i>${esc(p.n)}</button>`).join('')}</div></div>`;
}
/* iPhone: przy otwartej klawiaturze warstwa arkusza ma dokładnie rozmiar widocznego obszaru nad klawiaturą.
   Bez tego Safari przewija stronę pod spodem przy każdej zmianie treści (np. podpowiedzi przy wpisywaniu) i arkusz skacze. */
const VV = window.visualViewport;
function fitSheet() {
  const el = $('#sheet'); if (!el) return;
  if (!VV) { el.style.top = el.style.height = ''; return; }
  el.classList.toggle('kb', document.documentElement.clientHeight - VV.height > 140); // klawiatura zasłania dolny margines telefonu
  el.style.top = Math.max(0, VV.offsetTop) + 'px'; el.style.height = VV.height + 'px'; el.style.bottom = 'auto';
}
if (VV) { VV.addEventListener('resize', fitSheet); VV.addEventListener('scroll', fitSheet); }
/* ---------- dodawanie: przycisk „+” nad zakładkami i krótkie arkusze ---------- */
const FAB = { przepisy: ['own-new', 'Dodaj własny przepis'], zadania: ['task-quick', 'Dodaj zadanie'], lista: ['list-quick', 'Dopisz do listy zakupów'], zapasy: ['stock-quick', 'Dodaj do zapasów'], tablica: ['note-new', 'Nowa karteczka'], wydatki: ['receipt-add', 'Dodaj paragon'] };
function syncFab() {
  const b = $('#fab'); if (!b) return; const f = FAB[ui.tab];
  b.hidden = !f; if (f) { b.dataset.act = f[0]; b.setAttribute('aria-label', f[1]); }
  document.body.classList.toggle('fab-on', !!f); syncDock();
}
// pasek przy kciuku, obok „+”: przełącznik Kuchni, powrót z podstron i skok do wyszukiwarki
function syncDock() {
  const d = $('#dock'), t = ui.tab; if (!d) return;
  const find = '<button class="dk ic" type="button" data-act="dock-find" aria-label="Szukaj"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg></button>';
  const h = TAB_OF[t] === 'kuchnia' ? `<div class="kseg" role="group" aria-label="Kuchnia">${[['przepisy', 'Przepisy'], ['plan', 'Plan'], ['zamrazarka', 'Zamrażarka']].map(([k, n]) => `<button type="button" data-act="go" data-k="${k}" aria-pressed="${k === t}">${n}</button>`).join('')}</div>${t === 'przepisy' ? find : ''}`
    : TAB_OF[t] === 'wiecej' && t !== 'wiecej' ? `<button class="dk" type="button" data-act="go" data-k="wiecej">‹ Więcej</button>${t === 'ceny' ? find : ''}`
      : t === 'zadania' && ui.tlist ? '<button class="dk" type="button" data-act="tlist" data-k="">‹ Listy</button>' : '';
  if (d.dataset.h !== h) { d.dataset.h = h; d.innerHTML = h; } d.hidden = !h; document.body.classList.toggle('dock-on', !!h);
}
// „Kiedy” w szybkim dodawaniu zadania: dziś, jutro, najbliższy weekend (sobota; w weekend – dziś)
function whenDate(k) {
  const t0 = today(); if (k === 'dzis') return t0; if (k === 'jutro') return L.addDays(t0, 1);
  if (k === 'weekend') { const dow = new Date(t0 + 'T12:00').getDay(); return dow === 6 || dow === 0 ? t0 : L.addDays(t0, 6 - dow); }
  return null;
}
const closeX = '<button type="button" class="x" data-act="close" aria-label="Zamknij">✕</button>';
function taskqSheet() {
  const st = ui.sheet, ms = S.hh_members || [], cur = (S.hh_task_lists || []).find(l => l.id === realList());
  const W = [['dzis', 'Dziś'], ['jutro', 'Jutro'], ['weekend', 'W weekend'], ['', 'Bez terminu']];
  return `<div class="sheet-head"><div><h2>Nowe zadanie</h2>${cur ? `<div class="sub" style="margin-top:4px">lista: ${esc(cur.name)}</div>` : ''}</div></div>
  <form id="f-task" class="sec" style="gap:12px">
  <div class="qlab">Kiedy</div><div class="qchips">${W.map(([k, n]) => `<button type="button" class="chip" data-act="tq-when" data-k="${k}" aria-pressed="${(st.when || '') === k}">${n}</button>`).join('')}</div>
  ${ms.length > 1 ? `<div class="qlab">Kto</div><div class="qchips"><button type="button" class="chip" data-act="tq-who" data-id="" aria-pressed="${!st.who}">Ktokolwiek</button>${ms.map(m => `<button type="button" class="chip" data-act="tq-who" data-id="${esc(m.id)}" aria-pressed="${st.who === m.id}">${esc(m.name)}${m.id === house?.member_id ? ' (Ty)' : ''}</button>`).join('')}</div>` : ''}
  <button type="button" class="btn ghost" data-act="tq-more" style="align-self:flex-start">Więcej opcji: powtarzanie, lista, notatka</button>
  <div class="qbar">${closeX}<input class="input" id="task-q" placeholder="Co trzeba zrobić?" aria-label="Co trzeba zrobić" autocomplete="off" maxlength="200" enterkeyhint="send"><button class="btn pri" type="submit">Dodaj</button></div></form>`;
}
function listqSheet() {
  return `<div class="sheet-head"><div><h2>Dopisz do listy</h2><div class="sub" style="margin-top:4px">Podpowiem, gdzie najtaniej</div></div></div><div class="sugg" id="sugg"></div>
  <form class="row qbar" id="f-manual">${closeX}<input class="input" id="manual" placeholder="np. cebula 0,4" aria-label="Co dopisać" autocomplete="off" maxlength="200" enterkeyhint="send"><button class="btn pri" type="submit">Dodaj</button></form>`;
}
function stockqSheet() {
  return `<div class="sheet-head"><div><h2>Dodaj do zapasów</h2><div class="sub" style="margin-top:4px">Rzeczy, które zawsze mają być w domu</div></div></div><div class="sugg" id="stsugg"></div>
  <form class="row qbar" id="f-stock">${closeX}<input class="input" id="stock-q" placeholder="papier toaletowy, kawa…" aria-label="Co dodać do zapasów" autocomplete="off" maxlength="120" enterkeyhint="send"><button class="btn pri" type="submit">Dodaj</button></form>`;
}
function closeSheet() {
  if (ui.reloadLater) { ui.reloadLater = false; setTimeout(() => location.reload(), 50); } ui.sheet = null; $('#sheet').hidden = true; document.body.style.overflow = ''; backRelease(); }
const TABS = ['dzis', 'lista', 'zadania', 'przepisy', 'plan', 'zamrazarka', 'wiecej', 'wydatki', 'ceny', 'zapasy', 'tablica'];
// widok → zakładka w dolnym menu (Kuchnia = przepisy + zamrażarka, Więcej = wydatki, ceny, ustawienia)
const TAB_OF = { dzis: 'dzis', lista: 'lista', zadania: 'zadania', przepisy: 'kuchnia', plan: 'kuchnia', zamrazarka: 'kuchnia', wiecej: 'wiecej', wydatki: 'wiecej', ceny: 'wiecej', zapasy: 'wiecej', tablica: 'wiecej' };
function setTab(t) {
  if (t === 'kuchnia') t = lsGet('kuchnia', 'przepisy'); // zakładka Kuchnia otwiera ostatnio używany widok
  if (!TABS.includes(t)) t = 'dzis';
  if (TAB_OF[t] === 'kuchnia') lsSet('kuchnia', t);
  if (t === 'zadania' && ui.tab === 'zadania' && ui.tlist) { ui.tlist = null; renderTasks(); scrollTo(0, 0); return; } // ponowne stuknięcie zakładki = powrót do list
  const changed = ui.tab !== t;
  ui.tab = t; document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-current', b.dataset.tab === TAB_OF[t] ? 'page' : 'false'));
  TABS.forEach(v => $('#v-' + v).hidden = v !== t); syncFab(); if (location.hash !== '#' + t) history.replaceState(history.state, '', '#' + t); window.scrollTo(0, 0);
  if (changed && db) renderAll();
}
// Rysujemy tylko widoczny widok (pozostałe przy przełączeniu zakładki) i licznik na zakładce „Lista”.
// koszt porcji liczony raz na wczytanie danych (wyszukiwarka nie przelicza 300 przepisów przy każdej literze)
let costCache = new Map();
const costOf = r => { let c = costCache.get(r.id); if (!c) { c = L.recipeCost(r, 2); costCache.set(r.id, c); } return c; };
let qTimer;
/* słownik produktów do listy zakupów: podpowiedzi przy wpisywaniu */
const fold = t => String(t || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// produkty pasujące do wpisu: po fragmencie nazwy albo po słowach z odmianą („śmietany” → Śmietanka, „cebuli” → Cebula)
function listHits(q) {
  const words = q.replace(/%/g, '').split(/\s+/).filter(Boolean);
  return Object.values(S.products).filter(p => !p.pantry && (fold(p.name).includes(q) || (p.kw || []).some(k => k.includes(q)) || [p.name, ...(p.kw || [])].some(c => L.wordsMatch(words, fold(c)))));
}
// wpis z ilością („cebula czerwona 0,4”, „śmietana 30% 2”): ilość liczymy tylko wtedy, gdy liczba nie jest częścią nazwy („mleko 3,2”, „śmietana 30”)
function readEntry(raw) {
  const q = fold(raw), pq = L.parseQty(raw);
  if (pq.n == null || Object.values(S.products).some(p => !p.pantry && (fold(p.name).includes(q) || (p.kw || []).some(k => k.includes(q))))) return { q, pq: null, text: raw };
  return { q: fold(pq.text), pq, text: pq.text };
}
// „Ostatnio na liście”: jedno stuknięcie dopisuje z ostatnią ilością; w trybie porządków usuwa z podpowiedzi
function recentsHtml(max) {
  const all = L.recents(150); if (!all.length) { ui.recEdit = false; return ''; }
  const xs = all.slice(0, ui.recAll ? 150 : max), ed = ui.recEdit;
  return `<section class="rec" aria-label="Ostatnio na liście"><div class="rec-h"><b>${ed ? 'Stuknij, żeby usunąć z podpowiedzi' : 'Ostatnio na liście'}</b><button type="button" class="btn sm ghost" data-act="rec-edit">${ed ? 'Gotowe' : 'Edytuj'}</button></div><div class="rec-c">${xs.map(r => {
    const p = S.products[r.pid], lab = p && r.qty > 0 ? buyText(p, r.qty) : '', a = ed ? `data-act="rec-del" data-key="${esc(r.key)}"` : p ? `data-act="pick" data-r="1" data-pid="${esc(r.pid)}" data-q="${r.qty || ''}" data-l="${esc(lab)}"` : `data-act="pick-r" data-r="1" data-n="${esc(r.name)}"`;
    return `<button type="button" class="rchip" ${a} aria-label="${ed ? 'Usuń z podpowiedzi' : 'Dopisz'}: ${esc(r.name)}${lab && !ed ? ', ' + esc(lab) : ''}"><i aria-hidden="true">${productPic(r.name, catOfItem(r.name, p))[0]}</i><span>${esc(r.name)}</span><b aria-hidden="true">${ed ? '✕' : '+'}</b></button>`;
  }).join('')}${all.length > xs.length ? `<button type="button" class="rchip more" data-act="rec-all">Pokaż więcej (${all.length - xs.length})</button>` : ''}</div></section>`;
}
// puste pole: rzeczy, które zwykle kupujecie (z paragonów), a których nie ma na liście – jedno stuknięcie dopisuje
function usualsHtml() {
  const up = new Set(L.recents(ui.recAll ? 150 : 16).map(r => r.pid || r.key)); // bez powtórek z „Ostatnio na liście”
  const us = L.usuals(40).filter(u => !up.has(u.pid || '~' + u.name.toLowerCase())).slice(0, 6); if (!us.length) return '';
  return `<section class="rec"><div class="sub" style="padding:2px">Zwykle kupujecie, a nie ma tego na liście:</div>` + us.map(u => {
    const p = S.products[u.pid], best = p && SK.map(s => ({ s, pr: L.priceOf(p.id, s) })).filter(x => x.pr).sort((a, b) => a.pr.p - b.pr.p)[0];
    const lab = p ? buyText(p, u.qty) : u.qty > 1 ? `× ${u.qty}` : '';
    return `<button type="button" class="sg" ${p ? `data-act="pick" data-pid="${esc(u.pid)}" data-q="${u.qty}" data-l="${esc(lab)}"` : `data-act="pick-r" data-n="${esc(u.name + (u.qty > 1 ? ` × ${u.qty}` : ''))}"`}><span><b>${esc(u.name)}${lab ? ` <i class="qtag">${esc(lab)}</i>` : ''}</b><small>ostatnio ${dPL(u.last)}${u.due >= 1 ? ' · chyba pora' : ''}</small></span>${best ? `<span class="sg-p">od ${zl(best.pr.p)}${p.loose ? '/' + (p.unit === 'kg' ? 'kg' : p.unit) : ''}<small class="store ${best.s}">${SN[best.s]}${best.pr.promo ? ' · promocja' : ''}</small></span>` : ''}</button>`;
  }).join('') + '</section>';
}
function redrawRec() { if (ui.sheet?.type === 'listq') renderSugg(); else if (ui.tab === 'lista') renderList(); }
function renderSugg() {
  const box = $('#sugg'); if (!box) return; const raw = $('#manual')?.value.trim() || '';
  if (fold(raw).length < 2) { box.innerHTML = recentsHtml(16) + usualsHtml(); return; }
  const { q, pq } = readEntry(raw); if (q.length < 2) { box.innerHTML = ''; return; }
  const hits = listHits(q)
    .map(p => ({ p, s: fold(p.name).split(/\s+/).includes(q) ? -1 : fold(p.name).startsWith(q) ? 0 : fold(p.name).split(/\s+/).some(w => w.startsWith(q)) ? 1 : fold(p.name).includes(q) ? 2 : 3 }))
    .sort((a, b) => a.s - b.s || a.p.name.localeCompare(b.p.name, 'pl')).slice(0, 6);
  const extra = pq ? ` × ${String(pq.n).replace('.', ',')}${pq.unit ? ' ' + pq.unit : ''}` : '';
  box.innerHTML = hits.map(({ p }) => { const best = SK.map(s => ({ s, pr: L.priceOf(p.id, s) })).filter(x => x.pr).sort((a, b) => a.pr.p - b.pr.p)[0], qf = pq && L.qtyFor(p, pq);
    return `<button type="button" class="sg" data-act="pick" data-pid="${esc(p.id)}"${qf ? ` data-q="${qf.qty}" data-l="${esc(qf.label)}"` : ''}><span><b>${esc(p.name)}${qf ? ` <i class="qtag">${esc(qf.label)}</i>` : ''}</b><small>${p.loose ? 'na wagę' : fmtPack(p)}</small></span>${best ? `<span class="sg-p">od ${zl(best.pr.p)}${p.loose ? '/' + (p.unit === 'kg' ? 'kg' : p.unit) : ''}<small class="store ${best.s}">${SN[best.s]}${best.pr.promo ? ' · promocja' : ''}</small></span>` : ''}</button>`; }).join('')
    + [...receiptDict().values()].filter(r => fold(r.name).includes(q) && !hits.some(h => fold(h.p.name) === fold(r.name))).sort((a, b) => b.n - a.n).slice(0, Math.max(0, 8 - hits.length))
      .map(r => `<button type="button" class="sg" data-act="pick-r" data-n="${esc(r.name + extra)}"><span><b>${esc(r.name)}${pq ? ` <i class="qtag">${esc(extra.slice(3))}</i>` : ''}</b><small>z Waszych paragonów · ${esc(r.category)}</small></span><span class="sg-p">${zl(r.price)}<small class="store ${esc(r.store)}">${esc(r.storeName)} · ${dPL(r.date)}</small></span></button>`).join('')
    + `<div class="sub" style="padding:4px 2px">${pq ? 'Ilość z wpisu dopiszę razem z produktem.' : 'Możesz od razu dopisać ilość, np. „cebula 0,4” albo „śmietanka 2”.'} Nie ma na liście? Stuknij „Dodaj”, dopiszę jako zwykłą pozycję.</div>`;
}
/* ---------- edycja pozycji listy zakupów (ilość bez usuwania i dopisywania od nowa) ---------- */
const itemDocs = pid => S.list_items.filter(x => x.product_id === pid && !x.manual && !x.done); // kupione zostają w spokoju
const qtyLabel = (p, q) => p.unit === 'kg' ? (q < 1 ? `${Math.round(q * 1000)} g` : `${String(+q.toFixed(3)).replace('.', ',')} kg`) : p.unit === 'l' ? (q < 1 ? `${Math.round(q * 1000)} ml` : `${String(+q.toFixed(3)).replace('.', ',')} l`) : `${String(+q.toFixed(2)).replace('.', ',')} ${p.unit === 'szt' ? 'szt.' : p.unit}`;
function readItemQty(p, v) {
  if (!['kg', 'l', 'szt'].includes(p.unit)) v = String(v || '').replace(new RegExp('\\s*' + p.unit + '\\.?$', 'i'), '');
  const m = String(v || '').trim().toLowerCase().replace(/\s+/g, ' ').match(/^(\d+(?:[.,]\d+)?|½|¼)\s*(kg|g|dag|dkg|l|ml|szt|sztuk\w*|op|opak\w*)?\.?$/);
  if (!m) return null;
  const n = m[1] === '½' ? 0.5 : m[1] === '¼' ? 0.25 : parseFloat(m[1].replace(',', '.'));
  const u = !m[2] ? null : /^szt/.test(m[2]) ? 'szt' : /^op/.test(m[2]) ? 'op' : m[2] === 'dkg' ? 'dag' : m[2];
  return L.qtyFor(p, { n, unit: u });
}
function itemSheet() {
  const st = ui.sheet;
  if (st.id) { // pozycja wpisana tekstem („Inne”)
    const m = S.list_items.find(x => x.id === st.id); if (!m) return '<div class="sub">Tej pozycji już nie ma na liście.</div>';
    return `<div class="sheet-head"><div><h2>Zmień pozycję</h2></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
    <form id="f-item-m" class="sec" style="gap:12px"><div class="field"><label for="it-name">Co kupić</label><input class="input" id="it-name" maxlength="200" value="${esc(m.name || '')}" autocomplete="off"></div>
    <div class="row" style="gap:8px"><button class="btn pri" type="submit" style="flex:1">Zapisz</button><button class="btn" type="button" data-act="del-item" data-id="${esc(m.id)}">Usuń z listy</button></div></form>`;
  }
  const p = S.products[st.pid], docs = itemDocs(st.pid); if (!p || !docs.length) return '<div class="sub">Tej pozycji już nie ma na liście.</div>';
  const total = docs.reduce((t, x) => t + (+x.qty || 0), 0), rec = docs.filter(x => x.recipe_id);
  const step = +p.pack || (p.unit === 'szt' ? 1 : 0.1);
  return `<div class="sheet-head"><div><h2>${esc(p.name)}</h2><div class="sub" style="margin-top:4px">Teraz na liście: ${total > 0 ? buyText(p, total) : 'bez ilości'}</div></div><button class="x" data-act="close" aria-label="Zamknij">✕</button></div>
  <form id="f-item" class="sec" style="gap:12px">
   <div class="field"><label for="it-q">Ile kupić</label>
    <div class="row" style="gap:8px;align-items:center"><button class="round" type="button" data-act="it-step" data-k="-1" aria-label="Mniej">−</button><input class="input" id="it-q" inputmode="decimal" autocomplete="off" value="${total > 0 ? esc(qtyLabel(p, total)) : ''}" placeholder="${p.unit === 'kg' ? 'np. 0,5 kg albo 400 g' : p.unit === 'l' ? 'np. 1 l albo 500 ml' : 'np. 2'}" style="flex:1;text-align:center"><button class="round" type="button" data-act="it-step" data-k="1" aria-label="Więcej">+</button></div>
    <div class="sub" id="it-hint"></div></div>
   ${rec.length ? `<div class="sub">W tym z przepisów: ${rec.map(x => `${esc(x.recipe_name || 'przepis')} – ${qtyLabel(p, +x.qty || 0)}`).join(', ')}. Mniejsza ilość zmniejszy je po równo.</div>` : ''}
   ${itemPrices(p)}
   <div class="row" style="gap:8px"><button class="btn pri" type="submit" style="flex:1">Zapisz</button><button class="btn" type="button" data-act="it-del" data-pid="${esc(p.id)}">Usuń z listy</button></div>
  </form>`.replace('data-k="1"', `data-k="1" data-step="${step}"`).replace('data-k="-1"', `data-k="-1" data-step="${step}"`);
}
// ceny tego produktu w sklepach, od najtańszej; stuknięcie otwiera cenę (poprawka, „Zła cena”, historia)
function itemPrices(p) {
  if (p.pantry) return '';
  const xs = SK.map(s => ({ s, pr: L.priceOf(p.id, s) })).filter(x => x.pr).sort((a, b) => a.pr.p - b.pr.p); if (!xs.length) return '';
  return `<div class="grp itp"><div class="grp-h"><h3>Ceny ${p.loose ? 'za ' + (p.unit === 'kg' ? 'kg' : p.unit) : 'za ' + fmtPack(p)}</h3><span class="sub">stuknij, żeby poprawić</span></div>${xs.map(({ s, pr }) => `<button type="button" class="itp-r" data-act="price" data-pid="${esc(p.id)}" data-s="${s}"><span class="store ${s}">${SN[s]}</span><small>${pr.promo ? (pr.habit ? 'stała promocja' : pr.src === 'paragon' ? 'promocja z paragonu' : 'promocja' + (L.promoMin(pr.note) > 1 ? ` od ${L.promoMin(pr.note)} ${p.loose ? 'kg' : 'szt.'}` : '') + (pr.until ? ' do ' + dPL(pr.until) : '')) : pr.src === 'paragon' ? 'z paragonu' : pr.own ? 'Wasza cena' : pr.rsrc === 'gazetka' ? 'z gazetki' : 'szacunek'}</small><b class="num${pr.promo ? ' promo' : ''}">${zl(pr.p)}</b></button>`).join('')}</div>`;
}
function itemHint() {
  const p = S.products[ui.sheet?.pid], box = $('#it-hint'); if (!p || !box) return;
  const v = $('#it-q').value.trim(), q = readItemQty(p, v);
  box.textContent = !v ? 'Puste pole: pozycja zostanie bez ilości.' : q ? `Kupisz: ${buyText(p, q.qty)}` : 'Nie rozumiem tej ilości – wpisz np. 2, 0,5 kg albo 400 g.';
}
function saveItem() {
  const p = S.products[ui.sheet.pid], docs = itemDocs(p.id), v = $('#it-q').value.trim();
  const q = v ? readItemQty(p, v) : { qty: 0 }; if (!q) { toast('Nie rozumiem tej ilości'); $('#it-q').focus(); return; }
  const T = q.qty, rec = docs.filter(x => x.recipe_id), own = docs.filter(x => !x.recipe_id);
  const R = rec.reduce((t, x) => t + (+x.qty || 0), 0), ops = [];
  if (T >= R || !R) {
    const rest = Math.round((T - R) * 1000) / 1000;
    if (rest > 0) {
      if (own.length) { ops.push({ t: 'list_items', kind: 'update', values: { qty: rest }, match: { id: own[0].id } }); if (own.length > 1) ops.push({ t: 'list_items', kind: 'delete', match: { id: own.slice(1).map(x => x.id) } }); }
      else ops.push({ t: 'list_items', kind: 'insert', rows: [{ id: newId(), product_id: p.id, qty: rest, pantry: !!p.pantry, name: p.name.slice(0, 200), member: ui.member || null, done: docs.every(x => x.done) }] });
    } else if (own.length) ops.push({ t: 'list_items', kind: 'delete', match: { id: own.map(x => x.id) } });
  } else {
    if (own.length) ops.push({ t: 'list_items', kind: 'delete', match: { id: own.map(x => x.id) } });
    for (const x of rec) ops.push({ t: 'list_items', kind: 'update', values: { qty: Math.round((+x.qty || 0) * T / R * 1000) / 1000 }, match: { id: x.id } });
  }
  closeSheet(); if (ops.length) write(ops, `${p.name}: ${T > 0 ? buyText(p, T) : 'bez ilości'}`);
}
function addOwn(pid, qty, label) { const p = S.products[pid]; if (!p) return; write({ t: 'list_items', kind: 'insert', rows: [{ id: newId(), product_id: pid, qty: qty > 0 ? qty : (p.pack || 1), pantry: false, name: p.name.slice(0, 200), member: ui.member || null }] }, `Dodano: ${p.name}${label ? ' · ' + label : ''}`); }
function renderAll() { costCache = new Map(); syncFab();
  // nowa ikona / pusta pamięć telefonu: imię domownika z listy domowników (po kluczu tego telefonu)
  if (!ui.member && house?.member_id) { const me = memberName(house.member_id); if (me) { ui.member = me.slice(0, 40); lsSet('member', ui.member); $('#who').textContent = ui.member; } }
  renderBadge();
  if (ui.tab === 'dzis') renderToday();
  else if (ui.tab === 'wiecej') renderMore();
  else if (ui.tab === 'zadania') renderTasks();
  else if (ui.tab === 'przepisy') { renderCats(); renderRecipes(); }
  else if (ui.tab === 'lista') renderList();
  else if (ui.tab === 'zamrazarka') renderFreezer();
  else if (ui.tab === 'plan') renderPlan();
  else if (ui.tab === 'zapasy') renderStock();
  else if (ui.tab === 'tablica') renderBoard();
  else if (ui.tab === 'wydatki') renderSpend();
  else if (ui.tab === 'ceny') renderPrices();
  if (ui.sheet?.type === 'recipe') drawRecipeDyn();
}

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-tab]'); if (!t) return;
  if (t.dataset.tab) { setTab(t.dataset.tab); return; }
  const a = t.dataset.act, d = t.dataset;
  switch (a) {
    case 'open': ui.sheet = { type: 'recipe', id: d.id }; drawSheet(); break;
    case 'close': closeSheet(); break;
    case 'push': openPush(); break;
    case 'news': showNews(true); break;
    case 'req-retry': retryAsk(d.id); break;
    case 'feedback': openFb(); break;
    case 'fb-kind': ui.sheet.body = $('#fb-body')?.value; ui.sheet.diag = $('#fb-diag')?.checked; ui.sheet.kind = d.k; drawSheet(); break;
    case 'fbadmin': openFbAdmin(); break;
    case 'fb-filter': ui.sheet.filter = d.k; ui.sheet.touched = null; drawSheet(); break;
    case 'fb-st': fbAnswer(d.id, d.k, null); break;
    case 'reicon': ui.sheet = { type: 'reicon' }; drawSheet(); break;
    case 'copy-mylink': navigator.clipboard?.writeText(myLink()).then(() => toast('Skopiowano. Teraz wklej go w przeglądarce.'), () => toast('Nie udało się skopiować')); break;
    case 'news-go': closeSheet(); setTab(d.k); break;
    case 'news-act': if (d.k === 'push') openPush(); else if (d.k === 'look') { ui.sheet = { type: 'look' }; drawSheet(); } else if (d.k === 'list-quick') { closeSheet(); setTab('lista'); ui.sheet = { type: 'listq' }; drawSheet(); } else if (d.k === 'feedback') openFb(); else if (d.k === 'reicon') { ui.sheet = { type: 'reicon' }; drawSheet(); } else if (d.k === 'news') showNews(true); else if (d.k === 'ask') { ui.sheet = { type: 'ask' }; drawSheet(); } else if (d.k === 'shortcut') { setTab('wydatki'); openShortcut(); } else if (d.k === 'own-new') { setTab('przepisy'); ui.sheet = { type: 'own' }; drawSheet(); } break;
    case 'push-on': pushOn(); break;
    case 'push-off': pushOff(); break;
    case 'push-test': pushTest(); break;
    case 'meal-add': ui.sheet = { type: 'meal', day: d.k }; drawSheet(); break;
    case 'meal-tab': ui.sheet.n = $('#ml-n')?.value || ui.sheet.n; ui.sheet.tab = d.k; drawSheet(); break;
    case 'meal-pick': mealAdd(ui.sheet.day, d.k, d.id); break;
    case 'meal-quick': { const f = S.freezer.find(x => x.id === d.id); if (f) write({ t: 'hh_meals', kind: 'insert', rows: [{ id: newId(), day: today(), freezer_id: f.id, recipe_id: null, title: cleanT(f.name, 200), servings: Math.min(2, f.portions || 2), done: false, created_by: ui.member || null }] }, `Dziś: ${f.name}. Wyjmij do rozmrożenia.`); break; }
    case 'meal-done': mealDone(d.id); break;
    case 'meal-del': write({ t: 'hh_meals', kind: 'delete', match: { id: d.id } }, 'Usunięto z planu'); break;
    case 'meal-open': { const m = meals().find(x => x.id === d.id); if (m?.recipe_id && S.recipes[m.recipe_id]) { if (m.servings) ui.portions = m.servings; ui.sheet = { type: 'recipe', id: m.recipe_id }; drawSheet(); } else if (m?.freezer_id) setTab('zamrazarka'); break; }
    case 'plan-week': ui.planWeek = Math.max(-4, Math.min(8, (ui.planWeek || 0) + +d.k)); renderPlan(); break;
    case 'plan-fill': planFill(); break;
    case 'plan-shop': planShop(); break;
    case 'stock-low': stockLow(d.id, true); break;
    case 'stock-ok': stockLow(d.id, false); break;
    case 'stock-del': { const s = stock().find(x => x.id === d.id); write({ t: 'hh_stock', kind: 'delete', match: { id: d.id } }, `Usunięto z zapasów${s ? ': ' + s.name : ''}`); break; }
    case 'stock-pick': stockAdd('', d.pid); $('#stock-q').value = ''; renderStockSugg(); break;
    case 'stock-starter': { const rows = stockRows(STARTER.map(name => ({ name }))); if (rows.length) write({ t: 'hh_stock', kind: 'insert', rows }, `Dodano ${rows.length} rzeczy do zapasów`); break; }
    case 'note-new': ui.sheet = { type: 'note' }; drawSheet(); break;
    case 'note-edit': ui.sheet = { type: 'note', id: d.id }; drawSheet(); break;
    case 'note-kind': readNoteForm(); ui.sheet.f.kind = d.k; if (d.k === 'meter' && ui.sheet.f.color === 'yellow') ui.sheet.f.color = 'blue'; drawSheet(); break;
    case 'note-color': readNoteForm(); ui.sheet.f.color = d.k; drawSheet(); break;
    case 'note-ask-del': readNoteForm(); ui.sheet.confirmDel = true; drawSheet(); break;
    case 'note-del': write({ t: 'hh_board', kind: 'delete', match: { id: d.id } }, 'Usunięto karteczkę'); closeSheet(); break;
    case 'note-copy': { const n = board().find(x => x.id === d.id); if (n) navigator.clipboard?.writeText(n.body).then(() => toast('Skopiowano'), () => toast('Nie udało się skopiować')); break; }
    case 'note-tpl': { const [kind, title, x, color] = BOARD_TPL[+d.k] || []; if (!kind) break; write({ t: 'hh_board', kind: 'insert', rows: [{ id: newId(), kind, title, body: kind === 'meter' ? '' : x, unit: kind === 'meter' ? x : null, color, pinned: false, position: board().length, updated_by: ui.member || null, updated_at: new Date().toISOString() }] }, `Dodano: ${title}`); break; }
    case 'cat': ui.cat = d.k; lsSet('cat', d.k); renderCats(); renderRecipes(); break;
    case 'filter': ui.filter = d.k; renderCats(); renderRecipes(); break;
    case 'deal': { const n = S.products[d.pid]?.name || ''; ui.q = n.toLowerCase(); $('#q').value = n; ui.filter = 'all'; renderCats(); renderRecipes(); window.scrollTo(0, 0); break; }
    case 'ask': ui.sheet = { type: 'ask', q: d.q || '' }; drawSheet(); break;
    case 'req-del': await write({ t: 'recipe_requests', kind: 'delete', match: { id: d.id } }, 'Usunięto prośbę'); drawSheet(); break;
    case 'req-show': { const r = (S.recipe_requests || []).find(x => x.id === d.id); lsSet('seenReq', [...lsGet('seenReq', []), d.id].slice(-50)); ui.sheet = { type: 'ask' }; drawSheet(); renderRecipes(); break; }
    case 'look': ui.sheet = { type: 'look' }; drawSheet(); break;
    case 'go': closeSheet(); setTab(d.k); break;
    case 'task-tick': tickTask(d.id); break;
    case 'task-new': ui.sheet = { type: 'task' }; drawSheet(); break;
    case 'ing-mode': if (ui.sheet?.type === 'recipe') { ui.sheet.ingOrig = d.k === 'orig'; if (!S.recipes[ui.sheet.id]?.own) lsSet('ingOrig', ui.sheet.ingOrig); drawRecipeDyn(); } break;
    case 'plan-toggle': ui.planOpen = !ui.planOpen; lsSet('planOpen', ui.planOpen); renderList(); break;
    case 'task-quick': ui.sheet = { type: 'taskq', when: '', who: '' }; drawSheet(); break;
    case 'tq-when': case 'tq-who': { const st = ui.sheet; if (st?.type !== 'taskq') break; if (a === 'tq-when') st.when = d.k || ''; else st.who = d.id || '';
      t.parentElement.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', c === t)); $('#task-q')?.focus(); break; }
    case 'tq-more': { const st = ui.sheet || {}; ui.sheet = { type: 'task', f: { title: cleanT($('#task-q')?.value || '', 200), notes: '', list_id: realList(), assignee: st.who || '', due: whenDate(st.when) || '', repeat: '', rotate: false } }; drawSheet(); break; }
    case 'dock-find': { const q = $(ui.tab === 'ceny' ? '#pq' : '#q'); scrollTo(0, 0); q?.focus({ preventScroll: true }); q?.select?.(); break; }
    case 'rec-edit': ui.recEdit = !ui.recEdit; redrawRec(); break;
    case 'rec-all': ui.recAll = true; redrawRec(); break;
    case 'rec-del': write({ t: 'hh_recent', kind: 'delete', match: { key: d.key } }); redrawRec(); break;
    case 'list-quick': ui.recEdit = false; ui.sheet = { type: 'listq' }; drawSheet(); break;
    case 'stock-quick': ui.sheet = { type: 'stockq' }; drawSheet(); renderStockSugg(); break;
    case 'receipt-add': $('#rfile').click(); break;
    case 'task-edit': ui.sheet = { type: 'task', id: d.id }; drawSheet(); break;
    case 'task-del': write({ t: 'hh_tasks', kind: 'delete', match: { id: d.id } }, 'Usunięto zadanie'); closeSheet(); break;
    case 'task-paste': ui.sheet = { type: 'paste' }; drawSheet(); break;
    case 'te-dow': { readTaskForm(); const f = ui.sheet.f, cur = /^w:/.test(f.repeat) ? f.repeat.slice(2).split(',').map(Number) : [], k = +d.k;
      const nx = cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k]; if (nx.length) f.repeat = 'w:' + nx.sort().join(','); drawSheet(); break; }
    case 'tfilter': ui.tfilter = d.k; lsSet('tfilter', d.k); renderTasks(); break;
    case 'tlist': ui.tlist = d.k || null; renderTasks(); break;
    case 'tlist-new': ui.sheet = { type: 'tlistnew' }; drawSheet(); break;
    case 'tlist-edit': ui.sheet = { type: 'tlistedit', id: d.id }; drawSheet(); break;
    case 'tlist-askdel': ui.sheet.confirmDel = true; drawSheet(); break;
    case 'tlist-del': { const l = (S.hh_task_lists || []).find(x => x.id === d.id); if (l) { write({ t: 'hh_task_lists', kind: 'delete', match: { id: l.id } }, `Usunięto listę „${l.name}” (zadania zostały, bez listy)`); ui.tlist = null; } closeSheet(); break; }
    case 'tpl': addTemplate(+d.i); if (ui.sheet?.type === 'tlistnew') closeSheet(); break;
    case 'set-theme': lsSet('theme', d.k); window.THEME?.apply(); drawSheet(); break;
    case 'set-accent': lsSet('accent', d.k); window.THEME?.apply(); drawSheet(); break;
    case 'only-freezer': ui.onlyFreezer = !ui.onlyFreezer; lsSet('onlyFreezer', ui.onlyFreezer); renderCats(); renderRecipes(); break;
    case 'like': e.stopPropagation(); toggleReact(d.id, 'liked'); break;
    case 'want': toggleReact(d.id, 'wanted'); break;
    case 'pinc': case 'pdec': case 'pset': {
      ui.portions = a === 'pset' ? +d.n : Math.min(40, Math.max(1, ui.portions + (a === 'pinc' ? 1 : -1))); lsSet('portions', ui.portions);
      $('#rd-n').value = ui.portions; document.querySelectorAll('[data-act="pset"]').forEach(c => c.setAttribute('aria-pressed', +c.dataset.n === ui.portions)); drawRecipeDyn(); break;
    }
    case 'to-list': addRecipeToList(); break;
    case 'to-freezer': { const r = S.recipes[ui.sheet.id], n = portionsFor(r); write({ t: 'freezer', kind: 'insert', rows: [{ id: newId(), recipe_id: r.id, name: r.name.slice(0, 200), portions: n, member: ui.member || null, frozen_on: today() }] }, `Do zamrażarki: ${n} porcji`); break; }
    case 'ask-del': ui.sheet.confirmDel = true; drawRecipeDyn(); break;
    case 'cancel-del': ui.sheet.confirmDel = false; drawRecipeDyn(); break;
    case 'del-recipe': { const id = ui.sheet.id; closeSheet(); if (S.recipes[id]?.own) write({ t: 'hh_own_recipes', kind: 'delete', match: { id } }, 'Usunięto przepis'); else write({ t: 'hh_recipes', kind: 'upsert', rows: [{ recipe_id: id, active: false, removed: true }] }, 'Usunięto przepis'); break; }
    case 'own-new': ui.sheet = { type: 'own' }; drawSheet(); break;
    case 'own-edit': ui.sheet = { type: 'own', id: d.id }; drawSheet(); break;
    case 'plan': ui.plan = d.k; renderList(); break;
    case 'trip': ui.trip = ui.trip >= 20 ? 0 : ui.trip + 4; lsSet('trip', ui.trip); ui.plan = null; renderList(); break;
    case 'tick': tickGroup(d.pid, !!d.on); break;
    case 'undo': { const ops = ui.undo; $('#toast').hidden = true; if (ops) { ui.undo = null; gone.clear(); write(ops); } break; }
    case 'bought-toggle': ui.boughtOpen = !ui.boughtOpen; renderList(); break;
    case 'tick-m': tickOne(d.id); break;
    case 'mem-ask': ui.sheet.confirmRm = d.id; drawSheet(); break;
    case 'mem-cancel': ui.sheet.confirmRm = null; drawSheet(); break;
    case 'mem-rm': busy(t, () => removeMember(d.id)); break;
    case 'pick-r': { write({ t: 'list_items', kind: 'insert', rows: [{ id: newId(), manual: true, name: String(d.n).slice(0, 200), member: ui.member || null }] }, `Dodano: ${d.n}`); const m = $('#manual'); if (m) { const f = document.activeElement === m; m.value = ''; renderSugg(); if (f || !d.r) m.focus(); } break; }
    case 'list-view': ui.listView = d.k; lsSet('listView', d.k); renderList(); break;
    case 'pick': { addOwn(d.pid, +d.q || 0, d.l || ''); const m = $('#manual'); if (m) { const f = document.activeElement === m; m.value = ''; renderSugg(); if (f || !d.r) m.focus(); } break; }
    case 'own-inc': addOwn(d.pid); break;
    case 'own-dec': { const own = S.list_items.filter(x => x.product_id === d.pid && !x.recipe_id && !x.manual && !x.done); const last = own[own.length - 1]; if (last) write({ t: 'list_items', kind: 'delete', match: { id: last.id } }); break; }
    case 'del-item': if (ui.sheet?.type === 'item') closeSheet(); write({ t: 'list_items', kind: 'delete', match: { id: d.id } }); break;
    case 'item-edit': ui.sheet = { type: 'item', pid: d.pid }; drawSheet(); break;
    case 'item-edit-m': ui.sheet = { type: 'item', id: d.id }; drawSheet(); break;
    case 'it-del': { const ids = itemDocs(d.pid).map(x => x.id); closeSheet(); if (ids.length) write({ t: 'list_items', kind: 'delete', match: { id: ids } }, 'Usunięto z listy'); break; }
    case 'it-step': { const p = S.products[ui.sheet?.pid]; if (!p) break; const cur = readItemQty(p, $('#it-q').value)?.qty || 0, st = +t.dataset.step || 1; const nx = Math.max(0, Math.round((cur + (+d.k) * st) * 1000) / 1000); $('#it-q').value = nx > 0 ? qtyLabel(p, nx) : ''; itemHint(); break; }
    case 'del-batch': write({ t: 'list_items', kind: 'delete', match: { batch: d.k } }, 'Usunięto z listy'); break;
    case 'clear-done': { const ids = S.list_items.filter(x => x.done).map(x => x.id); if (!ids.length) return toast('Nic jeszcze nie jest odhaczone.'); write({ t: 'list_items', kind: 'delete', match: { id: ids } }, `Usunięto ${ids.length} kupionych`); break; }
    case 'fz-dec': fzChange(d.id, -1); break;
    case 'fz-inc': fzChange(d.id, 1); break;
    case 'bad-offer': { const r = S.prices[d.pid]?.[d.s]; if (r?.promo == null) break;
      write({ t: 'hh_bad_offers', kind: 'upsert', rows: [{ product_id: d.pid, store: d.s, price: +r.promo, until: r.promo_to || L.addDays(today(), 7) }] }, 'Nie liczę już tej promocji'); drawSheet(); break; }
    case 'mem-color': ui.sheet.colorFor = ui.sheet.colorFor === d.id ? null : d.id; drawSheet(); break;
    case 'mem-color-set': { const m = (S.hh_members || []).find(x => x.id === d.id); if (!m) break;
      ui.sheet.colorFor = null; write({ t: 'hh_colors', kind: 'upsert', rows: [{ person: L.personKey(m.name), color: d.k }] }, `Kolor zmieniony: ${m.name}`); drawSheet(); break; }
    case 'bad-undo': write({ t: 'hh_bad_offers', kind: 'delete', match: { product_id: d.pid, store: d.s } }, 'Promocja znowu się liczy'); drawSheet(); break;
    case 'price': ui.sheet = { type: 'price', pid: d.pid, s: d.s }; drawSheet(); break;
    case 'pmode': ui.pmode = d.k; renderPrices(); break;
    case 'month': ui.month = shiftMonth(ui.month, +d.d); renderSpend(); break;
    case 'budget': ui.sheet = { type: 'budget' }; drawSheet(); break;
    case 'open-receipt': ui.sheet = { type: 'receipt', id: d.id }; drawSheet(); break;
    case 'del-receipt': { const id = ui.sheet.id; closeSheet(); write([{ t: 'receipt_items', kind: 'delete', match: { receipt_id: id } }, { t: 'receipts', kind: 'delete', match: { id } }], 'Usunięto paragon'); break; }
    case 'ask-del-receipt': ui.sheet.confirmDel = true; drawSheet(); break;
    case 'ri-del': readForm(); ui.sheet.draft.items.splice(+d.i, 1); drawSheet(); break;
    case 'ri-add': readForm(); ui.sheet.draft.items.push({ name: '', qty: 1, weighed: false, unit_price: null, total: 0, discount: 0, category: 'Inne' }); drawSheet(); break;
    case 'save-receipt': saveReceipt(); break;
    case 'inbox-open': openInbox(); break;
    case 'rtext-send': { const st = ui.sheet; if (!st?.text) break; write({ t: 'feedback', kind: 'insert', rows: [{ id: newId(), author: (ui.member || '').replace(/[<>{}]/g, '').slice(0, 40) || null, kind: 'blad', body: `Źle odczytany paragon (${RC.STORE_NAMES[st.draft?.store] || 'sklep?'}, ${st.source || ''}): suma pozycji nie zgadza się albo brakuje rabatów.`, diag: { ...fbDiag(), odczyt: st.text.slice(0, 2000), kwota: st.draft?.total ?? null } }] }, 'Dziękuję! Odczyt wysłany – poprawię rozpoznawanie.'); break; }
    case 'inbox-retry': { const id = ui.sheet?.inboxId; closeSheet(); const i = inboxReview.findIndex(x => x.id === id); if (i >= 0) inboxReview.splice(i, 1); renderAll(); checkInbox(true); break; }
    case 'rerr-send': { const st = ui.sheet; if (!st?.why) break; write({ t: 'feedback', kind: 'insert', rows: [{ id: newId(), author: (ui.member || '').replace(/[<>{}]/g, '').slice(0, 40) || null, kind: 'blad', body: 'Nie udało się odczytać pliku ze skrótu „Do Domownika”.', diag: { ...fbDiag(), blad_odczytu: st.why, plik: `${st.fkind || '?'}, ${Math.round((st.fsize || 0) * 0.75 / 1024)} KB` } }] }, 'Dziękuję! Szczegóły wysłane.'); break; }
    case 'inbox-drop': { const id = ui.sheet?.inboxId; closeSheet(); if (id) { inboxDone(id); toast('Odrzucono plik ze skrótu'); } break; }
    case 'shortcut': openShortcut(); break;
    case 'sc-new': db.rpc('create_inbox_token').then(({ data, error }) => { if (error || !data) return toast('Nie udało się utworzyć linku'); ui.sheet = { type: 'shortcut', token: data, info: { created_at: new Date().toISOString() } }; drawSheet(); }); break;
    case 'sc-copy': navigator.clipboard?.writeText(inboxUrl(ui.sheet.token)).then(() => toast('Skopiowano. Wklej go w skrócie.'), () => toast('Nie udało się skopiować')); break;
    case 'sc-off': db.rpc('revoke_inbox_token').then(({ error }) => { toast(error ? 'Nie udało się wyłączyć' : 'Skrót wyłączony'); if (!error) { ui.sheet = { type: 'shortcut', info: null }; drawSheet(); } }); break;
    case 'whoami': ui.sheet = { type: 'who' }; drawSheet(); refreshMembers(); break;
    case 'invite': busy(t, async () => { const u = await inviteUrl(); if (u) await shareLink(u, `Dołącz do domu „${house.name}” w aplikacji Domownik`); }); break;
    case 'share-app': shareLink(appUrl(), 'Domownik: zakupy z cenami z gazetek, obowiązki i kuchnia w jednym miejscu'); break;
    case 'ask-leave': ui.sheet.confirmLeave = true; drawSheet(); break;
    case 'ask-leave-lost': ui.sheet = { type: 'who', confirmLeave: true }; drawSheet(); break;
    case 'cancel-leave': ui.sheet.confirmLeave = false; drawSheet(); break;
    case 'leave': leaveHouse(); break;
    case 'ask-rotate': ui.sheet.confirmRotate = true; drawSheet(); break;
    case 'cancel-rotate': ui.sheet.confirmRotate = false; drawSheet(); break;
    case 'rotate': busy(t, rotateKey); break;
    case 'export': busy(t, exportData); break;
    case 'ask-delete': ui.sheet.confirmDelete = true; drawSheet(); break;
    case 'cancel-delete': ui.sheet.confirmDelete = false; drawSheet(); break;
    case 'delete-house': busy(t, deleteHouse); break;
    case 'open-known': { const h = knownHouses().find(x => x.key === d.k); if (h) switchTo(h); break; }
    case 'forget-known': forget(d.k); if (ui.sheet) drawSheet(); else showKnown(); break;
    case 'switch-house': if (pendingInvite) switchTo(pendingInvite); break;
    case 'stay-house': stayHere(); break;
    case 'w-mode': $('#f-create').hidden = d.k !== 'create'; $('#f-join').hidden = d.k !== 'join'; document.querySelectorAll('[data-act="w-mode"]').forEach(c => c.setAttribute('aria-pressed', c.dataset.k === d.k)); break;
    case 'install-now': if (installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; }); } break;
    case 'hide-install': lsSet('noinstall', true); $('#install').hidden = true; break;
  }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.sheet) closeSheet(); if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.card[data-act="open"]')) { e.preventDefault(); ui.sheet = { type: 'recipe', id: e.target.dataset.id }; drawSheet(); } });
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('submit', async e => {
  e.preventDefault(); const id = e.target.id;
  if (e.target.dataset.form === 'reading') { saveReading(e.target); return; }
  if (e.target.dataset.form === 'fbans') { fbAnswer(e.target.dataset.id, null, e.target.elements.r.value); return; }
  if (id === 'f-fb') { sendFb(); return; }
  if (id === 'f-tlistedit') { const name = cleanT($('#tle-name').value, 60); if (!name) { toast('Wpisz nazwę'); return; } write({ t: 'hh_task_lists', kind: 'update', match: { id: ui.sheet.id }, values: { name } }, 'Zapisano'); closeSheet(); return; }
  if (id === 'f-stock') { const v = $('#stock-q').value.trim(); if (v) { stockAdd(v); $('#stock-q').value = ''; renderStockSugg(); } return; }
  if (id === 'f-meal') { mealAdd(ui.sheet.day, 't', $('#ml-t').value); return; }
  if (id === 'f-note') { saveNote(); return; }
  if (id === 'f-price') savePrice();
  else if (id === 'f-taskedit') saveTask();
  else if (id === 'f-paste') savePaste();
  else if (id === 'f-tlist') { const name = cleanT($('#tl-name').value, 60); if (!name) return; const tid = newId();
    write({ t: 'hh_task_lists', kind: 'insert', rows: [{ id: tid, name, icon: null, position: (S.hh_task_lists || []).length }] }, `Dodano listę „${name}”`); ui.tlist = tid; closeSheet(); }
  else if (id === 'f-task') { const title = cleanT($('#task-q').value, 200); if (!title) return; $('#task-q').value = ''; $('#task-q').focus(); const st = ui.sheet?.type === 'taskq' ? ui.sheet : {};
    write({ t: 'hh_tasks', kind: 'insert', rows: [{ id: newId(), list_id: realList() || null, title, notes: null, assignee: st.who || null, rotate: false, due: whenDate(st.when), repeat: null, done_at: null, done_by: null, position: 0, created_by: ui.member || null, updated_at: new Date().toISOString() }] }, 'Dodano zadanie'); }
  else if (id === 'f-who') {
    const n = $('#w-name').value.trim().slice(0, 40), hn = $('#w-house').value.trim().slice(0, 60);
    if (n) { const changed = n !== ui.member; ui.member = n; lsSet('member', n); $('#who').textContent = n; if (changed) heartbeat(true); }
    if (hn && hn !== house.name && await w(() => db.rpc('rename_household', { p_name: hn }))) { house.name = hn; lsSet('house', house); remember(house); ping(['dom']); }
    closeSheet(); renderAll(); toast('Zapisano');
  }
  else if (id === 'f-ask') sendAsk();
  else if (id === 'f-own') saveOwn();
  else if (id === 'f-item') saveItem();
  else if (id === 'f-item-m') { const v = ($('#it-name').value || '').replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200); const sid = ui.sheet.id; closeSheet(); if (v) write({ t: 'list_items', kind: 'update', values: { name: v }, match: { id: sid } }, 'Zapisano'); }
  else if (id === 'f-manual') { const v = $('#manual').value.trim().slice(0, 200); if (!v) return; $('#manual').value = ''; renderSugg(); $('#manual').focus();
    const { q: vq, pq } = readEntry(v), vq0 = vq.replace(/%/g, '').trim(), exact = Object.values(S.products).find(p => !p.pantry && (fold(p.name) === vq || fold(p.name).replace(/%/g, '').trim() === vq0 || (p.kw || []).includes(vq) || (p.kw || []).includes(vq0)));
    if (exact) { const qf = pq && L.qtyFor(exact, pq); addOwn(exact.id, qf?.qty || 0, qf?.label || ''); return; } write({ t: 'list_items', kind: 'insert', rows: [{ id: newId(), manual: true, name: v, member: ui.member || null }] }); }
  else if (id === 'f-freeze') { const v = $('#fz-name').value.trim().slice(0, 200), n = Math.min(200, Math.max(1, Math.round(+$('#fz-n').value) || 1)); if (!v) return; $('#fz-name').value = ''; write({ t: 'freezer', kind: 'insert', rows: [{ id: newId(), name: v, portions: n, member: ui.member || null, frozen_on: today() }] }, 'Dodano do zamrażarki'); }
  else if (id === 'f-create') createHouse();
  else if (id === 'f-budget') saveBudget();
  else if (id === 'f-join') joinHouse();
});
document.addEventListener('change', e => {
  if (e.target.id === 'r-meal') { ui.meal = e.target.value; lsSet('meal', ui.meal); if (ui.meal !== 'all' && ui.meal !== 'obiad') { ui.cat = 'all'; lsSet('cat', 'all'); } renderCats(); renderRecipes(); return; }
  if (e.target.id === 'r-cat') { ui.cat = e.target.value; lsSet('cat', ui.cat); renderCats(); renderRecipes(); return; }
  if (e.target.id === 'pu-hour') { pushSet({ hour: +e.target.value }); return; }
  if (e.target.classList?.contains('pu-k')) { pushSet({ [e.target.dataset.k]: e.target.checked }); return; }
 if (e.target.id === 'te-repeat' && ui.sheet?.type === 'task') { readTaskForm(); drawSheet(); return; } if (e.target.id === 'rfile' && e.target.files.length) { const fs = [...e.target.files]; e.target.value = ''; importReceipt(fs); } });
// stuknięcie w podpowiedź albo „Dodaj” na liście zakupów nie chowa klawiatury: przycisk nie przejmuje fokusu
document.addEventListener('pointerdown', e => { if (e.target.closest('#sugg .sg, #sugg .rchip, #f-manual .btn, #stsugg .sg, #f-stock .btn, #f-task .btn.pri')) e.preventDefault(); });
document.addEventListener('mousedown', e => { if (e.target.closest('#sugg .sg, #sugg .rchip, #f-manual .btn, #stsugg .sg, #f-stock .btn, #f-task .btn.pri')) e.preventDefault(); });
document.addEventListener('input', e => {
  if (e.target.id === 'q') { ui.q = e.target.value; clearTimeout(qTimer); qTimer = setTimeout(renderRecipes, 220); }
  else if (e.target.id === 'manual') renderSugg();
  else if (e.target.id === 'it-q') itemHint();
  else if (e.target.id === 'own-ing') { clearTimeout(ownT); ownT = setTimeout(renderOwnPrev, 250); }
  else if (e.target.id === 'stock-q') renderStockSugg();
  else if (e.target.id === 'ml-q') { ui.sheet.q = e.target.value; clearTimeout(qTimer); qTimer = setTimeout(() => { const r = $('#ml-res'); if (r) r.innerHTML = mealResults(); }, 150); }
  else if (e.target.id === 'pq') { ui.pq = e.target.value; clearTimeout(qTimer); qTimer = setTimeout(renderPrices, 220); }
  else if (e.target.id === 'rd-n') { const n = parseInt(e.target.value); if (n > 0 && n <= 40) { ui.portions = n; lsSet('portions', n); document.querySelectorAll('[data-act="pset"]').forEach(c => c.setAttribute('aria-pressed', +c.dataset.n === n)); drawRecipeDyn(); } }
});
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h !== ui.tab && (TABS.includes(h) || h === 'kuchnia')) setTab(h); });

/* ---------- dom: zakładanie, zaproszenia, start ---------- */
const keyFrom = v => (String(v || '').match(/[0-9a-f]{64}/) || [null])[0];
const appUrl = () => location.origin + location.pathname;
// Zaproszenie ma klucz po „#”: ta część adresu nie jest wysyłana do serwerów (GitHub Pages, podglądy linków).
async function inviteUrl() { // jednorazowo generowany kod zaproszenia (ważny 14 dni), a nie klucz tego telefonu
  if (!house.member) { await becomeMember(); if (!house.member) { toast('Połącz się z internetem, żeby utworzyć zaproszenie.'); return null; } location.reload(); return null; }
  const { data, error } = await db.rpc('create_invite');
  if (error || !data?.code) { toast(errorText(error)); return null; }
  return `${appUrl()}#dom=${data.code}`;
}
const inviteKey = () => { const m = location.hash.match(/[#&]dom=([0-9a-f]{64})/); return m ? m[1] : keyFrom(new URLSearchParams(location.search).get('dom')); };
// zaproszenie przychodzi po „#dom=”; „?dom=” to adres zapisany w ikonie na ekranie początkowym (może pamiętać dawny klucz)
const fromIcon = () => !/[#&]dom=[0-9a-f]{64}/.test(location.hash);
const client = key => createClient(CFG.url, CFG.anon, { auth: { persistSession: false }, global: key ? { headers: { 'x-dom': key } } : {} });
function ping(t = []) { chan?.send({ type: 'broadcast', event: 'zmiana', payload: { t } })?.catch?.(() => { }); }
function lsDel(k) { try { localStorage.removeItem('onz_' + k); } catch { } }
async function tagOf(key) { // skrót klucza: nazwa kanału domu i znacznik kopii danych w telefonie
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  return Array.from(b.slice(0, 12), x => x.toString(16).padStart(2, '0')).join('');
}
let pendingInvite = null, toastLater = '';
async function shareLink(url, text) {
  try { if (navigator.share) { await navigator.share({ title: 'Domownik', text, url }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Skopiowano link'); } catch { toast('Nie udało się skopiować. Link: ' + url); }
}
async function houseFor(key) { // co kryje się pod kodem z linku: zaproszenie, dawny klucz domu albo klucz tego telefonu
  const { data, error } = await client(null).rpc('invite_info', { p_code: key });
  if (error) throw error;
  return data ? { key, name: data.name, own: data.kind === 'domownik', member_id: data.member_id || null } : null;
}
function welcomeError(m) { const e = $('#w-err'); e.textContent = m; e.hidden = !m; }
async function busy(btn, fn) { const t = btn.textContent; btn.disabled = true; btn.innerHTML = '<span class="spin"></span>'; try { await fn(); } finally { btn.disabled = false; btn.textContent = t; } }
async function createHouse() {
  const name = $('#w-member').value.trim(); if (!name) return welcomeError('Wpisz swoje imię.');
  await busy($('#c-btn'), async () => {
    const { data, error } = await client(null).rpc('create_household', { p_name: $('#w-house').value.trim() || `Dom: ${name}` });
    if (error || !data?.secret) return welcomeError(navigator.onLine ? 'Nie udało się założyć domu. Spróbuj ponownie.' : 'Brak internetu.');
    await enter({ key: data.secret, name: data.name }, name);
  });
}
async function joinHouse() {
  const name = $('#w-member').value.trim(), key = keyFrom($('#w-code').value);
  if (!name) return welcomeError('Wpisz swoje imię.');
  if (!key) return welcomeError('To nie wygląda na link zaproszenia. Wklej cały link od domownika.');
  await busy($('#j-btn'), async () => {
    const h = await houseFor(key).catch(() => undefined);
    if (h === undefined) return welcomeError('Brak połączenia. Spróbuj ponownie.');
    if (!h) return welcomeError('Nie znaleziono domu z tego zaproszenia. Poproś domownika o nowy link.');
    await enter(h, name);
  });
}
async function enter(h, member) {
  ui.member = member.slice(0, 40); lsSet('member', ui.member);
  if (!h.own) {
    try { h = await joinWith(h.key, ui.member); } catch (e) { return welcomeError(navigator.onLine ? (e?.message?.includes('nieaktualny') ? 'Ten link zaproszenia jest nieaktualny. Poproś domownika o nowy.' : errorText(e)) : 'Brak internetu.'); }
    lsSet('seen_' + h.member_id, Date.now());
  }
  remember(h); house = h; lsSet('house', h); lsSet('newsSeen', latestChange()); // nowy użytkownik: bez komunikatu o zmianach
  start();
}
// Zmiana domu na tym telefonie: poprzedni zostaje na liście znanych domów; pełne przeładowanie = czysty stan.
function switchTo(h) {
  const name = (ui.member || $('#w-member')?.value || '').trim().slice(0, 40);
  if (!name) return welcomeError('Wpisz swoje imię.');
  const cur = lsGet('house', null); if (cur?.key) remember(cur);
  remember(h); lsSet('house', { key: h.key, name: h.name, id: h.id, member: h.member, member_id: h.member_id }); ui.member = name; lsSet('member', name);
  location.replace(`${appUrl()}?dom=${h.key}#przepisy`);
}
function stayHere() { pendingInvite = null; $('#w-switch').hidden = true; house = lsGet('house', null); if (house?.key) start(); else showWelcome(null); }
async function leaveHouse() {
  if (house?.member && db && navigator.onLine) await Promise.race([db.rpc('leave_household'), new Promise(r => setTimeout(r, 3000))]).catch(() => { }); // znika z listy domowników
  if (house?.key) forget(house.key);
  lsDel('house'); lsDel('seenReq'); lsDel('rotated');
  if (!knownHouses().length) try { Object.keys(localStorage).filter(k => k.startsWith('onz_') && !['onz_theme', 'onz_accent'].includes(k)).forEach(k => localStorage.removeItem(k)); } catch { }
  await D.wipe();
  try { await Promise.all((await caches.keys()).map(k => caches.delete(k))); } catch { }
  location.replace(appUrl());
}
async function rotateKey() {
  await sync();
  if (pendingOps.some(o => o.key === house.key)) return toast('Najpierw muszę wysłać zapisane zmiany. Połącz się z internetem.');
  const { data, error } = await db.rpc('rotate_household_secret');
  if (error || !data?.secret) return toast(errorText(error));
  // domownicy na starym kanale od razu zobaczą, że ich link przestał działać
  await Promise.race([chan?.send({ type: 'broadcast', event: 'zmiana', payload: { t: ['dom'] } }), new Promise(r => setTimeout(r, 1500))]).catch(() => { });
  forget(house.key); const h = { key: data.secret, name: house.name }; remember(h); lsSet('house', h); lsSet('rotated', true);
  location.replace(`${appUrl()}?dom=${h.key}#przepisy`);
}
const EXPORT_ORDER = { hh_recent: ['key'], hh_colors: ['person'], hh_bad_offers: ['product_id', 'store'], hh_own_recipes: ['created_at', 'id'], feedback: ['created_at', 'id'], hh_stock: ['created_at', 'id'], hh_meals: ['day', 'id'], hh_board: ['created_at', 'id'], hh_task_lists: ['created_at', 'id'], hh_tasks: ['created_at', 'id'], hh_task_log: ['created_at', 'id'], hh_aliases: ['raw'], hh_members: ['created_at', 'id'], recipe_requests: ['created_at', 'id'], hh_recipes: ['recipe_id'], reactions: ['recipe_id', 'member'], list_items: ['created_at', 'id'], freezer: ['id'], hh_prices: ['product_id', 'store'], receipts: ['bought_on', 'id'], receipt_items: ['id'], hh_settings: ['household_id'] };
async function exportData() {
  try {
    const out = { aplikacja: 'Domownik', wyeksportowano: new Date().toISOString(), dom: house.name, tabele: {} };
    for (const t of HH_TABLES) out.tabele[t] = await fetchAll(t, q => EXPORT_ORDER[t].reduce((x, c) => x.order(c), q.select(t === 'hh_members' ? 'id,name,device,created_at,last_seen' : t === 'feedback' ? 'id,author,kind,body,status,reply,created_at,updated_at' : '*')), true);
    const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `domownik-${today()}.json` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast('Pobrano dane domu');
  } catch (e) { console.error(e); toast(navigator.onLine ? 'Nie udało się pobrać danych.' : 'Do pobrania danych potrzebny jest internet.'); }
}
async function deleteHouse() {
  const { error } = await db.rpc('delete_household');
  if (error) return toast(error.code === 'PGRST202' ? 'Usuwanie domu nie jest jeszcze włączone w bazie.' : errorText(error));
  ping(['dom']);
  await leaveHouse();
}
/* instrukcja dodania do ekranu głównego: iPhone (Safari albo Chrome) i Android (Chrome) */
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/.test(navigator.userAgent);
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; document.querySelectorAll('[data-act="install-now"]').forEach(b => b.hidden = false); });
window.addEventListener('appinstalled', () => { $('#install').hidden = true; $('#w-install').hidden = true; });
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
function installHtml(welcome) {
  const lead = welcome ? '<b>Dodaj aplikację do ekranu głównego</b> – otworzysz ją jak zwykłą aplikację, bez paska przeglądarki. Najlepiej najpierw załóż dom (albo dołącz z zaproszenia), a potem:' : '<b>Dodaj aplikację do ekranu głównego:</b>';
  const steps = isIOS
    ? (/CriOS/.test(navigator.userAgent)
      ? '<ol class="isteps"><li>Stuknij <b>Udostępnij</b> (kwadrat ze strzałką w górę) w pasku adresu u góry.</li><li>Wybierz <b>Dodaj do ekranu początkowego</b>, potem <b>Dodaj</b>.</li></ol>'
      : '<ol class="isteps"><li>Stuknij <b>Udostępnij</b> (kwadrat ze strzałką w górę) – w Safari na dole ekranu, w Chrome w pasku adresu u góry.</li><li>Wybierz <b>Do ekranu początkowego</b>, potem <b>Dodaj</b>.</li></ol>')
    : '<ol class="isteps"><li>Otwórz tę stronę w <b>Chrome</b>.</li><li>Stuknij <b>⋮</b> w prawym górnym rogu.</li><li>Wybierz <b>Zainstaluj aplikację</b> albo <b>Dodaj do ekranu głównego</b>, potem <b>Zainstaluj</b>.</li></ol>';
  return `${lead}${steps}<div class="row"><button class="btn pri sm" type="button" data-act="install-now" ${installEvt ? '' : 'hidden'}>Zainstaluj teraz</button>${welcome ? '' : '<button class="btn sm ghost" type="button" data-act="hide-install">Ukryj</button>'}</div>`;
}
function showWelcome(invite) {
  $('#welcome').hidden = false; $('#app').hidden = true;
  const wi = $('#w-install'); wi.hidden = isStandalone() || !(isIOS || isAndroid); if (!wi.hidden) wi.innerHTML = installHtml(true);
  $('#w-member').value = ui.member || '';
  if (invite) {
    pendingInvite = invite;
    $('#w-modes').hidden = true; $('#f-create').hidden = true; $('#f-join').hidden = false;
    $('#w-code').value = invite.key; $('#j-title').textContent = `Dołączasz do domu „${invite.name}”`;
  }
  showKnown();
}
function showKnown() { const el = $('#w-known'), h = knownHtml(pendingInvite?.key, 'welcome'); el.innerHTML = h; el.hidden = !h; }
// Link do innego domu, gdy na telefonie jest już dom: pytamy, zamiast po cichu przełączać.
function showSwitch(invite, saved) {
  showWelcome(null); pendingInvite = invite; showKnown();
  $('#w-modes').hidden = true; $('#f-create').hidden = true; $('#f-join').hidden = true;
  const el = $('#w-switch'); el.hidden = false;
  el.innerHTML = `<div class="banner">Ten link zaprasza do domu <b>„${esc(invite.name)}”</b>. Na tym telefonie masz dom <b>„${esc(saved.name)}”</b>.</div>
    <div class="sub">Po przełączeniu dom „${esc(saved.name)}” zostanie zapamiętany i wrócisz do niego w ustawieniach.</div>
    <div class="row"><button class="btn pri" type="button" data-act="switch-house">Przełącz na „${esc(invite.name)}”</button><button class="btn" type="button" data-act="stay-house">Zostań w „${esc(saved.name)}”</button></div>`;
}
/* domownicy: ten telefon zapisuje się na liście domu (imię, rodzaj telefonu, ostatnie otwarcie aplikacji) */
const deviceLabel = () => (isIOS ? 'iPhone' : isAndroid ? 'Android' : 'Komputer') + (isStandalone() ? '' : ' · przeglądarka');
// Każdy telefon ma własny klucz (zwraca go join_household). Telefony sprzed tej zmiany mają wspólny klucz domu
// i przy starcie same zamieniają go na własny.
async function joinWith(code, name) {
  const { data, error } = await client(null).rpc('join_household', { p_code: code, p_name: (name || ui.member || 'Domownik').slice(0, 40), p_device: deviceLabel() });
  if (error || !data?.token) throw error || new Error('brak klucza');
  return { key: data.token, name: data.name, id: data.household_id, member_id: data.member_id, member: true };
}
async function becomeMember() {
  if (house.member || !navigator.onLine) return;
  try {
    const info = await houseFor(house.key); if (!info) return;
    if (info.own) { house = { ...house, member: true, member_id: info.member_id }; lsSet('house', house); return; } // już własny klucz (np. dom z listy znanych)
    const old = house.key, h = await joinWith(old); forget(old); lsSet('oldKeys', [old, ...lsGet('oldKeys', [])].slice(0, 10)); house = h; lsSet('house', h); remember(h); lsSet('seen_' + h.member_id, Date.now());
  }
  catch { } // bez sieci albo nieaktualny klucz: spróbujemy przy następnym uruchomieniu, a utratę dostępu pokaże app_state
}
function heartbeat(force) {
  if (!house?.member || !ui.member) return; const k = 'seen_' + house.member_id;
  if (!force && Date.now() - lsGet(k, 0) < 6 * 3600e3) return;
  lsSet(k, Date.now());
  db.rpc('member_touch', { p_name: ui.member.slice(0, 40), p_device: deviceLabel() }).then(() => sync(), () => { });
}
const ago = s => { const d = daysSince(new Date(s).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' })); return d === 0 ? 'dziś' : d === 1 ? 'wczoraj' : d < 30 ? `${d} dni temu` : 'ponad miesiąc temu'; };
function swatches(m) {
  const cur = L.personColors(S.hh_members || [], S.hh_colors || [])[L.personKey(m.name)];
  return `<div class="pcols" role="group" aria-label="Kolor: ${esc(m.name)}">${Object.entries(L.PCOLORS).map(([k, [n, c]]) => `<button type="button" data-act="mem-color-set" data-id="${esc(m.id)}" data-k="${k}" style="background:${c}" aria-label="${n}" aria-pressed="${k === cur}">${k === cur ? '✓' : ''}</button>`).join('')}</div>`;
}
function membersHtml(st) {
  const me = house.member_id, ms = [...(S.hh_members || [])].sort((a, b) => (b.id === me) - (a.id === me) || String(b.last_seen).localeCompare(String(a.last_seen)));
  return `<div class="sec"><h4>Domownicy</h4>${ms.length ? `<div class="sub">Stuknij kółko, żeby zmienić kolor osoby i jej zadań.</div><div class="grp">${ms.map(m => `<div class="mem"><button type="button" class="face" data-act="mem-color" data-id="${esc(m.id)}" aria-expanded="${st.colorFor === m.id}" aria-label="Zmień kolor: ${esc(m.name)}" style="background:${colorOf(m.name)}">${esc(m.name[0]?.toUpperCase() || '?')}</button><div class="nm"><b>${esc(m.name)}${m.id === me ? ' <span class="pill want">Ty</span>' : ''}</b><small>${esc(m.device || 'telefon')} · ostatnio ${ago(m.last_seen)} · od ${dPL(new Date(m.created_at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }))}</small></div>${m.id === me || !house.member ? '' : st.confirmRm === m.id ? `<span class="row" style="flex-wrap:nowrap"><button class="btn sm danger" data-act="mem-rm" data-id="${esc(m.id)}">Usuń</button><button class="btn sm" data-act="mem-cancel">Nie</button></span>` : `<button class="btn sm ghost" data-act="mem-ask" data-id="${esc(m.id)}" aria-label="Usuń domownika">Usuń</button>`}${st.colorFor === m.id ? swatches(m) : ''}</div>`).join('')}</div>` : '<div class="sub">Lista pojawi się, gdy domownicy otworzą aplikację.</div>'}
   ${st.confirmRm ? `<div class="banner">Usunięty domownik od razu straci dostęp do domu, a wysłane wcześniej zaproszenia przestaną działać. Pozostali domownicy nic nie muszą robić.</div>` : ''}</div>`;
}
// lista domowników nie ma wersji w app_state: odświeżamy ją przy otwarciu ustawień i po zmianach
async function refreshMembers() { await load('hh_members', 'r' + Date.now()); if (ui.sheet?.type === 'who') drawSheet(); }
async function removeMember(id) {
  const m = (S.hh_members || []).find(x => x.id === id);
  const { error } = await db.rpc('remove_member', { p_id: id });
  if (error) return toast(errorText(error));
  ui.sheet.confirmRm = null; ping(['dom']); await refreshMembers();
  toast(`${m?.name || 'Domownik'} nie ma już dostępu do domu`);
}
// Android: plik udostępniony do Domownika (service worker odkłada go i otwiera ?udostepnione=1)
const SHARED_IN = new URLSearchParams(location.search).has('udostepnione'); let sharedTaken = false;
async function takeShared() {
  try {
    const c = await caches.open('domownik-udostepnione'), files = [];
    for (const k of await c.keys()) {
      const r = await c.match(k); await c.delete(k); if (!r) continue;
      const b = await r.blob(), name = decodeURIComponent(r.headers.get('x-name') || 'paragon');
      // aplikacje sklepów potrafią podać plik jako „application/octet-stream” – rodzaj poznajemy po pierwszych bajtach
      const head = new Uint8Array(await b.slice(0, 8).arrayBuffer()), sig = String.fromCharCode(...head);
      const type = sig.startsWith('%PDF') ? 'application/pdf' : sig.startsWith('\x89PNG') ? 'image/png' : head[0] === 0xFF && head[1] === 0xD8 ? 'image/jpeg' : sig.startsWith('RIFF') ? 'image/webp' : (b.type || r.headers.get('content-type') || '');
      files.push(new File([b], name, { type }));
    }
    const ok = files.filter(f => /^(application\/pdf|image\/(png|jpeg|webp))/.test(f.type));
    if (!files.length) return toast('Nie dotarł żaden plik – udostępnij paragon jeszcze raz.');
    if (!ok.length) return toast('To nie wygląda na paragon – Domownik czyta PDF-y i zdjęcia.');
    importReceipt(ok);
  } catch (e) { console.warn('udostępnione', e); toast('Nie udało się wczytać udostępnionego pliku.'); }
}
async function start() {
  await becomeMember();
  db = clientFor(house.key); houseTag = await tagOf(house.key); remember(house);
  ui.admin = false; checkAdmin();
  $('#welcome').hidden = true; $('#app').hidden = false; $('#who').textContent = ui.member || 'Ustawienia';
  const ib = $('#install'); ib.hidden = isStandalone() || lsGet('noinstall', false) || !(isIOS || isAndroid); if (!ib.hidden) ib.innerHTML = installHtml(false);
  // klucz domu w adresie (bez zaproszenia po „#”): ikona dodana do ekranu początkowego otworzy ten dom.
  // Do serwera strony klucz nie trafia: service worker pobiera stronę bez parametrów.
  const h = location.hash.slice(1), tab = TABS.includes(h) || h === 'kuchnia' ? h : 'dzis';
  history.replaceState(null, '', `?dom=${house.key}#${tab}`);
  setTab(tab);
  // najpierw dane z telefonu (kopia + zapisy czekające na wysłanie), potem tylko zmiany z serwera
  const [cached, ops, old] = await Promise.all([D.cacheAll(), D.outboxAll(), oldCache()]);
  pendingOps = ops;
  for (const c of cached.length ? cached : old) if (TABLES[c.t] && (SHARED[c.t] || !cached.length || c.house === houseTag)) { RAW[c.t] = c.data; VER[c.t] = c.ver; }
  Object.keys(TABLES).forEach(recompute);
  renderAll(); netBanner();
  await chanTag(); subscribe(); sync(); heartbeat();
  if (SHARED_IN && !sharedTaken) { sharedTaken = true; takeShared(); }
  else if (lsGet('rotated', false)) { lsDel('rotated'); ui.sheet = { type: 'who', rotated: true }; drawSheet(); }
  else if (!ui.sheet && L.unseenChanges(NEWS, newsSeen(), newsNow()).length) showNews();
  if (toastLater) toast(toastLater);
}
/* iOS (aplikacja z ekranu głównego): po pierwszym otwarciu klawiatury WebKit potrafi na stałe „zmniejszyć” ekran –
   dolne menu wisi wtedy wyżej, a pod nim zostaje pusty pas. Pomaga tylko wymuszenie ponownego pomiaru:
   chwilowe ukrycie i pokazanie głównego kontenera (opis: dev.to/cederhook, iOS 17–18). */
let maxVH = window.innerHeight;
window.addEventListener('resize', () => { maxVH = Math.max(maxVH, window.innerHeight); });
function healViewport() {
  const a = document.activeElement; if (a && a.matches?.('input,textarea,select')) return;   // klawiatura nadal otwarta
  if (maxVH - window.innerHeight <= 4) return;
  const el = $('#app').hidden ? $('#welcome') : $('#app'), y = window.scrollY;
  el.style.display = 'none'; void el.offsetHeight; el.style.display = '';
  window.scrollTo(0, y);
}
document.addEventListener('focusout', e => { if (e.target.matches?.('input,textarea,select')) { setTimeout(healViewport, 150); setTimeout(healViewport, 600); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(healViewport, 150); });
window.addEventListener('pageshow', () => setTimeout(healViewport, 150));
(async function boot() {
  if (window.top !== window.self) return; // nie działamy w ramce cudzej strony
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => { }); navigator.serviceWorker.addEventListener('message', e => { if (TABS.includes(e.data?.go)) setTab(e.data.go); });
    // nowa wersja: aplikacja z ekranu głównego wraca z tła bez przeładowania, więc sami sprawdzamy aktualizację
    // i przeładowujemy, gdy nowa wersja przejmie stronę (zaraz, albo po zamknięciu otwartego okienka – żeby nie przerwać pisania)
    const hadSW = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (!hadSW || window.__noReload) return; if (ui.sheet || document.activeElement?.matches?.('input,textarea,select')) ui.reloadLater = true; else location.reload(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') navigator.serviceWorker.getRegistration().then(r => r?.update()).catch(() => { }); else if (ui.reloadLater) location.reload(); });
  }
  if (!CFG.url) { document.body.innerHTML = '<div class="wrap" style="padding:40px 16px"><h2>Aplikacja jeszcze nie jest skonfigurowana</h2></div>'; return; }
  const saved = lsGet('house', null), fromUrl = inviteKey();
  // ikona z dawnym kluczem domu (sprzed własnych kluczy telefonów) albo dawny klucz tego telefonu: po cichu zostajemy w zapisanym domu
  const stale = fromUrl && saved?.key && (fromIcon() || lsGet('oldKeys', []).includes(fromUrl));
  if (fromUrl && fromUrl !== saved?.key && !stale) {
    // link zaproszenia albo pierwsze otwarcie z ikony na ekranie początkowym
    const h = await houseFor(fromUrl).catch(() => undefined); // undefined: brak połączenia, null: nieaktualny link
    // własny klucz tego telefonu (np. ikona na ekranie iPhone'a ma osobną pamięć): wchodzimy od razu
    if (h?.own) { house = { key: h.key, name: h.name, member: true, member_id: h.member_id }; lsSet('house', house); return start(); }
    if (h && saved?.key) return showSwitch(h, saved);
    if (h) return showWelcome(h);
    if (!saved?.key) { showWelcome(null); return welcomeError(h === null ? 'Ten link zaproszenia jest nieaktualny. Poproś domownika o nowy.' : 'Brak połączenia. Otwórz link zaproszenia ponownie, gdy wróci internet.'); }
    toastLater = h === null ? 'Link zaproszenia był nieaktualny. Zostajesz w swoim domu.' : 'Brak połączenia: link zaproszenia otwórz ponownie, gdy wróci internet.';
  }
  if (saved?.key) { house = saved; return start(); }
  showWelcome(null);
})();
