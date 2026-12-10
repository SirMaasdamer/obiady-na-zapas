// Czysta logika: ceny, ilości, koszt przepisu, plan zakupów. Bez DOM, testowalna w Node.
export const STORES = [{ k: 'b', n: 'Biedronka' }, { k: 'l', n: 'Lidl' }, { k: 'k', n: 'Kaufland' }];
export const SK = STORES.map(s => s.k);
export const SN = Object.fromEntries(STORES.map(s => [s.k, s.n]));

export const S = { products: {}, prices: {}, recipes: {}, hh: {}, hhp: {}, receipts: [], receipt_items: [], settings: {}, reactions: [], list_items: [], freezer: [], offers: [], scrape_runs: [], loaded: {} };

export function setTable(t, data) {
  data = data || [];
  if (t === 'products' || t === 'recipes') S[t] = Object.fromEntries(data.map(r => [r.id, r]));
  else if (t === 'prices') { const o = {}; for (const r of data) (o[r.product_id] ??= {})[r.store] = r; S.prices = o; }
  else if (t === 'hh_recipes') S.hh = Object.fromEntries(data.map(r => [r.recipe_id, r]));        // przepisy odblokowane/usunięte w tym domu
  else if (t === 'hh_settings') S.settings = data[0] || {};
  else if (t === 'hh_prices') { const o = {}; for (const r of data) (o[r.product_id] ??= {})[r.store] = r; S.hhp = o; } // ceny wpisane przez dom
  else S[t] = data;
  S.loaded[t] = true;
}

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const zs = v => v == null || !isFinite(v) ? '—' : v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const zl = v => v == null || !isFinite(v) ? '—' : zs(v) + ' zł';
export const num = (v, d = 1) => (Math.round(v * 10 ** d) / 10 ** d).toLocaleString('pl-PL', { maximumFractionDigits: d });
export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
export const daysAgo = n => new Date(Date.now() - n * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
export const dPL = s => { if (!s) return ''; const [, m, d] = String(s).split('-'); return d + '.' + m; };
export const daysSince = s => Math.max(0, Math.floor((new Date(today()) - new Date(s)) / 864e5));
export const parsePL = v => { const n = parseFloat(String(v).replace(',', '.').replace(/[^\d.]/g, '')); return isFinite(n) ? n : null; };

/* ceny: promocja z gazetki, jeśli trwa; inaczej cena regularna */
export function priceOf(pid, s) {
  const r = S.prices[pid]?.[s], own = S.hhp[pid]?.[s]; const t = today();
  const regular = own ? +own.regular : r?.regular != null ? +r.regular : null;
  const flyer = r?.promo != null && (!r.promo_from || r.promo_from <= t) && (!r.promo_to || r.promo_to >= t) && !(regular != null && own && +r.promo > regular) ? +r.promo : null;
  // cena promocyjna z Waszego paragonu: ważna 7 dni od zakupu (tyle zwykle trwa promocja z gazetki)
  const mine = own?.promo != null && own.promo_on && own.promo_on <= t && daysSince(own.promo_on) <= 6 && (regular == null || +own.promo < regular) ? +own.promo : null;
  if (mine != null && (flyer == null || mine < flyer)) return { p: mine, promo: true, until: null, note: `z paragonu ${dPL(own.promo_on)}`, regular, own: true, src: 'paragon', seen: own.promo_on };
  if (flyer != null) return { p: flyer, promo: true, until: r.promo_to, note: r.promo_note, regular };
  // rsrc: skąd cena regularna spoza domu – „gazetka” (cena przekreślona w gazetce) albo „szacunek” (katalog)
  if (regular != null) return { p: regular, promo: false, own: !!own, src: own?.src || null, seen: own?.seen_on || null, rsrc: own ? null : r?.regular_src || null };
  return null;
}

/* ilości */
export function factor(u, p) {
  if (u === p.unit) return 1;
  if ((u === 'g' && p.unit === 'kg') || (u === 'ml' && p.unit === 'l') || (u === 'g' && p.unit === 'l') || (u === 'ml' && p.unit === 'kg')) return .001;
  if (p.conv?.[u] != null) return p.conv[u];
  if (VOL[u] && p.unit === 'l') return VOL[u] / 1000; // płyny: miary kuchenne wprost z objętości
  return null;
}
// miary kuchenne w ml (szklanka 250 ml, jak w polskich przepisach)
export const VOL = { szklanka: 250, 'łyżka': 15, 'łyżeczka': 5 };
// odmiana: [1, 2–4, 5+, ułamek (dopełniacz l. poj.)]
const FORMS = {
  szklanka: ['szklanka', 'szklanki', 'szklanek', 'szklanki'], 'łyżka': ['łyżka', 'łyżki', 'łyżek', 'łyżki'],
  'łyżeczka': ['łyżeczka', 'łyżeczki', 'łyżeczek', 'łyżeczki'], szczypta: ['szczypta', 'szczypty', 'szczypt', 'szczypty'],
  'ząbek': ['ząbek', 'ząbki', 'ząbków', 'ząbka'], 'pęczek': ['pęczek', 'pęczki', 'pęczków', 'pęczka'],
};
const FRACS = [[0.25, '1/4'], [1 / 3, '1/3'], [0.5, '1/2'], [2 / 3, '2/3'], [0.75, '3/4']];
// „1 i 2/3 szklanki”, „3 łyżeczki”, „1/2 ząbka” – ułamki jak w przepisach zamiast 1,67
export function fmtKitchen(a, u) {
  const f = FORMS[u], fr = u === 'ząbek' || u === 'pęczek' ? FRACS.filter(x => x[0] === 0.5) : FRACS;
  let whole = Math.floor(a + 1e-6), rest = a - whole, part = '';
  if (rest > 0.12) { const best = fr.reduce((b, x) => Math.abs(x[0] - rest) < Math.abs(b[0] - rest) ? x : b); if (rest - best[0] > 0.2) whole++; else part = best[1]; }
  if (!whole && !part) part = fr[0][1];
  if (part) return `${whole ? whole + ' i ' : ''}${part} ${f[3]}`;
  const w = whole % 10 >= 2 && whole % 10 <= 4 && (whole % 100 < 12 || whole % 100 > 14) ? f[1] : whole === 1 ? f[0] : f[2];
  return `${whole} ${w}`;
}
export const needOf = (ing, m, p) => { const f = factor(ing.unit, p); return f == null ? null : ing.amt * m * f; };
export const packsFor = (p, q) => Math.max(1, Math.ceil(q / (p.pack || 1) - 1e-6));
export const costProp = (p, s, q) => { const pr = priceOf(p.id, s); return pr ? q * pr.p / (p.pack || 1) : null; };
export const costBuy = (p, s, q) => { const pr = priceOf(p.id, s); if (!pr) return null; return p.loose ? q * pr.p / (p.pack || 1) : packsFor(p, q) * pr.p; };
export function fmtAmt(a, u) {
  if (u === 'g' || u === 'ml') { const big = u === 'g' ? 'kg' : 'l'; if (a >= 1000) return num(a / 1000, 2) + ' ' + big; return (a < 20 ? num(a, 0) : Math.round(a / 5) * 5) + ' ' + u; }
  if (u === 'kg' || u === 'l') return num(a, 2) + ' ' + u;
  if (FORMS[u]) return fmtKitchen(a, u);
  return num(Math.ceil(a * 2 - 1e-6) / 2, 1) + ' ' + esc(u); // jednostka trafia do HTML: zawsze escapowana
}
export function fmtQ(p, q) { if (p.unit === 'kg') return q < 1 ? fmtAmt(q * 1000, 'g') : num(q, 2) + ' kg'; if (p.unit === 'l') return q < 1 ? fmtAmt(q * 1000, 'ml') : num(q, 2) + ' l'; return fmtAmt(q, p.unit); }
export const fmtPack = p => fmtQ(p, p.pack || 1);
export const buyText = (p, q) => p.loose ? 'ok. ' + fmtQ(p, q) : (packsFor(p, q) > 1 ? packsFor(p, q) + ' × ' : '') + fmtPack(p);

/* koszt przepisu dla n porcji w każdym sklepie i w wariancie „mix” */
export function recipeCost(r, n) {
  const m = n / (r.base || 2), res = { tot: { b: 0, l: 0, k: 0 }, miss: { b: 0, l: 0, k: 0 }, mix: 0, mixMiss: 0, promos: [] };
  for (const ing of r.ingredients || []) {
    const p = S.products[ing.pid]; if (!p || p.pantry) continue; const q = needOf(ing, m, p); if (q == null) continue;
    let best = null;
    for (const s of SK) {
      const c = costProp(p, s, q); if (c == null) { res.miss[s]++; continue; }
      res.tot[s] += c; if (best == null || c < best) best = c; if (priceOf(p.id, s).promo) res.promos.push({ pid: p.id, s });
    }
    if (best == null) res.mixMiss++; else res.mix += best;
  }
  return res;
}

/* lista zakupów zgrupowana po produkcie */
export function aggList() {
  const rows = {}, pantry = {}, manual = [];
  for (const it of S.list_items) {
    const p = S.products[it.product_id];
    if (it.manual || !p) { manual.push(it); continue; }
    const b = p.pantry ? pantry : rows, g = b[p.id] ??= { pid: p.id, p, q: 0, docs: [], srcs: new Set() };
    g.q += +it.qty || 0; g.docs.push(it); if (it.recipe_name) g.srcs.add(it.recipe_name);
  }
  const fin = o => Object.values(o).map(g => ({ ...g, done: g.docs.every(d => d.done) }));
  return { rows: fin(rows), pantry: fin(pantry), manual };
}

/* warianty zakupów: 1, 2 lub 3 sklepy; każdy produkt w najtańszym z wybranych */
export function plans(rows) {
  const todo = rows.filter(g => !g.done), subs = [['b'], ['l'], ['k'], ['b', 'l'], ['b', 'k'], ['l', 'k'], ['b', 'l', 'k']];
  return subs.map(st => {
    let total = 0, missing = 0; const assign = {};
    for (const g of rows) {
      let best = null, bs = null;
      for (const s of st) { const c = costBuy(g.p, s, g.q); if (c != null && (best == null || c < best)) { best = c; bs = s; } }
      assign[g.pid] = bs ? { s: bs, c: best } : null;
      if (!g.done) { if (bs) total += best; else missing++; }
    }
    return { key: st.join(''), st, total, missing, assign, todo: todo.length };
  });
}
export function pickPlan(ps, trip, chosenKey) {
  const score = p => p.missing * 1000 + p.total + (p.st.length - 1) * trip;
  const rec = [...ps].sort((a, b) => score(a) - score(b))[0];
  return { rec, chosen: ps.find(p => p.key === chosenKey) || rec };
}

/* ---------- zadania domowe ---------- */
// powtarzanie: d:N – co N dni od wykonania, w:1,4 – w wybrane dni tygodnia (1 = pon), m:D – co miesiąc D. dnia
export const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const isoDow = iso => ((new Date(iso + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1;
export function nextDue(repeat, done = today()) {
  const m = /^(d|w|m):(.+)$/.exec(repeat || ''); if (!m) return null;
  if (m[1] === 'd') return addDays(done, Math.max(1, +m[2] || 1));
  if (m[1] === 'w') { const days = m[2].split(',').map(Number); for (let i = 1; i <= 7; i++) { const d = addDays(done, i); if (days.includes(isoDow(d))) return d; } return addDays(done, 7); }
  const day = Math.min(31, Math.max(1, +m[2] || 1));
  for (let k = 0; k < 3; k++) { // ten albo następny miesiąc (dzień przycięty do długości miesiąca)
    const [y, mo] = done.split('-').map(Number), base = new Date(Date.UTC(y, mo - 1 + k, 1, 12));
    const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0, 12)).getUTCDate();
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), Math.min(day, last), 12)).toISOString().slice(0, 10);
    if (d > done) return d;
  }
  return addDays(done, 30);
}
const DOW = ['pn', 'wt', 'śr', 'czw', 'pt', 'sob', 'nd'];
export function repeatLabel(repeat) {
  const m = /^(d|w|m):(.+)$/.exec(repeat || ''); if (!m) return '';
  if (m[1] === 'd') { const n = +m[2]; return n === 1 ? 'codziennie' : n === 7 ? 'co tydzień' : n === 14 ? 'co 2 tygodnie' : `co ${n} dni`; }
  if (m[1] === 'w') { const ds = m[2].split(',').map(Number).sort(); return ds.length === 7 ? 'codziennie' : 'co tydzień: ' + ds.map(d => DOW[d - 1]).join(', '); }
  return `co miesiąc, ${m[2]}.`;
}
export function dueLabel(due, t = today()) {
  if (!due) return '';
  if (due < t) { const n = Math.round((new Date(t) - new Date(due)) / 864e5); return n === 1 ? 'wczoraj' : `${n} dni temu`; }
  if (due === t) return 'dziś';
  if (due === addDays(t, 1)) return 'jutro';
  const n = Math.round((new Date(due) - new Date(t)) / 864e5);
  return n < 7 ? new Date(due + 'T12:00:00Z').toLocaleDateString('pl-PL', { weekday: 'long', timeZone: 'UTC' }) : dPL(due);
}
// grupa na liście zadań
export function dueGroup(due, t = today()) {
  if (!due) return 'bez';
  if (due < t) return 'zalegle';
  if (due === t) return 'dzis';
  if (due === addDays(t, 1)) return 'jutro';
  if (due <= addDays(t, 7)) return 'tydzien';
  return 'pozniej';
}
// wklejona notatka (np. z Notatek iOS): każda linia to zadanie; znaczniki list i pól wyboru są usuwane
export function parseNote(text) {
  return String(text || '').split(/\r?\n/).map(l => {
    let s = l.trim(), done = false;
    const box = /^(?:[-*•◦▪︎]\s*)?(?:\[( |x|X|✓)\]|[☐☑✓✔✅⬜️])\s*/.exec(s);
    if (box) { done = /[xX✓☑✔✅]/.test(box[0]); s = s.slice(box[0].length); }
    s = s.replace(/^(?:[-*•◦▪]|\d{1,2}[.)])\s+/, '').replace(/[<>{}]/g, ' ').replace(/\s+/g, ' ').trim();
    return { title: s.slice(0, 200), done };
  }).filter(x => x.title.length >= 1);
}

