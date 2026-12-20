// Paragony: odczyt tekstu (PDF / zrzut ekranu) i rozbiór na pozycje. Wszystko dzieje się w telefonie.
// Część „parse…” to czyste funkcje bez DOM (testowane w scripts/test.mjs).

export function norm(s) {
  let out = '';
  for (const c of String(s).toLowerCase()) {
    if (c === 'ł') { out += 'l'; continue; }
    const base = c.normalize('NFD')[0];
    out += base.length === 1 ? base : c;
  }
  return out;
}
const num = s => parseFloat(String(s).replace(/\s/g, '').replace(',', '.'));
const r2 = v => Math.round(v * 100) / 100;

export const STORE_NAMES = { b: 'Biedronka', l: 'Lidl', k: 'Kaufland', z: 'Żabka', d: 'Dino', a: 'Aldi', n: 'Netto', au: 'Auchan', c: 'Carrefour', s: 'Stokrotka', r: 'Rossmann', i: 'Intermarché', inne: 'Inny sklep' };
export function detectStore(text) {
  const t = norm(text);
  const rules = [['b', /jeronimo martins|biedronk/], ['l', /\blidl\b/], ['k', /kaufland/], ['z', /zabka|zappka/], ['d', /\bdino\b/], ['a', /\baldi\b/], ['n', /\bnetto\b/], ['au', /auchan/], ['c', /carrefour/], ['s', /stokrotk/], ['r', /rossmann/], ['i', /intermarch|\bitm\b|les mousquetaires/]];
  for (const [k, re] of rules) if (re.test(t)) return k;
  return 'inne';
}

export function findDate(text, todayIso) {
  const today = new Date((todayIso || new Date().toISOString().slice(0, 10)) + 'T12:00:00');
  const ok = d => d && !isNaN(d) && d <= new Date(today.getTime() + 864e5) && today - d < 3 * 365 * 864e5;
  const cands = [];
  for (const m of text.matchAll(/(20\d\d)[-./](\d{1,2})[-./](\d{1,2})/g)) cands.push(new Date(+m[1], m[2] - 1, +m[3], 12));
  for (const m of text.matchAll(/(?<!\d)(\d{1,2})[-./](\d{1,2})[-./](20\d\d|\d\d)(?!\d)/g)) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; cands.push(new Date(y, m[2] - 1, +m[1], 12)); }
  const d = cands.find(ok);
  return d ? d.toLocaleDateString('sv-SE') : null;
}

const AMOUNT = /(-?\d{1,4}[,.]\s?\d{2})\s*(?:zl|pln)?\s*[a-g]?\s*\*?\s*$/;
const QTY = /(\d{1,3}(?:[,.]\d{1,3})?)\s*(szt\.?|kg|op\.?)?\s*[x×*]\s*(\d{1,4}[,.]\d{2})(?:\s*(?:zl|pln)?(?:\s*\/\s*(?:kg|szt\.?))?)?/;
const JUNK = /paragon|niefiskaln|\bnip\b|kasa\b|kasjer|sprzedaz opodatk|\bptu\b|\bvat\b|reszta|gotowk|karta\b|karty|platnosc|zaplacono|nr sys|nr transakcji|terminal|\bwww\.|\btel\b|\bbdo\b|numer|transakcj|^\s*data\b|godz|\bul\.|sklep nr|kod pocztowy|podsumowanie|zaplac|wydano|kwota|\bsuma\b|razem|do zaplaty|lacznie|sprzedaz|e-paragon|faktur|dziekujemy|zapraszamy|oszczedzasz|zaoszczedz|punkty|\bpkt\b/;
const DISCOUNT = /rabat|upust|opust|obnizk|promocj|kupon|znizk|taniej|lidl plus|moja biedronka|kaufland card|okazj|gratis/;
const TOTAL = /\b(suma|razem|do zaplaty|lacznie|zaplacono|kwota)\b/;

export function findTotal(lines) {
  for (const l of lines) {
    const t = norm(l);
    if (!TOTAL.test(t) || /ptu|vat|opodatk|rabat|opust|upust|obnizk|oszczed|udzielon/.test(t)) continue;
    const m = t.match(/(\d{1,5}[,.]\s?\d{2})/g);
    if (m) return num(m[m.length - 1]);
  }
  return null;
}

