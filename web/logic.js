// Czysta logika: ceny, ilości, koszt przepisu, plan zakupów. Bez DOM, testowalna w Node.
export const STORES = [{ k: 'b', n: 'Biedronka' }, { k: 'l', n: 'Lidl' }, { k: 'k', n: 'Kaufland' }, { k: 'i', n: 'Intermarché' }, { k: 'r', n: 'Rossmann' }];
export const SK = STORES.map(s => s.k);
export const SN = Object.fromEntries(STORES.map(s => [s.k, s.n]));

export const S = { products: {}, prices: {}, recipes: {}, hh: {}, hhp: {}, receipts: [], receipt_items: [], settings: {}, reactions: [], list_items: [], freezer: [], offers: [], scrape_runs: [], bad: {}, loaded: {} };

// przepisy wspólne + własne przepisy domu (wpisane ręcznie) w jednym słowniku
function mergeRecipes() {
  S.recipes = { ...(S.catalog || {}) };
  for (const r of S.own || []) S.recipes[r.id] = { ...r, own: true, source: 'wlasny', default_active: true, inspired_by: null, sides: r.sides || '', thaw: r.thaw || '' };
}
export function setTable(t, data) {
  data = data || [];
  if (t === 'products') S.products = Object.fromEntries(data.map(r => [r.id, r]));
  else if (t === 'recipes') { S.catalog = Object.fromEntries(data.map(r => [r.id, r])); mergeRecipes(); }
  else if (t === 'hh_own_recipes') { S.own = data; mergeRecipes(); }
  else if (t === 'prices') { const o = {}; for (const r of data) (o[r.product_id] ??= {})[r.store] = r; S.prices = o; }
  else if (t === 'hh_recipes') S.hh = Object.fromEntries(data.map(r => [r.recipe_id, r]));        // przepisy odblokowane/usunięte w tym domu
  else if (t === 'hh_settings') S.settings = data[0] || {};
  else if (t === 'hh_prices') { const o = {}; for (const r of data) (o[r.product_id] ??= {})[r.store] = r; S.hhp = o; } // ceny wpisane przez dom
  else if (t === 'hh_bad_offers') { const b = {}; for (const r of data) (b[r.product_id] ??= {})[r.store] = r; S.bad = b; } // promocje ukryte przyciskiem „Zła cena”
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
// Stała promocja z Waszych paragonów: produkt kupiony w tym sklepie co najmniej 2 razy w ostatnich 60 dniach,
// za każdym razem z rabatem (np. „Mega Paka” albo cena z aplikacją) → zwykle płacicie tyle, ile po rabacie.
// Zwraca ułamek ceny regularnej (mediana) i datę ostatniego zakupu albo null.
export function receiptHabit(pid, s) {
  const items = S.receipt_items || []; if (!items.length) return null;
  const rc = new Map((S.receipts || []).map(r => [r.id, r]));
  const buys = items.filter(i => i.product_id === pid).map(i => ({ i, r: rc.get(i.receipt_id) }))
    .filter(x => x.r && x.r.store === s && x.r.bought_on && daysSince(x.r.bought_on) <= 60 && +x.i.unit_price > 0 && +x.i.qty > 0)
    .map(x => ({ on: x.r.bought_on, f: +x.i.total / (+x.i.unit_price * +x.i.qty) })).filter(x => x.f > 0 && x.f <= 1.02)
    .sort((a, b) => b.on.localeCompare(a.on));
  if (buys.length < 2 || buys.some(b => b.f > 0.9)) return null;
  const fs = buys.map(b => b.f).sort((a, b) => a - b);
  return { f: fs[Math.floor(fs.length / 2)], last: buys[0].on, n: buys.length };
}
// promocja z gazetki oznaczona w domu jako „Zła cena”: pomijamy ją do końca ważności; nowa oferta w innej cenie znowu się liczy
export function hiddenOffer(pid, s) {
  const b = S.bad?.[pid]?.[s], r = S.prices[pid]?.[s];
  return b && r?.promo != null && b.until >= today() && Math.abs(+b.price - +r.promo) < 0.005 ? b : null;
}
export function priceOf(pid, s) {
  const r = S.prices[pid]?.[s], own = S.hhp[pid]?.[s]; const t = today();
  const regular = own ? +own.regular : r?.regular != null ? +r.regular : null;
  const flyer = r?.promo != null && !hiddenOffer(pid, s) && (!r.promo_from || r.promo_from <= t) && (!r.promo_to || r.promo_to >= t) && !(regular != null && own && +r.promo > regular) ? +r.promo : null;
  // cena promocyjna z Waszego paragonu: ważna 7 dni od zakupu (tyle zwykle trwa promocja z gazetki)
  const mine = own?.promo != null && own.promo_on && own.promo_on <= t && daysSince(own.promo_on) <= 6 && (regular == null || +own.promo < regular) ? +own.promo : null;
  if (mine != null && (flyer == null || mine < flyer)) return { p: mine, promo: true, until: null, note: `z paragonu ${dPL(own.promo_on)}`, regular, own: true, src: 'paragon', seen: own.promo_on };
  const habit = regular != null && own ? receiptHabit(pid, s) : null, usual = habit ? Math.round(regular * habit.f * 100) / 100 : null;
  if (usual != null && (flyer == null || usual < flyer)) return { p: usual, promo: true, until: null, note: `stała promocja – tyle płacicie (${habit.n} paragony)`, regular, own: true, src: 'paragon', seen: habit.last, habit: true };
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
// „przy zakupie 3”, „każda z 2 sztuk”, „2+1 gratis”: od ilu sztuk (albo kg) działa cena promocyjna
export function promoMin(note) {
  const n = String(note || ''), m = /przy zakupie (\d)(?!\d)|ka[zż]d[aey] z (\d)(?!\d)/i.exec(n), g = /(\d)\s*\+\s*(\d)\s*gratis/i.exec(n);
  return m ? +(m[1] || m[2]) : g ? +g[1] + +g[2] : 1;
}
// cena przy konkretnej ilości: za mało sztuk do promocji → cena regularna (need/offer mówią, ile trzeba wziąć i po ile)
export function priceAt(p, s, q) {
  const pr = priceOf(p.id, s); if (!pr?.promo || pr.src === 'paragon') return pr;
  const need = promoMin(pr.note), have = p.loose ? q : packsFor(p, q);
  if (need <= 1 || have >= need - 1e-6 || pr.regular == null || pr.regular <= pr.p) return pr;
  return { ...pr, p: pr.regular, promo: false, need, offer: pr.p };
}
export const costBuy = (p, s, q) => { const pr = priceAt(p, s, q); if (!pr) return null; return p.loose ? q * pr.p / (p.pack || 1) : packsFor(p, q) * pr.p; };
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
/* ---------- „Jak w oryginale”: dopasowanie linijek oryginału do składników i skala ilości ---------- */
const ofold = t => String(t || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const OSTOP = new Set(['swieze', 'swiezy', 'swiezej', 'puszka', 'opakowanie', 'naturalny', 'drobny', 'duzy', 'duze', 'kostka', 'plastry', 'premium', 'butelka', 'sloik']);
const OUNIT = [[/^(kg|kilo\w*)$/, 'g', 1000], [/^(g|gr|gram\w*)$/, 'g', 1], [/^(dag|dkg)$/, 'g', 10], [/^(l|litr\w*|L)$/, 'ml', 1000], [/^ml$/, 'ml', 1],
  [/^(lyzk\w*|lyzek)$/, 'łyżka', 1], [/^lyzecz\w*$/, 'łyżeczka', 1], [/^szklan\w*$/, 'szklanka', 1], [/^(zab\w*)$/, 'ząbek', 1], [/^(szt\w*|sztuk\w*)$/, 'szt', 1]];
const ONUM = { 'pol': 0.5, 'polowa': 0.5, 'polowy': 0.5, 'polowe': 0.5, 'jedna': 1, 'jeden': 1, 'jedno': 1, 'dwa': 2, 'dwie': 2, 'trzy': 3, 'cztery': 4, 'piec': 5, 'szesc': 6, 'poltorej': 1.5, 'poltora': 1.5 };
function oNum(t) {
  t = t.replace(/[½¼¾⅓⅔]/g, c => ({ '½': '.5', '¼': '.25', '¾': '.75', '⅓': '.333', '⅔': '.667' })[c]);
  const fr = t.match(/^(\d+)\/(\d+)$/); if (fr) return +fr[1] / +fr[2];
  const rg = t.match(/^(\d+(?:[.,]\d+)?)[-–](\d+(?:[.,]\d+)?)$/); if (rg) return (+rg[1].replace(',', '.') + +rg[2].replace(',', '.')) / 2;
  const n = +t.replace(',', '.').replace(/^\./, '0.'); return Number.isFinite(n) && n > 0 ? n : ONUM[t] ?? null;
}
// pary (ilość, jednostka) z linijki oryginału, np. „1 duża pierś - około 700 g” → [{1 szt}, {700 g}]
export function origQty(line) {
  const t = ofold(line).replace(/(\d),(\d)/g, '$1.$2').replace(/(\d+)\s+i\s+(pol|½|1\/2)\b/g, (_, a) => String(+a + 0.5)).replace(/(\d+)\s+i\s+(\d+)\/(\d+)/g, (_, a, b, c) => String(+a + b / c))
    .replace(/(\d)\s*(kg|g|dag|dkg|ml|l)\b/g, '$1 $2').replace(/(\d)\s*x\b/g, '$1');
  const w = t.split(/[\s(),;:]+/).filter(Boolean), out = [];
  for (let i = 0; i < w.length; i++) {
    const n = oNum(w[i]); if (n == null) continue;
    let j = i + 1; if (/^(duz\w*|mal\w*|sred\w*|sporej?|wiekszy|plask\w*|czubat\w*|pelna|okolo|ok)$/.test(w[j] || '')) j++;
    const u = OUNIT.find(([re]) => re.test(w[j] || ''));
    out.push(u ? { n: n * u[2], u: u[1] } : { n, u: 'szt' });
  }
  return out;
}
const OFAM = { g: 'g', kg: 'g', ml: 'v', l: 'v', 'łyżka': 'v', 'łyżeczka': 'v', szklanka: 'v' };
const OBASE = { g: 1, kg: 1000, ml: 1, l: 1000, 'łyżka': 15, 'łyżeczka': 5, szklanka: 250 };
const sameFam = (a, b) => a === b || (OFAM[a] && OFAM[a] === OFAM[b]);
const toBase = (n, u) => n * (OBASE[u] || 1);
const OCOLOR = /^(zielon|czerwon|bial|czarn|ciemn|jasn|slodk|ostr)/;
const OGENERIC = new Set(['ser', 'sos', 'mieso', 'maka', 'olej', 'przyprawa', 'mix', 'pasta']);
const OWEAK = new Set(['mielony', 'mielona', 'mielone', 'krojone']);
// słowa produktu z wagą: pierwsze słowo nazwy i słów kluczowych (rzeczownik) liczy się bardziej niż przymiotniki
function prodWords(p) {
  const m = new Map();
  for (const phrase of [p.name, ...(p.kw || [])]) {
    const ws = String(phrase || '').replace(/\(.*?\)/g, ' ').split(/\s+/).map(ofold).map(w => w.replace(/[^a-z]/g, ''));
    const end = ws.findIndex((w, k) => k > 0 && /^(z|ze|do|w|na|od|dla)$/.test(w)); // „oliwa z oliwek”: liczy się „oliwa”
    ws.slice(0, end > 0 ? end : undefined).forEach((w, k) => {
      if (w.length < 3 || OSTOP.has(w) || OCOLOR.test(w)) return;
      m.set(w, Math.max(m.get(w) || 0, OWEAK.has(w) ? 2 : k > 0 ? 3 : OGENERIC.has(w) || w.length <= 3 ? 6 : 10));
    });
  }
  return m;
}
const stemHit = (w, lw) => {
  const st = w.length <= 3 ? w : w.slice(0, w.length > 5 ? w.length - 2 : w.length - 1);
  return lw.findIndex(x => x.startsWith(st) || (x.length >= 4 && w.startsWith(x)));
};
/** Dopasowuje linijki oryginału do składników przepisu i wylicza skalę ilości oryginału względem przepisu (m dla base).
 *  Zwraca { lines: [{ text, head, i }], scale } — i to indeks składnika w r.ingredients albo -1. */
export function origPlan(r) {
  const items = r.orig?.items || [], ings = r.ingredients || [];
  const used = new Set(), ratios = [];
  const lines = items.map(text => {
    const head = /:\s*$/.test(text) && text.length < 60;
    if (head) return { text, head, i: -1 };
    const lw = ofold(text).split(/[^a-z]+/).filter(Boolean);
    let best = -1, bestScore = 0;
    ings.forEach((ing, k) => {
      const p = S.products[ing.pid]; if (!p) return;
      let sc = 0;
      for (const [w, wt] of prodWords(p)) { const at = stemHit(w, lw); if (at >= 0) sc += wt - Math.min(at, 6) * 0.5 + (lw[at] === w ? 1 : 0); }
      if (sc <= 0) return;
      sc -= (used.has(k) ? 4 : 0);
      if (sc > bestScore) { bestScore = sc; best = k; }
    });
    if (best >= 0) {
      const ing = ings[best], q = origQty(text).find(x => sameFam(x.u, ing.unit) || (x.u === ing.unit));
      if (!used.has(best) && q && ing.amt > 0 && !S.products[ing.pid]?.pantry) ratios.push(toBase(q.n, q.u) / toBase(ing.amt, ing.unit));
      used.add(best);
    }
    return { text, head, i: best };
  });
  ratios.sort((a, b) => a - b);
  const y = String(r.orig?.yield || '').match(/(\d+)(?:\s*[-–]\s*(\d+))?\s*(porc|os[oó]b|osoby)/i);
  const byYield = y ? (y[2] ? (+y[1] + +y[2]) / 2 : +y[1]) / (r.base || 2) : null;
  // mediana proporcji ilości; przy mniej niż 3 porównaniach pewniejsza jest liczba porcji z oryginału
  let scale = ratios.length >= 3 || (ratios.length && byYield == null) ? ratios[Math.floor(ratios.length / 2)] : byYield;
  if (scale != null) scale = Math.min(20, Math.max(0.2, scale));
  return { lines, scale };
}

/* ---------- własne przepisy: linijka składnika → produkt z katalogu i ilość ---------- */
const NOT_FOOD = new Set(['chemia', 'higiena', 'zwierzęta', 'dom', 'dziecko', 'napoje']);
let popN = -1, POP = {};
function popularity() {
  const n = Object.keys(S.recipes).length; if (n === popN) return POP;
  POP = {}; for (const r of Object.values(S.recipes)) for (const i of r.ingredients || []) POP[i.pid] = (POP[i.pid] || 0) + 1;
  popN = n; return POP;
}
/** Najlepiej pasujący produkt dla linijki typu „500 g piersi z kurczaka” albo null. */
const QWORD = /^(\d.*|g|gr|kg|dag|dkg|ml|l|lyz\w*|szklan\w*|szt\w*|sztuk\w*|zab\w*|pol|polowa|polowy|garsc\w*|szczypt\w*|puszk\w*|opakowan\w*|kostk\w*|duz\w*|mal\w*|nieduz\w*|sredni\w*|okolo|ok|kilka|troche|odrobin\w*|spor\w*|pelna|plask\w*|czubat\w*|np|lub|albo|i|z|ze|do|na|w|x|po|oraz)$/;
const OALIAS = { cukru: 'cukier', cukrem: 'cukier', jajek: 'jajka', jaj: 'jajka', jajkiem: 'jajka', jajko: 'jajka', jajkami: 'jajka' };
export function productForLine(text) {
  const lw = ofold(String(text).replace(/\(.*?\)/g, ' ')).split(/[^a-z0-9]+/).filter(w => w && !QWORD.test(w)).map(w => OALIAS[w] || w); if (!lw.length) return null;
  const pop = popularity(); let best = null, bs = 0;
  const pct = String(text).match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1]?.replace(',', '.');
  for (const p of Object.values(S.products)) {
    if (NOT_FOOD.has(p.cat)) continue;
    const per = new Map(); // każde słowo linijki liczy się raz (najlepsze dopasowanie)
    for (const [w, wt] of prodWords(p)) { const at = stemHit(w, lw); if (at >= 0) per.set(at, Math.max(per.get(at) || 0, wt - Math.min(at, 6) * 0.5 + (lw[at] === w ? 1 : 0))); }
    let sc = [...per.values()].reduce((a, b) => a + b, 0);
    if (sc < 6) continue;
    const np = String(p.name).match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1]?.replace(',', '.');
    if (np && pct) sc += np === pct ? 4 : -4;                       // „śmietanka 30%” → Śmietanka 30%, nie 18%
    const nameW = String(p.name).replace(/\(.*?\)/g, ' ').split(/\s+/).map(ofold).map(w => w.replace(/[^a-z]/g, '')).filter(w => w.length >= 3 && !OSTOP.has(w));
    sc -= nameW.filter(w => stemHit(w, lw) < 0).length * 1.5;      // „Mleko owsiane” przegrywa z „Mleko” przy linijce „mleko”
    sc += Math.min(2, Math.log1p(pop[p.id] || 0) / 2);              // produkty z przepisów są pewniejsze niż rzadkie warianty
    if (sc > bs) { bs = sc; best = p; }
  }
  return bs >= 6 ? best : null;
}
/** Składnik przepisu z linijki: { pid, amt, unit } albo null, gdy produkt nie pasuje. */
export function ingredientFromLine(text) {
  const p = productForLine(text); if (!p) return null;
  const qs = origQty(text), ok = q => q.n > 0 && q.n <= 100000;
  const conv = qs.find(q => ok(q) && (p.pantry || factor(q.u, p) != null));
  if (conv) return { pid: p.id, amt: +conv.n.toFixed(4), unit: conv.u };
  if (p.pantry) return { pid: p.id, amt: 1, unit: 'szczypta' };
  const any = qs.find(ok);
  return { pid: p.id, amt: any ? +any.n.toFixed(4) : 1, unit: any ? any.u : 'szt' };
}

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
    // kupione i niekupione osobno: dopisana później cebula nie zwiększa się o tę, która jest już w koszyku
    const b = p.pantry ? pantry : rows, g = b[p.id + (it.done ? '|kupione' : '')] ??= { pid: p.id, p, q: 0, docs: [], srcs: new Set(), done: !!it.done };
    g.q += +it.qty || 0; g.docs.push(it); if (it.recipe_name) g.srcs.add(it.recipe_name);
  }
  const fin = o => Object.values(o).sort((a, b) => a.done - b.done);
  return { rows: fin(rows), pantry: fin(pantry), manual };
}