/* ---------- tablica domu: liczniki (odczyty zapisane w treści karteczki, linia „RRRR-MM-DD wartość”) ---------- */
export function parseReadings(body) {
  const out = [];
  for (const line of String(body || '').split('\n')) {
    const m = line.trim().match(/^(\d{4}-\d{2}-\d{2})\s+(-?\d+(?:[.,]\d+)?)$/);
    if (m) out.push({ d: m[1], v: +m[2].replace(',', '.') });
  }
  return out.sort((a, b) => a.d.localeCompare(b.d));
}
export function addReading(body, d, v) {
  const rs = parseReadings(body).filter(r => r.d !== d); rs.push({ d, v });
  rs.sort((a, b) => a.d.localeCompare(b.d));
  let lines = rs.map(r => `${r.d} ${r.v}`);
  while (lines.join('\n').length > 3900) lines = lines.slice(1); // najstarsze odczyty wypadają
  return lines.join('\n');
}
// zużycie od poprzedniego odczytu i średnio na dzień (z ostatnich dwóch odczytów)
export function meterStats(rs) {
  if (!rs.length) return null;
  const last = rs[rs.length - 1], prev = rs[rs.length - 2];
  if (!prev) return { last, prev: null, diff: null, perDay: null };
  const days = Math.max(1, Math.round((Date.parse(last.d) - Date.parse(prev.d)) / 864e5)), diff = Math.round((last.v - prev.v) * 1000) / 1000;
  return { last, prev, diff, days, perDay: diff / days };
}
/* ---------- plan obiadów ---------- */
export function weekDays(start, n = 7) { return Array.from({ length: n }, (_, i) => addDays(start, i)); }
export function dayLabel(iso, t0 = today()) {
  if (iso === t0) return 'Dziś';
  if (iso === addDays(t0, 1)) return 'Jutro';
  const d = new Date(iso + 'T12:00:00Z');
  return d.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(/^./, c => c.toUpperCase());
}
// puste dni tygodnia dostają najstarsze pudełka z zamrażarki (każde pudełko najwyżej tyle razy, ile ma obiadów)
export function fillFromFreezer(days, meals, freezer, perMeal = 2) {
  const busy = new Set(meals.map(m => m.day)), used = {};
  for (const m of meals) if (m.freezer_id && !m.done) used[m.freezer_id] = (used[m.freezer_id] || 0) + (m.servings || perMeal);
  const boxes = [...freezer].sort((a, b) => String(a.frozen_on || '').localeCompare(String(b.frozen_on || '')));
  const out = [];
  for (const day of days) {
    if (busy.has(day)) continue;
    const f = boxes.find(b => (b.portions || 0) - (used[b.id] || 0) >= Math.min(perMeal, b.portions || 0) && (b.portions || 0) - (used[b.id] || 0) > 0);
    if (!f) break;
    const n = Math.min(perMeal, (f.portions || 0) - (used[f.id] || 0));
    used[f.id] = (used[f.id] || 0) + n;
    out.push({ day, freezer_id: f.id, title: f.name, servings: n });
  }
  return out;
}