// Rozbiór tekstu paragonu na pozycje. Obsługuje:
//   „Mleko UHT 1L  2 x3,49  6,98C”, „Banany luz 0,756 x4,99 3,77C”,
//   nazwę w jednej linii i „1 x5,99 5,99C” w następnej, rabaty „Rabat -1,00” pod pozycją.
// OCR gubi przecinki w kwotach („2x 529 1058” zamiast „2x 5,29 10,58”) i wstawia kreski („0,130x — 9,99”).
// Przy wzorze „ilość x cena wartość” dopisujemy przecinek przed dwiema ostatnimi cyframi, gdy ilość × cena = wartość.
const QTY_LOOSE = /(\d{1,3}(?:[,.]\d{1,3})?)\s*(szt\.?|kg|op\.?)?\s*[x×*]\s*[—–-]?\s*(\d{1,4}(?:[,.]\d{2})?)\s+(-?\d{1,5}(?:[,.]\d{2})?)(\s*[a-gA-G]?\s*\*?\s*)$/;
// waga rozbita przez OCR: „C 0 400 x16,99 6,80”, „0 ,400 x…”, „0, 400 x…” → „0,400 x16,99 6,80” (gdy waga × cena = wartość)
const SPLIT_KG = /(^|\s)(\d{1,2})\s*[,.]?\s+[,.]?\s*(\d{3})\s*[x×*]\s*(\d{1,4}[,.]\d{2})\s+(-?\d{1,5}[,.]\d{2})/;
export function fixOcrLine(line) {
  const k = line.match(SPLIT_KG);
  if (k) { const q = +`${k[2]}.${k[3]}`, p = num(k[4]), v = num(k[5]); if (q > 0 && Math.abs(q * p - v) <= Math.max(0.02, v * 0.01)) line = line.slice(0, k.index) + `${k[1]}${k[2]},${k[3]} x${k[4]} ${k[5]}` + line.slice(k.index + k[0].length); }
  const m = line.match(QTY_LOOSE); if (!m) return line;
  const money = v => /[,.]\d{2}$/.test(v) ? v.replace('.', ',') : v.length >= 3 ? v.slice(0, -2) + ',' + v.slice(-2) : null;
  const price = money(m[3]), value = money(m[4]); if (!price || !value) return line;
  const q = num(m[1]), p = num(price), v = num(value);
  if (!(q > 0 && p > 0) || Math.abs(q * p - v) > Math.max(0.02, v * 0.01)) return line;
  return line.slice(0, m.index) + `${m[1]}${m[2] ? ' ' + m[2] : ''} x ${price} ${value}${m[5]}`;
}
export function parseItems(lines) {
  const items = []; let pending = null, started = false, discNext = false, afterDisc = false;
  const amountOnly = l => /^\s*-?\s?\d{1,4}[,.]\s?\d{2}\s*$/.test(l || '');
  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    let line = fixOcrLine(raw.replace(/\s+/g, ' ').trim()); if (!line) continue;
    if (items.length && /^-?\d{1,4}[,.]\d{2}\s+[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]{3}/.test(line)) line = line.replace(/^-?\d{1,4}[,.]\d{2}\s+/, '');
    if (DISCOUNT.test(norm(line))) line = line.replace(/(^|[^\d,.])(-?\s?)(\d{2,5})\s*$/, (m, pre, sg, d) => `${pre}${sg}${d.slice(0, -2) || '0'},${d.slice(-2)}`);
    const t = norm(line);
    if (started && /^(suma|razem|sprzedaz opodatk|ptu|do zaplaty|podsumowanie)/.test(t)) break;
    if (started && /(rabat|opust|upust|obnizk)\w*\s+(lacznie|razem)|lacznie\s+(rabat|opust|upust)|udzielono/.test(t)) break;
    const am = t.match(AMOUNT), q = t.match(QTY);
    const letters = (t.replace(QTY, ' ').replace(AMOUNT, ' ').match(/[a-z]{2,}/g) || []).filter(w => !/^(szt|kg|zl|pln|op|x)$/.test(w));
    // rabat pod pozycją: „Rabat -1,00”, „Opust -2,47”
    if (am && DISCOUNT.test(t) && items.length) {
      const v = Math.abs(num(am[1])); const last = items[items.length - 1];
      if (v > 0 && v < last.total + 0.001 && (num(am[1]) < 0 || /-\s*\d/.test(line) || /rabat|upust|opust|obnizk|kupon|znizk/.test(t))) { last.discount = r2(last.discount + v); last.total = r2(last.total - v); }
      pending = null; discNext = false; afterDisc = true; continue;
    }
    // sam napis rabatu, kwota w następnej linii (kolumny rozdzielone przy odczycie)
    if (!am && !q && DISCOUNT.test(t) && items.length && letters.length <= 4) { discNext = true; afterDisc = true; pending = null; continue; }
    // sama kwota bez nazwy: ujemna albo po napisie rabatu = rabat ostatniej pozycji; dodatnia = cena po rabacie (pomijamy)
    if (am && !q && !letters.length && items.length) {
      const v = num(am[1]), last = items[items.length - 1];
      // po napisie „Opust” dodatnia kwota bez minusa to rabat tylko wtedy, gdy pod nią jest jeszcze cena po rabacie
      const isDisc = v < 0 || /^-\s*\d/.test(line) || (discNext && amountOnly(lines[li + 1]));
      if (isDisc && Math.abs(v) > 0 && Math.abs(v) < last.total + 0.001) { last.discount = r2(last.discount + Math.abs(v)); last.total = r2(last.total - Math.abs(v)); afterDisc = true; }
      // cena po rabacie (linia pod opustem) jest najpewniejsza: poprawia rabat, którego nie udało się odczytać
      else if (v > 0 && afterDisc && v < last.total + last.discount + 0.001 && Math.abs(v - last.total) > 0.004) { last.discount = r2(last.total + last.discount - v); last.total = r2(v); afterDisc = false; }
      else afterDisc = false;
      discNext = false; continue;
    }
    discNext = false; afterDisc = false;
    if (JUNK.test(t) && !q) { pending = null; continue; }
    // sama ilość i cena (nazwa była wyżej)
    if (q && !letters.length) {
      const qty = num(q[1]), unit = num(q[3]), total = am && am.index > q.index ? num(am[1]) : r2(qty * unit);
      if (pending) { items.push(mk(pending, qty, unit, total, q[2])); pending = null; started = true; }
      else if (items.length && !items[items.length - 1].qtyKnown) Object.assign(items[items.length - 1], fix(items[items.length - 1], qty, unit, q[2]));
      continue;
    }
    // nazwa + ilość × cena, ale kwota końcowa nieczytelna (OCR) → liczymy ją sami
    if (q && letters.length && (!am || am.index < q.index + q[0].length - 1)) {
      const name = line.slice(0, q.index).trim() || pending || line;
      items.push(mk(name, num(q[1]), num(q[3]), r2(num(q[1]) * num(q[3])), q[2])); pending = null; started = true; continue;
    }
    if (am && letters.length) {
      const value = num(am[1]); if (value <= 0) { pending = null; continue; }
      let name = line.slice(0, q ? q.index : am.index).replace(/\s+[A-G]\s*$/, '').trim() || pending || line;
      if (pending && name.length < 3) name = pending;
      const it = q ? mk(name, num(q[1]), num(q[3]), value, q[2]) : mk(name, 1, value, value, null, false);
      items.push(it); pending = null; started = true; continue;
    }
    if (letters.length && !am && !JUNK.test(t)) pending = line.replace(/\s+[A-G]\s*$/, '').trim();
  }
  // kontrola: ilość × cena musi dać wartość (przed rabatem); źle odczytaną ilość („500” zamiast 2,500) liczymy z wartości
  for (const i of items) {
    const gross = r2(i.total + i.discount); if (!i.qtyKnown || !(i.unit_price > 0) || !(gross > 0)) continue;
    if (Math.abs(i.qty * i.unit_price - gross) <= Math.max(0.05, gross * 0.02)) continue;
    const q2 = gross / i.unit_price; if (!(q2 > 0 && q2 < 50)) continue;
    i.name = i.name.replace(/\s+[A-G]\s+\d{1,2}$/i, ''); // „Woda A 2” – resztka rozbitej ilości
    if (Math.abs(q2 - Math.round(q2)) < 0.01) { i.qty = Math.round(q2); i.weighed = false; } else { i.qty = Math.round(q2 * 1000) / 1000; i.weighed = true; }
  }
  return items.map(({ qtyKnown, ...i }) => i);
}
// usuwa z końca nazwy literę stawki PTU (A–G, „brak”) i śmieci po OCR („Cc”, „€”, „|”)
const cleanName = n => n.replace(/\s{2,}/g, ' ').replace(/(\s*(\([a-z©®]?\)?|[©®]))+\s*$/i, '').replace(/(\s+([a-g]{1,2}|brak|[€¢|*#_=~:;,.\-]))+\s*$/i, '').replace(/[\s|*#_=~:;,.\-]+$/, '').trim();
function mk(name, qty, unit, total, unitWord, qtyKnown = true) {
  const weighed = /kg/.test(unitWord || '') || (qty % 1 !== 0 && qty < 30);
  return { name: cleanName(name), qty, weighed, unit_price: unit, total: r2(total), discount: 0, qtyKnown };
}
function fix(it, qty, unit, unitWord) {
  const weighed = /kg/.test(unitWord || '') || (qty % 1 !== 0 && qty < 30);
  return { qty, unit_price: unit, weighed, qtyKnown: true };
}

export function parseReceipt(text, todayIso) {
  const lines = text.split(/\r?\n/);
  const store = detectStore(text);
  const items = parseItems(lines);
  const sum = r2(items.reduce((s, i) => s + i.total, 0));
  return { store, store_name: STORE_NAMES[store], bought_on: findDate(text, todayIso) || todayIso, total: findTotal(lines) ?? sum, items, sum };
}

// Usuwa powtórzone linie na styku kolejnych zrzutów ekranu (gdy się nakładają).
export function joinShots(texts) {
  let out = [];
  for (const t of texts) {
    const ls = t.split(/\r?\n/).filter(l => l.trim());
    let k = Math.min(out.length, ls.length, 12);
    for (; k > 0; k--) if (out.slice(-k).join('\n') === ls.slice(0, k).join('\n')) break;
    out = out.concat(ls.slice(k));
  }
  return out.join('\n');
}

/* ---------- dopasowanie do katalogu i kategorie ---------- */
const CAT_OF_PRODUCT = { 'mięso': 'Mięso i ryby', 'wędliny': 'Mięso i ryby', 'ryby': 'Mięso i ryby', 'mrożonki': 'Mrożonki', 'przyprawy': 'Spiżarnia', 'higiena': 'Chemia i higiena', 'dziecko': 'Dziecko i zwierzęta', 'zwierzęta': 'Dziecko i zwierzęta', 'dom': 'Dom', 'alkohol': 'Alkohol', 'nabiał': 'Nabiał', 'warzywa': 'Warzywa i owoce', 'owoce': 'Warzywa i owoce', 'pieczywo': 'Pieczywo', 'napoje': 'Napoje', 'słodycze': 'Słodycze i przekąski', 'chemia': 'Chemia i higiena', 'puszki i sosy': 'Spiżarnia', 'suche': 'Spiżarnia', 'spiżarnia': 'Spiżarnia' };
const CATS = [
  ['Alkohol', /\bpiwo|\bwino\b|wodka|whisk|cydr|likier|\bgin\b|\brum\b|prosecco/],
  ['Inne', /kaucj/],
  ['Dziecko i zwierzęta', /pieluch|kaszka|\bkarma\b|zwirek|bebilon|bebiko|sloiczek|gerber|bobovita/],
  ['Mrożonki', /mrozon|frytki|\blody\b|pierogi|nuggets/],
  ['Dom', /bateri|zarowk|folia (alu|spoz)|papier do piecz|papier prezent|woreczki|swieczk|zapalk|serwetk|tasma klej/],
  ['Chemia i higiena', /papier|recznik pap|plyn do|proszek do pra|kapsulk|szampon|mydl|pasta do zeb|zel pod|dezodor|worki|gabk|chusteczk|pieluch|odswiez|domestos|tabletki do zmyw|patycz|woda micelar|plyn micelar|szczoteczk|podpask|tampon|wkladki|krem do|balsam|odzywka do|pianka do gol|maszynk|plastry opatr|nic dent|zel do (prania|wc)|kostka do wc|ludwik|persil|vanish|cillit/],
  ['Pieczywo', /c[hn]leb|\bbul\b|bulk|bagiet|rogal|tortill|pieczyw|kajzer|grahamk/],
  ['Mięso i ryby', /gulasz|konserwa mies|szynka konserw|kurcz|sushi|krewet|makrel|sledz|szprot|sardyn|mintaj|morszczuk|pstrag|paprykarz|kabanos|kaszank|mortadel|salceson|filet|schab|karkow|wolow|wieprz|mielon|kielbas|szynk|boczek|parow|indyk|losos|dorsz|tunczyk|\bryba|pasztet|salami|polendwic|udko|podudz|skrzyd|watrob|zeberk|lopatk/],
  ['Nabiał', /\bjog\b|milch|\bmle\b(?! ?bak)|mleko|\bser\b|sery|jogurt|kefir|masl|smietan|twarog|\bjaja|jajka|serek|mozzarel|mascarpone|maslank|skyr|feta|gouda/],
  ['Warzywa i owoce', /pomidor|ogor|ziemniak|cebul|marchew|papryk|jabl|banan|cytryn|pomarancz|salat|kapust|brokul|pieczark|winogr|gruszk|mandaryn|awokado|czosnek|warzyw|owoc|cukini|dyni|szpinak|koperek|pietruszk|seler|\bpor\b|kalafior|buraki|kiwi|truskaw|borowk|malin/],
  ['Napoje', /\bwoda\b|\bsok\b|\bsoki\b|soczek|napoj|cola|\bkawa\b|herbat|nektar|lemoniad|energy|izoton|kompot|syrop|yerba|kubus|tymbark|hortex/],
  ['Słodycze i przekąski', /\bbat\b|rurki|karmel|pierniki?\b|popcorn|sernik|babka|drozdzowk|paczek|paczki|wafle ryz|c[lhi1]?[a-z]?astk|ciastk|ptas? ?mle|ptasie|czekol|baton|ciast|chips|cukierk|\blody\b|wafel|herbatnik|zelki|chrupk|orzeszk|paluszk|draze|krakers|praliny|delicje|bake rolls/],
  ['Spiżarnia', /kopytk|gnocchi|\bgno\b|makaron|\bryz\b|kasza|\bmaka\b|cukier|\bolej\b|oliwa|przypraw|\bsos\b|ketchup|majonez|musztard|koncentrat|passata|pulpa|\bdanie\b|ramen|przecier|fasol|ciecierzyc|platki|dzem|\bmiod|soczewic|groch|groszek|mieszanka|kukurydz|bulion|puszk|sloik|\bzupa|zupka|knorr|winiary|oliwki|kapary|konserwow|pesto|ocet|bakalie|rodzynk|suszon|orzech|migdal|ziarn|siemie|kakao|budyn|kisiel|galaretk|drozdze|ketchup|chrzan|smalec/],
];
// skróty z paragonów („JogRyżBelrPistac200g”) rozdzielamy na słowa
const catText = name => norm(String(name || '').replace(/([a-ząćęłńóśźż])([A-ZĄĆĘŁŃÓŚŹŻ])/g, '$1 $2').replace(/([^\d\s])(\d)/g, '$1 $2'));
// Kategoria z samej nazwy: wygrywa słowo najbliżej początku (w nazwach produktów rzeczownik stoi pierwszy:
// „Sok jabłko-mango” to napój, „Chipsy paprykowe” to przekąska), przy remisie dłuższe dopasowanie
// („herbatniki” to nie „herbata”), a dopiero potem kolejność listy.
function textCategory(name) {
  const t = catText(name); let best = null;
  for (const [c, re] of CATS) {
    const m = t.match(re); if (!m) continue;
    if (!best || m.index < best.at || (m.index === best.at && m[0].length > best.len)) best = { c, at: m.index, len: m[0].length };
  }
  return best;
}
// kategoria wynikająca z pierwszego słowa nazwy (tylko gdy jest jednoznaczna)
function headCategory(name) {
  const t = catText(name), b = textCategory(name); if (!b || b.c === 'Inne') return null;
  // „mrożony” przesądza o dziale (groszek mrożony, pizza mrożona) – poza napojami (herbata mrożona)
  if (/mrozon/.test(t) && b.c !== 'Napoje' && b.c !== 'Alkohol') return 'Mrożonki';
  return b.at === 0 ? b.c : null;
}
const kwText = name => ' ' + norm(name).replace(/[^a-z0-9%,. ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
// słowo kluczowe produktu stoi na samym początku nazwy („Ogórki konserwowe …” → produkt „Ogórki konserwowe”)
const kwAtStart = (name, p) => { const t = kwText(name); return (p?.kw || []).some(k => k.trim().length >= 3 && t.startsWith(' ' + k.trim() + ' ')); };
export function categoryOf(name, product) {
  const head = headCategory(name), pc = product?.cat && CAT_OF_PRODUCT[product.cat];
  // produkt z katalogu wie lepiej – chyba że nazwa wprost zaczyna się od czegoś innego
  if (pc && (!head || head === pc || kwAtStart(name, product))) return pc;
  return head || textCategory(name)?.c || pc || 'Inne';
}

export function matchProduct(name, products) {
  const t = kwText(name), head = headCategory(name);
  let best = null, bestAt = Infinity, bestLen = 0;
  for (const p of products) {
    // „Sok … jabłka” to nie jabłka, „Pulpa pomidorowa” to nie świeże pomidory – chyba że słowo kluczowe zaczyna nazwę
    const clash = head && p.cat && CAT_OF_PRODUCT[p.cat] && CAT_OF_PRODUCT[p.cat] !== head;
    for (const kw of p.kw || []) {
      const k = kw.trim(); if (k.length < 3) continue;
      const i = t.indexOf(' ' + k + ' '); // całe słowa: „ryz” nie pasuje do „jogurt ryzowy”
      if (clash && i !== 0) continue;
      // bliżej początku nazwy wygrywa (tam stoi, czym produkt jest), przy remisie dłuższe słowo kluczowe
      if (i >= 0 && (i < bestAt || (i === bestAt && k.length > bestLen))) { best = p; bestAt = i; bestLen = k.length; }
    }
  }
  return best || fuzzyProduct(name, products, head);
}

// Skróty z paragonów: „Filet pi kurczak” → „filet z piersi kurczaka”, „Podudzie ku” → „podudzia z kurczaka”.
// Każde słowo kluczowe musi się znaleźć w nazwie, w tej samej kolejności: całe, z inną końcówką albo jako skrót
// (początek słowa; pierwsze słowo co najmniej 3 litery, kolejne co najmniej 2). Słowa „z”, „w”, „do”… pomijamy.
const KW_STOP = new Set(['z', 'ze', 'w', 'we', 'i', 'do', 'na', 'bez', 'o', 'dla', 'od', 'po']);
const tokMatch = (r, k, first) => {
  if (r === k) return true;
  if (k.startsWith(r) && r.length >= (first ? 3 : 2) && /^[a-z]/.test(r)) return true;
  let c = 0; while (c < r.length && c < k.length && r[c] === k[c]) c++;
  return r.length >= 5 && c >= Math.max(5, Math.min(r.length, k.length) - 2); // odmiana: „kurczak”/„kurczaka”, „podudzie”/„podudzia” (nie „jabłka”/„jabłkowy”)
};
function fuzzyProduct(name, products, head) {
  const R = kwText(name).trim().split(' ').filter(Boolean);
  if (R.length < 2) return null;
  let best = null, bestScore = 0, bestAt = Infinity;
  for (const p of products) {
    const clash = head && p.cat && CAT_OF_PRODUCT[p.cat] && CAT_OF_PRODUCT[p.cat] !== head;
    for (const kw of p.kw || []) {
      const K = kw.trim().split(/\s+/).filter(w => !KW_STOP.has(w));
      if (!K.length) continue;
      if (K.length === 1) { // jedno słowo: pierwsze słowo nazwy z inną końcówką („Mandarynka 1kg” → „mandarynki”), reszta to tylko waga, „luz” itp.
        const r = R[0], k = K[0]; let c = 0; while (c < r.length && c < k.length && r[c] === k[c]) c++;
        if (R.slice(1).every(w => /\d/.test(w) || w.length <= 3)
          && r.length >= 5 && k.length >= 5 && r !== k && c >= Math.max(r.length, k.length) - 2 && !clash && k.length > bestScore) { best = p; bestScore = k.length; bestAt = 0; }
        continue;
      }
      let at = -1, first = -1, score = 0;
      for (let j = 0; j < K.length; j++) {
        let f = -1; for (let i = at + 1; i < R.length; i++) if (tokMatch(R[i], K[j], j === 0)) { f = i; break; }
        if (f < 0) { score = 0; break; }
        if (j === 0) first = f; at = f; score += K[j].length;
      }
      if (!score || (clash && first !== 0) || first > 1) continue; // nazwa produktu stoi na początku pozycji
      if (score > bestScore || (score === bestScore && first < bestAt)) { best = p; bestScore = score; bestAt = first; }
    }
  }
  return best;
}

// Cena za opakowanie z katalogu (jak w tabeli cen) z pozycji paragonu; null, gdy nie da się wiarygodnie policzyć.
export function packPrice(item, p, ref) {
  if (!p || !(item.unit_price > 0)) return null;
  const unit = item.discount > 0 && item.qty > 0 ? item.total / item.qty : item.unit_price;
  const m = norm(item.name).match(/(\d+(?:[,.]\d+)?)\s?(kg|g|ml|l)\b/);
  let size = null;
  if (m) { const n = num(m[1]); size = m[2] === 'g' || m[2] === 'ml' ? n / 1000 : n; }
  let v;
  if (p.unit === 'szt' || p.unit === 'pęczek') v = unit;
  else if (p.loose) v = item.weighed ? unit : size ? unit / size : null;
  else v = size ? unit * (p.pack || 1) / size : unit;
  if (v == null || !isFinite(v)) return null;
  v = r2(v);
  if (ref && (v < ref * 0.3 || v > ref * 2.5)) return null;
  return v;
}

/* ---------- odczyt plików (w przeglądarce) ---------- */
// pdf.js i tesseract.js leżą w vendor/ (wersje i sumy SHA-256: vendor/WERSJE.json), razem z danymi języka polskiego.
const VENDOR = new URL('./vendor/', import.meta.url).href;
const loaded = {};
function script(src) { return loaded[src] ??= new Promise((ok, err) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => { delete loaded[src]; err(new Error('Nie udało się wczytać ' + src)); }; document.head.append(s); }); }
let pdfjs = null;
async function pdfLib() {
  if (!pdfjs) { pdfjs = await import(VENDOR + 'pdfjs/pdf.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = VENDOR + 'pdfjs/pdf.worker.mjs'; }
  return pdfjs;
}

export async function pdfText(file, onProgress) {
  const lib = await pdfLib();
  // skrypty z PDF są wyłączone (domyślnie w pdf.js); dekodery obrazów (wasm) z vendor/
  const task = lib.getDocument({ data: await file.arrayBuffer(), wasmUrl: VENDOR + 'pdfjs/wasm/' });
  try { return await readPdf(await task.promise, onProgress); } finally { task.destroy(); } // zwalnia workera pdf.js
}
async function readPdf(doc, onProgress) {
  const out = [];
  for (let n = 1; n <= Math.min(doc.numPages, 10); n++) {
    const page = await doc.getPage(n), tc = await page.getTextContent();
    const rows = new Map();
    for (const it of tc.items) { if (!it.str.trim()) continue; const y = Math.round(it.transform[5] / 3); (rows.get(y) ?? rows.set(y, []).get(y)).push({ x: it.transform[4], s: it.str, w: it.width }); }
    for (const y of [...rows.keys()].sort((a, b) => b - a)) {
      const cells = rows.get(y).sort((a, b) => a.x - b.x); let line = '', end = null;
      for (const c of cells) { line += end != null && c.x - end > 4 ? '  ' + c.s : (line && end != null && c.x - end > 0.5 ? ' ' : '') + c.s; end = c.x + c.w; }
      out.push(line);
    }
  }
  const text = out.join('\n');
  if ((text.match(/[a-ząćęłńóśźż]/gi) || []).length > 40) return text;
  // PDF z samymi obrazkami (np. e-paragon z Biedronki): renderujemy strony i rozpoznajemy tekst
  const texts = [];
  for (let n = 1; n <= Math.min(doc.numPages, 10); n++) {
    const page = await doc.getPage(n), base = page.getViewport({ scale: 1 });
    // wąskie e-paragony (np. 220 pt szerokości) renderujemy szerzej – drobne przecinki w kwotach znikały przy OCR
    const scale = Math.min(Math.max(2.2, 1000 / base.width), Math.sqrt(12e6 / (base.width * base.height))), vp = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
    texts.push(await ocrBlob(blob, p => onProgress?.((n - 1 + p) / doc.numPages)));
  }
  return texts.join('\n');
}

let worker = null;
// iOS potrafi uśpić albo zamknąć workera OCR, gdy aplikacja jest w tle (np. w trakcie wysyłania skrótem):
// wtedy tworzymy go od nowa i próbujemy jeszcze raz; zawieszony odczyt kończymy po czasie
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, err) => setTimeout(() => err(new Error(what + ': przekroczony czas')), ms))]);
async function ocrBlob(blob, onProgress) {
  try { return await withTimeout(ocrOnce(blob, onProgress), 120000, 'OCR'); }
  catch (e) {
    console.warn('OCR – ponawiam z nowym workerem', e);
    const w = worker; worker = null; w?.terminate?.().catch?.(() => { });
    return withTimeout(ocrOnce(blob, onProgress), 120000, 'OCR');
  }
}
async function ocrOnce(blob, onProgress) {
  await script(VENDOR + 'tesseract/tesseract.min.js');
  if (!worker) {
    worker = await window.Tesseract.createWorker('pol', 1, {
      workerPath: VENDOR + 'tesseract/worker.min.js', workerBlobURL: false, // worker z tej samej strony (CSP: worker-src 'self')
      corePath: VENDOR + 'tesseract/core/', langPath: VENDOR + 'tesseract/lang',
      logger: m => m.status === 'recognizing text' && worker?._onProgress?.(m.progress),
    });
    await worker.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '6' });
  }
  worker._onProgress = onProgress;
  const { data } = await worker.recognize(blob);
  return data.text;
}
export async function imageText(file, onProgress) {
  return ocrBlob(await upscale(file), onProgress);
}
// Zrzuty ekranu z telefonu są ostre, ale drobne: powiększamy i zamieniamy na szarość, co poprawia OCR.
async function upscale(file) {
  const img = await createImageBitmap(file);
  const scale = img.width < 1400 ? 2 : 1, c = document.createElement('canvas');
  c.width = img.width * scale; c.height = img.height * scale;
  const g = c.getContext('2d'); g.filter = 'grayscale(1) contrast(1.4)'; g.drawImage(img, 0, 0, c.width, c.height);
  return new Promise(ok => c.toBlob(ok, 'image/png'));
}

/* ---------- rozwijanie skrótów z paragonów („JogRyżBelrPistac200g” → „Jogurt ryżowy Belr pistacjowy 200 g”) ---------- */
// Słowa, do których dopasowujemy początki skrótów (pierwsze pasujące, więc częstsze i krótsze wyżej).
const WORDS = (`jogurt jogurtowy mleko mleczny mleczna ser serek sery twaróg twarogowy masło śmietana śmietanka kefir maślanka skyr jaja jajka
chleb bułka bułki bagietka rogal rogalik kajzerka grahamka tortilla pieczywo tostowy
szynka kiełbasa kabanosy parówki boczek salami polędwica pasztet kurczak filet pierś udko udka podudzie skrzydełka schab karkówka łopatka
mielone mięso wołowina wołowe wieprzowina wieprzowe indyk łosoś dorsz tuńczyk makrela śledź ryba paluszki
pomidory pomidorki ogórki ogórek ziemniaki cebula czosnek marchew papryka sałata kapusta brokuł kalafior pieczarki cukinia dynia szpinak
koperek pietruszka seler por rzodkiewka buraki banany jabłka gruszki cytryny pomarańcze mandarynki winogrona truskawki borówki maliny awokado kiwi ananas
makaron spaghetti penne ryż kasza mąka cukier olej oliwa sól pieprz przyprawa ketchup majonez musztarda koncentrat passata
fasola groszek kukurydza ciecierzyca soczewica płatki owsiane kukurydziane musli dżem miód krem
czekolada czekoladowy baton batonik ciastka ciasto chipsy żelki wafle wafelki herbatniki lody cukierki orzeszki paluszki krakersy
woda gazowana niegazowana mineralna sok napój nektar lemoniada kawa mielona ziarnista rozpuszczalna herbata piwo wino
papier toaletowy ręcznik ręczniki płyn naczyń proszek kapsułki tabletki zmywarki mydło szampon żel pasta zębów worki śmieci gąbki chusteczki pieluchy
pistacjowy truskawkowy waniliowy malinowy owocowy brzoskwiniowy wiśniowy jagodowy bananowy kakaowy karmelowy kokosowy migdałowy orzechowy
naturalny grecki pitny ryżowy sojowy owsiany light laktozy wędzony wędzona gotowany pieczony plastry krojony tarty mrożony mrożone świeży świeże
pszenny pszenna żytni żytnie razowy pełnoziarnisty kanapkowy wiejski zielony zielone czerwony czerwona żółty biały białe czarny słodki ostry pikantny
polędwicowy mięsisty malinowe kakao rurki wafle tradycyjny domowy polski polskie śląska krakowska podwawelska włoski mozzarella gouda edamski feta parmezan mascarpone ricotta camembert tofu hummus pesto sos zupa pierogi pizza
frytki nuggetsy kotlety gulasz karma kota psa koktajlowe opakowanie duży mały mini maxi`).split(/\s+/).filter(Boolean);
const WORD_KEYS = WORDS.map(w => [norm(w), w]);
// Skróty, których nie da się zgadnąć z samego początku słowa.
const ABBR = { mle: 'mleko', ml: 'mleko', jog: 'jogurt', jogu: 'jogurt', tw: 'twaróg', twar: 'twaróg', sm: 'śmietana', smiet: 'śmietana', mas: 'masło',
  chl: 'chleb', bul: 'bułka', szyn: 'szynka', kielb: 'kiełbasa', kurcz: 'kurczak', pom: 'pomidory', ogor: 'ogórki', ziem: 'ziemniaki', ceb: 'cebula',
  czos: 'czosnek', march: 'marchew', ban: 'banany', jabl: 'jabłka', mak: 'makaron', cuk: 'cukier', czek: 'czekolada', nap: 'napój', wod: 'woda',
  ngaz: 'niegazowana', niegaz: 'niegazowana', gaz: 'gazowana', nat: 'naturalny', natur: 'naturalny', trusk: 'truskawkowy', wan: 'waniliowy',
  pszen: 'pszenny', zyt: 'żytni', wedz: 'wędzony', plast: 'plastry', plastr: 'plastry', mroz: 'mrożony', pap: 'papier', toal: 'toaletowy',
  rec: 'ręcznik', recz: 'ręcznik', pl: 'płyn', plyn: 'płyn', nacz: 'naczyń', kaps: 'kapsułki', tabl: 'tabletki', zmyw: 'zmywarki', pist: 'pistacjowy', pistac: 'pistacjowy',
  miesz: 'mieszanka', marz: 'marchewka', marchw: 'marchewka', patycz: 'patyczki', pulp: 'pulpa', dan: 'danie' };
const KEEP = /^(uht|xxl|xl|bio|eko|extra|mini|maxi|duo|light|zero|k-classic|vege)$/i;

// Zwraca czytelną nazwę albo nazwę bez zmian, gdy wygląda na zwykły tekst.
export function expandName(raw) {
  const s = String(raw || '').trim(); if (!s) return s;
  const words = s.split(/\s+/);
  const looksAbbrev = /[a-ząćęłńóśźż][A-ZĄĆĘŁŃÓŚŹŻ]/.test(s) || /[A-Za-ząćęłńóśźż]{2}\.\S/.test(s) || words.some(w => /^[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]{2,5}\.?$/.test(w) && !WORD_KEYS.some(([k]) => k === norm(w))) || s === s.toUpperCase();
  if (!looksAbbrev) return s;
  const tokens = s.replace(/([a-ząćęłńóśźż])([A-ZĄĆĘŁŃÓŚŹŻ])/g, '$1 $2').replace(/([A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])(\d)/g, '$1 $2').replace(/(?<!\d)\.|\.(?!\d)|[/_]+/g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i], k = norm(t);
    const qty = (t + (tokens[i + 1] || '')).match(/^(\d+(?:[.,]\d+)?)(g|kg|ml|l|szt)$/i) || t.match(/^(\d+(?:[.,]\d+)?)(g|kg|ml|l|szt)$/i);
    if (qty) { out.push(`${qty[1]} ${qty[2].toLowerCase()}`); if (!/^\d+(?:[.,]\d+)?(g|kg|ml|l|szt)$/i.test(t)) i++; continue; }
    if (/\d/.test(t) || KEEP.test(t)) { out.push(t.length > 3 && t === t.toUpperCase() && !KEEP.test(t) ? t : t); continue; }
    if (ABBR[k]) { out.push(ABBR[k]); continue; }
    // po pierwszym słowie wolimy przymiotnik („Jog Ryż” → „jogurt ryżowy”, nie „jogurt ryż”)
    const cands = k.length >= 3 ? WORD_KEYS.filter(([w]) => w.startsWith(k)) : [];
    const hit = (out.length && cands.find(([w]) => /(owy|owa|owe|ny|na|ne|ni|te|ty)$/.test(w) && w !== k)) || cands[0];
    if (hit) { out.push(hit[1]); continue; }
    out.push(t === t.toUpperCase() && t.length > 3 ? t[0] + t.slice(1).toLowerCase() : t); // marka albo nieznane słowo: zostaje
  }
  const r = out.join(' ').replace(/\s+/g, ' ').trim().replace(/\b(płyn) (naczyń)/i, '$1 do $2').replace(/\b(tabletki|kapsułki) (zmywarki)/i, '$1 do $2').replace(/\b(pasta) (zębów)/i, '$1 do $2').replace(/\b(worki) (śmieci)/i, '$1 na $2');
  return r ? r[0].toUpperCase() + r.slice(1) : s;
}
// Klucz skrótu do zapamiętanych nazw domu (bez wielkości liter, polskich znaków i interpunkcji).
export const aliasKey = s => norm(s).replace(/[^a-z0-9%]+/g, ' ').trim().slice(0, 120);