/* warianty zakupów: 1, 2 lub 3 sklepy (spośród tych, które mają ceny produktów z listy); każdy produkt w najtańszym z wybranych */
export function storeSubsets(keys, max = 3) {
  const out = [];
  const go = (i, cur) => { if (cur.length) out.push(cur); if (cur.length === max) return; for (let j = i; j < keys.length; j++) go(j + 1, [...cur, keys[j]]); };
  go(0, []); return out;
}
export function plans(rows, stores = SK) {
  const todo = rows.filter(g => !g.done);
  const live = stores.filter(s => rows.some(g => costBuy(g.p, s, g.q) != null));
  const subs = storeSubsets(live.length ? live : stores.slice(0, 3));
  return subs.map(st => {
    let total = 0, missing = 0; const assign = {};
    for (const g of rows) {
      let best = null, bs = null;
      for (const s of st) { const c = costBuy(g.p, s, g.q); if (c != null && (best == null || c < best)) { best = c; bs = s; } }
      if (!(g.done && g.pid in assign)) assign[g.pid] = bs ? { s: bs, c: best } : null; // ta sama rzecz kupiona i do kupienia: liczy się ta do kupienia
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

/* ---------- kiedy sklepy są zamknięte ---------- */
// Niedziela Wielkanocna (algorytm Meeusa) – od niej zależą Poniedziałek Wielkanocny, Zielone Świątki i Boże Ciało
export function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31), da = (h + l - 7 * m + 114) % 31 + 1;
  return `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
}
// Niedziele handlowe (ustawa o ograniczeniu handlu, stan na grudzień 2026): ostatnia stycznia, kwietnia, czerwca i sierpnia,
// niedziela przed Wielkanocą i trzy niedziele przed Wigilią. Wigilia jest wolna od 2025 r.
export function tradeSunday(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  if ([1, 4, 6, 8].includes(m) && addDays(iso, 7).slice(5, 7) !== iso.slice(5, 7) && !holiday(iso)) return true;
  if (iso === addDays(easter(y), -7)) return true;
  return m === 12 && d < 24 && d >= 3;
}
export function holiday(iso) {
  const y = +iso.slice(0, 4), e = easter(y);
  return ({ '01-01': 'Nowy Rok', '01-06': 'Trzech Króli', '05-01': 'Święto Pracy', '05-03': 'Święto 3 Maja', '08-15': '15 sierpnia', '11-01': 'Wszystkich Świętych', '11-11': 'Święto Niepodległości',
    '12-24': 'Wigilia', '12-25': 'Boże Narodzenie', '12-26': 'Boże Narodzenie' })[iso.slice(5)]
    || (iso === e || iso === addDays(e, 1) ? 'Wielkanoc' : iso === addDays(e, 49) ? 'Zielone Świątki' : iso === addDays(e, 60) ? 'Boże Ciało' : null);
}
export const shopsClosed = iso => !!holiday(iso) || (isoDow(iso) === 7 && !tradeSunday(iso));
/** Najbliższa (albo trwająca) przerwa w handlu: { from, to, n, last – ostatni dzień zakupów, reopen, open – czy dziś jest otwarte, left – dni do przerwy }. */
export function shopBreak(t0 = today()) {
  let from = t0; while (!shopsClosed(from)) from = addDays(from, 1);
  let to = from; while (shopsClosed(addDays(to, 1))) to = addDays(to, 1);
  const open = from !== t0;
  if (!open) while (shopsClosed(addDays(from, -1))) from = addDays(from, -1);
  const span = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  return { from, to, n: span(from, to) + 1, last: addDays(from, -1), reopen: addDays(to, 1), open, left: open ? span(t0, from) : 0, short: open && addDays(from, -1) === addDays(easter(+from.slice(0, 4)), -1) };
}
// kiedy o niej mówić: zwykłą niedzielę dzień wcześniej, dłuższą przerwę cztery dni wcześniej, a gdy trwa – zawsze
export function shopNotice(t0 = today()) {
  const b = shopBreak(t0); if (b.open && b.left > (b.n > 1 ? 4 : 1)) return null;
  const wd = iso => iso === t0 ? 'dziś' : iso === addDays(t0, 1) ? 'jutro' : ['w poniedziałek', 'we wtorek', 'w środę', 'w czwartek', 'w piątek', 'w sobotę', 'w niedzielę'][isoDow(iso) - 1];
  const dd = iso => `${+iso.slice(8)}.${iso.slice(5, 7)}`, dn = n => n === 1 ? 'dzień' : 'dni';
  const range = b.n === 1 ? dd(b.from) : b.from.slice(5, 7) === b.to.slice(5, 7) ? `${+b.from.slice(8)}–${dd(b.to)}` : `${dd(b.from)}–${dd(b.to)}`;
  if (!b.open) return { ...b, title: 'Duże sklepy są dziś zamknięte', text: `Otworzą się ${wd(b.reopen)}, ${dd(b.reopen)}.` };
  return { ...b, title: b.n === 1 ? `${wd(b.from).replace(/^./, c => c.toUpperCase())} sklepy zamknięte` : `Sklepy zamknięte ${range} (${b.n} ${dn(b.n)})`,
    text: `${b.n === 1 ? 'Zakupy zróbcie jeszcze dziś' : b.last === t0 ? 'Dziś jest ostatni dzień na zakupy' : `Ostatnie zakupy ${wd(b.last)}, ${dd(b.last)}`}${b.short ? ' (do 14:00)' : ''}. Otwarte znowu ${b.n === 1 ? wd(b.reopen) : `od ${dd(b.reopen)}`}.` };
}

/* ---------- co zwykle kupujecie (z paragonów domu) ---------- */
// Rzeczy kupione w co najmniej dwóch różnych dniach w ostatnich 90 dniach, których nie ma na liście.
// Najpierw te, na które „pora”: od ostatniego zakupu minęło tyle, ile zwykle mija między zakupami.
export function usuals(max = 8, t0 = today()) {
  const rc = new Map((S.receipts || []).map(r => [r.id, r])), g = new Map();
  for (const i of S.receipt_items || []) {
    const r = rc.get(i.receipt_id), p = S.products[i.product_id]; if (!r?.bought_on || !(+i.qty > 0) || +i.total <= 0) continue;
    if (daysSince(r.bought_on) > 90 || p?.pantry || (!p && !i.name)) continue;
    const k = p ? p.id : '~' + i.name.trim().toLowerCase(), e = g.get(k) || g.set(k, { p, name: p ? p.name : i.name.trim(), days: new Map() }).get(k);
    const on = String(r.bought_on), d = e.days.get(on) || { q: 0, w: false }; d.q += +i.qty; d.w ||= !!i.weighed; e.days.set(on, d);
  }
  const listed = new Set(S.list_items.map(x => x.product_id && !x.manual ? x.product_id : '~' + String(x.name || '').trim().toLowerCase()));
  const out = [];
  for (const [k, e] of g) {
    if (e.days.size < 2 || listed.has(k)) continue;
    const ds = [...e.days.keys()].sort(), last = ds[ds.length - 1], gap = Math.max(1, (Date.parse(last) - Date.parse(ds[0])) / 864e5 / (ds.length - 1));
    const qs = [...e.days.values()].map(d => d.q).sort((a, b) => a - b), mid = qs[Math.floor((qs.length - 1) / 2)], w = [...e.days.values()].some(d => d.w);
    const qty = !e.p ? Math.max(1, Math.round(mid)) : w && ['kg', 'l'].includes(e.p.unit) ? Math.max(0.1, Math.round(mid * 10) / 10) : Math.max(1, Math.round(mid)) * (e.p.pack || 1);
    out.push({ k, pid: e.p?.id || null, name: e.name, qty, n: ds.length, last, due: ((Date.parse(t0) - Date.parse(last)) / 864e5) / gap });
  }
  return out.sort((a, b) => (b.due >= 1) - (a.due >= 1) || b.n - a.n || a.last.localeCompare(b.last) || a.name.localeCompare(b.name, 'pl')).slice(0, max);
}

/** Ostatnio na liście zakupów (zapisuje baza): najnowsze pierwsze, bez tego, co na liście jest teraz. */
export function recents(max = 24) {
  const listed = new Set(S.list_items.map(x => x.product_id && !x.manual ? x.product_id : '~' + String(x.name || '').trim().toLowerCase()));
  return [...(S.hh_recent || [])].filter(r => !listed.has(r.key) && (r.product_id ? S.products[r.product_id] && !S.products[r.product_id].pantry : r.name))
    .sort((a, b) => String(b.last_at).localeCompare(String(a.last_at)) || a.key.localeCompare(b.key)).slice(0, max)
    .map(r => ({ key: r.key, pid: r.product_id || null, name: r.product_id ? S.products[r.product_id].name : r.name, qty: +r.qty || 0 }));
}

/* ---------- kolory domowników ---------- */
export const PCOLORS = { niebieski: ['Niebieski', '#2F6BD8'], roz: ['Różowy', '#C2347F'], zielony: ['Zielony', '#2E7D4F'], pomarancz: ['Pomarańczowy', '#B8560F'], fiolet: ['Fioletowy', '#7448D6'], mieta: ['Miętowy', '#0F766E'], zolty: ['Żółty', '#8A6D00'], szary: ['Szary', '#5B6275'] };
export const personKey = n => String(n || '').trim().toLowerCase();
/** Imię → kolor. Wybrane w domu mają pierwszeństwo, reszta dostaje po kolei pierwszy wolny (tak samo na każdym telefonie). */
export function personColors(members, chosen) {
  const keys = Object.keys(PCOLORS), out = {}, people = [...new Set(members.map(m => personKey(m.name)).filter(Boolean))];
  for (const c of chosen) if (PCOLORS[c.color]) out[c.person] = c.color;
  const used = new Set(people.map(p => out[p]).filter(Boolean));
  people.forEach((p, i) => { if (!out[p]) { out[p] = keys.find(k => !used.has(k)) || keys[i % keys.length]; used.add(out[p]); } });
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