/* ---------- ostatnie zmiany ---------- */
// wpisy z ostatnich `days` dni (d = „RRRR-MM-DDTGG:MM”), od najnowszych
export function recentChanges(changes, now, days = 7) {
  const lim = now - days * 864e5;
  return changes.filter(c => Date.parse(c.d) >= lim).sort((a, b) => b.d.localeCompare(a.d));
}
// do komunikatu: świeże wpisy nowsze niż ostatnio widziany
export function unseenChanges(changes, seen, now) { return recentChanges(changes, now).filter(c => !seen || c.d > seen); }

/* ---------- ilość wpisana przy dopisywaniu do listy („cebula czerwona 0,4”, „śmietana 30% 2”, „mleko 2 l”, „3x jogurt”) ---------- */
const QU = { kg: 'kg', g: 'g', gr: 'g', dag: 'dag', dkg: 'dag', l: 'l', ml: 'ml', szt: 'szt', op: 'op', x: 'szt', '×': 'szt' };
const QNUM = '(\\d{1,3}(?:[.,]\\d{1,3})?|½|¼)', QUNIT = '(kg|g|gr|dag|dkg|ml|l|szt|sztuk[ia]?|op|opak|opakowani[ea]|x|×)';
export function parseQty(s) {
  const t = String(s || '').trim().replace(/\s+/g, ' ');
  const val = v => v === '½' ? 0.5 : v === '¼' ? 0.25 : parseFloat(v.replace(',', '.'));
  // na końcu: „cebula 0,4”, „mleko 2 l”, „jajka x10”, „jogurt 3x” (nie „mleko 3,2%”)
  let m = t.match(new RegExp(`\\s(?:[x×] ?)?${QNUM} ?${QUNIT}?\\.?$`, 'i')), text;
  if (m) text = t.slice(0, m.index).trim();
  // na początku: „2 śmietany”, „0,5 kg cebuli”, „3x jogurt”
  else if ((m = t.match(new RegExp(`^${QNUM} ?${QUNIT}?\\.? (?=\\D)`, 'i')))) text = t.slice(m[0].length).trim();
  if (!m || !text || !/[a-ząćęłńóśźż]/i.test(text)) return { text: t, n: null, unit: null };
  const n = val(m[1]); if (!(n > 0)) return { text: t, n: null, unit: null };
  const uw = (m[2] || '').toLowerCase();
  return { text, n, unit: !uw ? null : /^sztuk/.test(uw) ? 'szt' : /^opak/.test(uw) ? 'op' : QU[uw] || null };
}
const plN = (v, d = 3) => String(+(+v).toFixed(d)).replace('.', ',');
// ilość w jednostkach produktu (tak jak list_items.qty) i napis do podpowiedzi; null, gdy ilość nie pasuje do produktu
export function qtyFor(p, pq) {
  if (!p || !pq || pq.n == null) return null;
  const n = pq.n, u = pq.unit, pack = +p.pack || 1, whole = Math.abs(n - Math.round(n)) < 1e-9;
  // napis w tej jednostce, w której ktoś wpisał („0,4” → 0,4 kg, „400 g” → 400 g)
  const kgL = q => u === 'g' || u === 'dag' ? `${plN(q * 1000, 0)} g` : `${plN(q)} kg`, lL = q => u === 'ml' ? `${plN(q * 1000, 0)} ml` : `${plN(q)} l`;
  let qty, label;
  if (u === 'kg' || u === 'g' || u === 'dag') { if (p.unit !== 'kg') return null; qty = u === 'g' ? n / 1000 : u === 'dag' ? n / 100 : n; label = kgL(qty); }
  else if (u === 'l' || u === 'ml') { if (p.unit !== 'l') return null; qty = u === 'ml' ? n / 1000 : n; label = lL(qty); }
  else if (u === 'op') { if (!whole) return null; qty = n * pack; label = `${n} op.`; }
  else if (p.loose) { if (u === 'szt') return null; qty = n; label = p.unit === 'kg' ? kgL(n) : `${plN(n)} ${p.unit}`; } // na wagę: sama liczba to kilogramy
  else if (p.unit === 'szt') { if (!whole) return null; qty = n; label = `${n} szt.`; }
  else if (whole) { qty = n * pack; label = `${n} szt.`; } // paczkowane (masło, śmietanka): liczba to sztuki
  else if (p.unit === 'kg' || p.unit === 'l') { qty = n; label = p.unit === 'kg' ? kgL(n) : lL(n); }
  else return null;
  if (!(qty > 0) || qty > (p.unit === 'szt' ? 200 : 60)) return null;
  return { qty: Math.round(qty * 1000) / 1000, label };
}

// dopasowanie słów z odmianą: „śmietany” ~ „śmietana”, „cebuli” ~ „cebula”, „sera” ~ „ser”
export function wordsMatch(qWords, cand) {
  const cw = String(cand || '').split(/[\s,/()-]+/).map(w => w.replace(/%/g, '')).filter(Boolean);
  return qWords.every(q => cw.some(c => {
    if (c.startsWith(q)) return true;
    let k = 0; while (k < q.length && k < c.length && q[k] === c[k]) k++;
    return (q.length >= 4 && k >= Math.max(4, q.length - 2)) || (c.length >= 3 && k === c.length && q.length - c.length <= 2);
  }));
}
