// Gazetki z warstwą tekstu (PDF) i oferty sklepów online – bez przeglądarki i bez OCR.
// Lidl i Kaufland: PDF z serwisu gazetek grupy Schwarz; Intermarché: PDF z własnej strony; Rossmann: dane ofert ze strony promocji.
// Najpewniejszy sygnał ceny to cena jednostkowa z gazetki („(=100 g 1,54)”, „1 L = 4,99”, „17,50 zł / 1 kg”) razem z gramaturą:
// z nich wynika cena opakowania niezależnie od tego, jak PDF rozbił duże cyfry ceny głównej.
// Czyste funkcje (parsePages, matchPdf, rossmannItems) są testowane w scripts/test.mjs.
import { norm, aggNameFits } from './extract.mjs';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 Domownik/1.0 (+https://github.com/SirMaasdamer/obiady-na-zapas)';
const num = s => +String(s).replace(',', '.');
const isoD = (d, m, y) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export async function getText(url, { tries = 2 } = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'pl' }, redirect: 'follow', signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return await r.text();
    } catch (e) {
      if (e.cause?.code === 'UND_ERR_HEADERS_OVERFLOW') e.message = `zbyt długie nagłówki odpowiedzi (uruchom z NODE_OPTIONS=--max-http-header-size=131072): ${url}`;
      if (i + 1 >= tries) throw e; await new Promise(r => setTimeout(r, 2000)); }
  }
}
export async function getBuffer(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
}

// ---------- listy gazetek ----------
/** Lidl: gazetki ze strony „Nasze gazetki” → API serwisu gazetek (PDF i daty obowiązywania ofert). */
export async function lidlLeaflets() {
  const html = await getText('https://www.lidl.pl/c/nasze-gazetki/s10008614');
  const slugs = [...new Set([...html.matchAll(/\/l\/pl\/gazetki\/([a-z0-9-]+)\/ar\/0/g)].map(m => m[1]))];
  const out = [];
  for (const slug of slugs.slice(0, 12)) {
    try {
      const j = JSON.parse(await getText(`https://endpoints.leaflets.schwarz/v4/flyer?flyer_identifier=${slug}&region_id=0`)).flyer;
      if (!j?.pdfUrl) continue;
      out.push({ store: 'l', id: j.id, name: `${j.name} ${j.title}`.trim(), pdf: j.pdfUrl, url: j.flyerUrlAbsolute || `https://www.lidl.pl/l/pl/gazetki/${slug}/ar/0`,
        from: j.offerStartDate || j.startDate, to: j.offerEndDate || j.endDate, food: !/katalog|zabawek|ogród|ogrod|moda|dom/i.test(`${j.name} ${j.category} ${slug}`) || /gazetka|tanio|cenow|codzienn/i.test(j.name) });
    } catch { /* jedna gazetka niedostępna – reszta dalej */ }
  }
  return out;
}
/** Biedronka: gazetki są obrazami (API gazetek Biedronki) → OCR stron. Daty: nagłówek strony („20.12-23.12”) albo tytuł („od 20.12”). */
export async function biedronkaLeaflets() {
  const html = await getText('https://www.biedronka.pl/pl/gazetki');
  const paths = [...new Set([...html.matchAll(/\/pl\/press,id,[a-z0-9]+,title,[a-z0-9-]+/g)].map(m => m[0]))];
  const out = [];
  for (const path of paths.slice(0, 12)) {
    const slug = path.split(',title,')[1], od = slug.match(/od-(\d{1,2})-(\d{1,2})/);
    if (!od || /home|zabawek|good-to-go|ubran|moda/.test(slug)) continue;
    try {
      const id = (await getText('https://www.biedronka.pl' + path)).match(/galleryLeaflet\.init\("([0-9a-f-]{36})"\)/)?.[1]; if (!id) continue;
      const j = JSON.parse(await getText(`https://leaflet-api.prod.biedronka.cloud/api/leaflets/${id}?ctx=web`));
      const images = (j.images_desktop || []).map(p => (p.images || []).filter(Boolean).pop()).filter(Boolean);
      const from = dmIso(+od[1], +od[2]);
      if (images.length && from) out.push({ store: 'b', id, name: slug.replace(/-/g, ' '), images, url: 'https://www.biedronka.pl' + path, from, to: isoPlus(from, 6), food: true, ocr: true });
    } catch { /* jedna gazetka niedostępna – reszta dalej */ }
  }
  return out;
}
const isoPlus = (iso, n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
/** Dzień i miesiąc → data ISO w najbliższym sensownym roku (grudzień → styczeń przechodzi na kolejny rok). */
export function dmIso(d, m, now = new Date()) {
  if (!(d >= 1 && d <= 31 && m >= 1 && m <= 12)) return null;
  let y = now.getFullYear(); const cm = now.getMonth() + 1;
  if (m - cm > 6) y--; else if (cm - m > 6) y++;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
/** Zakres dat z nagłówka strony gazetki („20.12-23.12”, „20.12 – 23.12”). */
export function pageDates(text, now = new Date()) {
  for (const m of text.matchAll(/(\d{1,2})[.,](\d{2})\s*[-–]\s*(\d{1,2})[.,](\d{2})/g)) {
    const from = dmIso(+m[1], +m[2], now), to = dmIso(+m[3], +m[4], now);
    if (from && to && to >= from && Date.parse(to) - Date.parse(from) <= 21 * 864e5) return { from, to };
  }
  return null;
}
/** OCR stron gazetki (obrazy) – po dwie naraz; zwraca [{ page, text, dates }]. */
export async function ocrImages(urls, run, { lang = 'pol' } = {}) {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'ocr-')), out = [];
  try {
    const one = async (u, i) => {
      try {
        const f = join(dir, `p${i}.png`); await writeFile(f, await getBuffer(u));
        const { stdout } = await run('tesseract', [f, 'stdout', '-l', lang, '--psm', '11'], { maxBuffer: 20e6, timeout: 120000 });
        return { page: i + 1, text: stdout, dates: pageDates(stdout) };
      } catch { return null; }
    };
    for (let i = 0; i < urls.length; i += 2) out.push(...(await Promise.all(urls.slice(i, i + 2).map((u, k) => one(u, i + k)))).filter(Boolean));
  } finally { await rm(dir, { recursive: true, force: true }); }
  return out;
}
/** Kaufland: linki do PDF na stronie gazet (data w nazwie pliku: Nazwa-DD-MM-RRRR-DD-MM-RRRR-00.pdf). */
export async function kauflandLeaflets() {
  const html = await getText('https://sklep.kaufland.pl/gazeta-reklamowa.html');
  const urls = [...new Set(html.match(/https:\/\/assets\.leaflets\.schwarz\/leaflets\/pdfs\/[0-9a-f-]+\/[^"'\s<>]+?\.pdf/g) || [])];
  return urls.map(pdf => {
    const m = pdf.match(/\/([0-9a-f-]{20,})\/(.+?)-(\d{2})-(\d{2})-(\d{4})-(\d{2})-(\d{2})-(\d{4})-\d+\.pdf$/);
    if (!m) return null;
    return { store: 'k', id: m[1], name: m[2].replace(/-/g, ' '), pdf, url: 'https://sklep.kaufland.pl/gazeta-reklamowa.html', from: isoD(m[3], m[4], m[5]), to: isoD(m[6], m[7], m[8]), food: !/barek|non.?food|przemys/i.test(m[2]) };
  }).filter(Boolean);
}
/** Intermarché: strony gazetek → pdfUrl i tytuł z datami („Gazetka Intermarché 17.12-23.12.2026”). */
export async function intermarcheLeaflets() {
  const html = await getText('https://www.intermarche.pl/gazetka');
  const ids = [...new Set([...html.matchAll(/href="\/gazetka\/([0-9a-f]{24})"/g)].map(m => m[1]))];
  const out = [];
  for (const id of ids.slice(0, 8)) {
    try {
      const page = await getText(`https://www.intermarche.pl/gazetka/${id}`);
      const pdf = page.match(/https:\/\/mobile\.intermarche\.pl\/files\/[0-9a-f]+\.pdf/)?.[0]; if (!pdf) continue;
      const title = (page.match(/\\?"title\\?":\\?"(Gazetka[^"\\]*)/) || [])[1] || 'Gazetka';
      const d = title.match(/(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?\s*[-–]\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/);
      out.push({ store: 'i', id, name: title, pdf, url: `https://www.intermarche.pl/gazetka/${id}`,
        from: d ? isoD(d[1], d[2], d[3] || d[6]) : null, to: d ? isoD(d[4], d[5], d[6]) : null, food: !/przemys|non.?food|ogród/i.test(title) });
    } catch { }
  }
  return out;
}

// ---------- odczyt PDF ----------
/** Tekst stron PDF (pdftotext, strony rozdzielone znakiem \f). */
export async function pdfPagesText(buf, run) {
  const { mkdtemp, writeFile, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'gz-'));
  try {
    await writeFile(join(dir, 'g.pdf'), buf);
    await run('pdftotext', ['-enc', 'UTF-8', '-l', '160', join(dir, 'g.pdf'), join(dir, 'g.txt')], { maxBuffer: 64 * 1024 * 1024, timeout: 180000 });
    return (await readFile(join(dir, 'g.txt'), 'utf8')).split('\f').map((text, i) => ({ page: i + 1, text })).filter(p => p.text.trim());
  } finally { await rm(dir, { recursive: true, force: true }); }
}

// ---------- ceny z okna tekstu oferty ----------
const REG_BEFORE = /(poza promocj|przed obnizk|sprzed|bez karty|regularn|cena katalogow|najnizsza cena)[^\n]{0,40}$/;
const BASE = { g: ['kg', 0.001], kg: ['kg', 1], ml: ['l', 0.001], l: ['l', 1] };
/** Ceny jednostkowe w oknie (znormalizowany tekst): [{ per: 'kg'|'l', v: cena za 1 kg/l, reg: czy to cena regularna }] */
export function unitPrices(w) {
  const out = [];
  const add = (at, amount, unit, price) => {
    const b = BASE[unit]; if (!b) return; const qty = num(amount || 1) * b[1]; if (!(qty > 0)) return;
    out.push({ per: b[0], v: Math.round(num(price) / qty * 100) / 100, reg: REG_BEFORE.test(w.slice(Math.max(0, at - 60), at)), at });
  };
  for (const m of w.matchAll(/\(\s*=\s*(\d+(?:[,.]\d+)?)?\s*(kg|g|ml|l)\s+(\d{1,4}[,.]\d{2})/g)) add(m.index, m[1], m[2], m[3]);            // (=100 g 1,54)
  for (const m of w.matchAll(/(?<![\d,])(\d+(?:[,.]\d+)?)?\s*(kg|g|ml|l)\s*=\s*(\d{1,4}[,.]\d{2})/g)) add(m.index, m[1], m[2], m[3]);          // 1 L = 4,99 · 100 g = 29,95
  for (const m of w.matchAll(/(\d{1,4}[,.]\d{2})\s*zl\s*\/\s*(\d+(?:[,.]\d+)?)?\s*(kg|g|ml|l)\b/g)) add(m.index, m[2], m[3], m[1]);              // 17,50 zł / 1 kg
  return out;
}
/** Gramatura opakowania: { n w kg albo l, count } – „4 x 2 l”, „285/340 g”, „500 g”. */
export function packSize(w) {
  const m = w.match(/(?<!\/\s{0,2}|\d)(?:(\d{1,2})\s*x\s*)?(\d+(?:[,.]\d+)?)(?:\s*\/\s*\d+(?:[,.]\d+)?)?\s*(kg|g|ml|l)\b(?!\s*=)/);
  if (!m) return null;
  const b = BASE[m[3]]; return { n: num(m[2]) * b[1], unit: b[0], count: m[1] ? +m[1] : 1, text: m[0] };
}
/** Ceny „duże” z gazetki: „7,99” w osobnej linii, „6 49”, „4\n\n39”; gwiazdka = cena przed obniżką. */
export function bigPrices(w) {
  const out = [];
  for (const m of w.matchAll(/(?:^|\n)\s*(\d{1,3})[,.](\d{2})\s*(\*)?\s*(?=\n|$)/g)) out.push({ v: num(m[1] + '.' + m[2]), old: !!m[3] || REG_BEFORE.test(w.slice(Math.max(0, m.index - 60), m.index + 1)) });
  for (const m of w.matchAll(/(?:^|\n)\s*(\d{1,3})(?:\s|\n\s*\n?\s*)(\d{2})\s*(?=\n|$)/g)) out.push({ v: num(m[1] + '.' + m[2]), old: false, split: true });
  return out.filter(p => p.v >= 0.3 && p.v < 1000);
}
// mięso i ryby: „Indyk – filet z piersi” to nie filet z kurczaka
const ANIMALS = ['indyk', 'kurczak', 'kurczec', 'drob', 'wieprz', 'wolow', 'cielec', 'kacz', 'gesi', 'ges ', 'jagniec', 'krolik', 'losos', 'dorsz', 'karp', 'sled', 'tunczyk', 'mintaj', 'pstrag'];
export function animalClash(line, p) {
  const own = norm(`${p.name} ${(p.kw || []).join(' ')}`);
  const mine = ANIMALS.filter(a => own.includes(a)); if (!mine.length) return false;
  return ANIMALS.some(a => !own.includes(a) && line.includes(a)) && !mine.some(a => line.includes(a.slice(0, 5)));
}
const APP_RE = /lidl plus|aplikacj|z karta|karta moja|moja biedronka|kupon/;
const COND_RE = /(\d\s*\+\s*\d\s*(?:gratis|za grosz)?|drugi[^\n]{0,20}(?:taniej|tanszy|-?\d+%)|przy zakupie \d+[^\n]{0,20}|kup \d+[^\n]{0,12}|za grosz|\d+%\s*taniej\s*przy zakupie[^\n]{0,20})/;

/**
 * Oferty produktów z katalogu w tekście stron gazetki.
 * products: [{ id, name, unit, pack, loose, kw, ref }]; zwraca jedną ofertę na produkt (najtańszą wiarygodną).
 */
const PROCESSED = /marynowan|wedzon|w sosie|pasta |salatk|pieczon|gotowan|panierowan|w galarecie|konserw|pasztet/;
export function matchPdf(pages, products, { store, strict = false } = {}) {
  const res = {};
  const allKw = products.flatMap(p => (p.kw || []).map(k => ({ k: norm(k), id: p.id }))).filter(x => x.k.length >= 3);
  for (const pg of pages) {
    const t = norm(pg.text);
    const hits = [];
    for (const { k, id } of allKw) { let i = -1; while ((i = t.indexOf(k, i + 1)) !== -1) if (!/[a-z]/.test(t[i - 1] || '')) hits.push({ i, id, k }); }
    hits.sort((a, b) => a.i - b.i);
    // „Ogórki kiszone” to ogórki kiszone, nie ogórki; „Kawa ziarnista” to nie kawa mielona: dłuższe słowo kluczowe wygrywa
    const covered = h => hits.some(o => o !== h && o.k.length > h.k.length && o.i <= h.i && o.i + o.k.length >= h.i + h.k.length);
    for (const h of hits.filter(h => !covered(h))) {
      const p = products.find(x => x.id === h.id); if (!p?.ref) continue;
      const ls = t.lastIndexOf('\n', h.i) + 1, le = t.indexOf('\n', h.i), title = t.slice(ls, le < 0 ? undefined : le);
      if (!aggNameFits(title, p) || animalClash(title, p)) continue;
      const next = hits.find(o => o.i > h.i + h.k.length + 2 && o.id !== h.id);
      // okno: od nazwy do następnego produktu z katalogu, najwyżej ~420 znaków; plus odrobina wstecz (marka nad nazwą)
      const start = Math.max(0, t.lastIndexOf('\n\n', h.i) + 1), end = Math.min(next ? next.i : t.length, h.i + 420);
      const w = t.slice(start, end);
      // OCR (strict): nazwa produktu bywa rozbita na kilka linii, a nagłówek („ŁOSOŚ”) stoi nad właściwą nazwą –
      // „Łosoś marynowany” w oknie oferty to inny produkt niż świeży łosoś
      if (strict) { const pr = t.slice(h.i, end).match(PROCESSED); if (pr && !norm(p.name).includes(pr[0].trim())) continue; }
      const size = packSize(t.slice(h.i, end).replace(/limit[^\n]*/g, ''));
      const ups = unitPrices(w), big = bigPrices(t.slice(h.i, end));
      const lo = p.ref * 0.3, hi = p.ref * 1.3;
      const cands = [];
      // 1) cena jednostkowa promocji × gramatura opakowania z katalogu (najpewniejsze, bo nie zależy od rozbicia cyfr)
      for (const u of ups.filter(u => !u.reg && u.per === p.unit)) cands.push({ forPack: p.loose ? u.v : u.v * (+p.pack || 1), how: 'unit', unit: u, conf: 3 });
      // 2) cena z gazetki: przeliczona przez gramaturę oferty albo cena za kg/l (produkty na wagę)
      for (const b of big.filter(b => !b.old)) {
        let fp;
        if (p.unit === 'szt' || p.unit === 'pęczek' || !size) fp = b.v * (p.unit === 'szt' || p.unit === 'pęczek' ? 1 : 1);
        else if (size.unit !== p.unit) continue;
        else if (p.loose && size.n === 1 && size.count === 1) fp = b.v;                       // „1 kg” → cena za kg
        else fp = b.v / (size.n * size.count) * (p.loose ? 1 : +p.pack || 1);
        // spójność z ceną jednostkową podnosi pewność
        const agree = size && ups.some(u => !u.reg && u.per === size.unit && Math.abs(u.v * size.n * size.count - b.v) <= Math.max(0.05, b.v * 0.04));
        cands.push({ forPack: fp, how: 'big', price: b.v, conf: agree ? 3 : size || p.unit === 'szt' ? 2 : 1 });
      }
      const ok = cands.map(c => ({ ...c, forPack: Math.round(c.forPack * 100) / 100 })).filter(c => c.forPack >= lo && c.forPack <= hi);
      if (!ok.length) continue;
      const best = ok.sort((a, b) => b.conf - a.conf || a.forPack - b.forPack)[0];
      if (best.conf < 2 && !(store === 'r')) continue; // sama liczba bez gramatury i ceny jednostkowej – zbyt niepewne
      const regU = ups.find(u => u.reg && u.per === p.unit), regBig = big.find(b => b.old);
      const regular = regU ? Math.round((p.loose ? regU.v : regU.v * (+p.pack || 1)) * 100) / 100 : regBig && size && size.unit === p.unit ? Math.round(regBig.v / (size.n * size.count) * (p.loose ? 1 : +p.pack || 1) * 100) / 100 : null;
      const app = APP_RE.test(w), cond = (w.match(COND_RE) || [])[1]?.replace(/\s+/g, ' ');
      const line = pg.text.slice(h.i, pg.text.indexOf('\n', h.i + h.k.length) > 0 ? pg.text.indexOf('\n', h.i + h.k.length) : undefined).replace(/\s+/g, ' ').trim().slice(0, 90);
      const unitInfo = p.loose && best.how === 'unit' ? 'za kg' : size ? `${size.count > 1 ? size.count + ' × ' : ''}${size.n >= 1 ? String(+size.n.toFixed(3)).replace('.', ',') + ' ' + size.unit : Math.round(size.n * 1000) + (size.unit === 'kg' ? ' g' : ' ml')}` : p.loose ? 'za kg' : null;
      const note = [app ? (store === 'l' ? 'z aplikacją Lidl Plus' : store === 'i' ? 'z kartą Intermarché' : store === 'k' ? 'z Kaufland Card' : store === 'b' ? 'z kartą lub aplikacją Moja Biedronka' : 'z aplikacją') : null, cond ? 'warunek: ' + cond.trim() : null].filter(Boolean).join(' · ') || null;
      const o = { product_id: p.id, name: line || p.name, price: best.price ?? null, price_for_pack: best.forPack, regular: regular && regular > best.forPack ? regular : null, unit_info: unitInfo, page: pg.page, source: 'pdf', note, conf: best.conf };
      const cur = res[p.id];
      if (!cur || o.conf > cur.conf || (o.conf === cur.conf && o.price_for_pack < cur.price_for_pack)) res[p.id] = o;
    }
  }
  return Object.values(res);
}

/** Łączy oferty z agregatora (pewne ceny i daty) z ofertami z PDF (gramatura, warunki, aplikacja).
 *  Zgodna cena (±4%): oferta agregatora dostaje gramaturę i uwagi z PDF. Bez oferty w agregatorze: PDF tylko,
 *  gdy cena jednostkowa zgadza się z ceną z gazetki (conf 3), albo dla sklepów bez agregatora (minConf). */
export function mergeOffers(agg, pdf, { minConf = 3 } = {}) {
  const out = agg.map(a => ({ ...a })), byPid = new Map(out.map(a => [a.product_id, a]));
  for (const p of pdf) {
    const a = byPid.get(p.product_id), { conf, ...o } = p;
    if (a) {
      if (Math.abs(a.price_for_pack - o.price_for_pack) <= Math.max(0.05, a.price_for_pack * 0.04)) {
        a.unit_info = a.unit_info || o.unit_info; a.regular = a.regular || o.regular;
        a.note = [...new Set([a.note, o.note].filter(Boolean))].join(' · ').slice(0, 200) || null;
      }
    } else if (conf >= minConf) { out.push(o); byPid.set(o.product_id, o); }
  }
  return out;
}

// ---------- Rossmann: oferty ze strony promocji (dane strony, bez przeglądarki) ----------
/** Pozycje z __NEXT_DATA__ strony /promocje: { name, price, oldPrice, unit, perUnit } */
export function rossmannItems(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/); if (!m) return [];
  const out = [];
  const walk = o => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    if (o.type === 'Product' && typeof o.price === 'number') out.push({ name: `${o.brand || ''} ${o.name || o.fallbackName || ''} ${o.caption || ''}`.replace(/\s+/g, ' ').trim(), price: o.price, oldPrice: o.oldPrice || null, unit: o.unit || '', perUnit: o.pricePerUnit || '', url: o.navigateUrl ? 'https://www.rossmann.pl' + o.navigateUrl : null });
    else for (const v of Object.values(o)) if (v && typeof v === 'object') walk(v);
  };
  try { walk(JSON.parse(m[1])); } catch { }
  return out;
}
/** Dopasowanie pozycji Rossmanna do produktów (chemia, higiena): nazwa zawiera słowo kluczowe, cena w rozsądnym zakresie. */
export function matchRossmann(items, products) {
  const res = {};
  for (const it of items) {
    const n = norm(it.name);
    for (const p of products) {
      if (!p.ref || !p.kw?.length) continue;
      if (!aggNameFits(it.name, p) || /nawilzan|dla dzieci|kids|junior|baby|mini|probk|tester|zestaw/.test(n) && !norm(p.name).match(/nawilzan|dzieci|mini/)) continue;
      // rzeczownik z nazwy produktu musi być w nazwie pozycji: „Kret … kostka do WC” to nie udrażniacz, „Kropelka klej” to nie taśma
      const head = norm(String(p.name).split(/[\s(/,]+/)[0] || ''), stem = head.slice(0, Math.max(4, head.length - 2));
      if (stem.length >= 3 && !new RegExp(`(^|[^a-z])${stem}`).test(n)) continue;
      if (!(it.price >= p.ref * 0.3 && it.price <= p.ref * 1.6)) continue;
      const o = { product_id: p.id, name: it.name.slice(0, 200), price: it.price, price_for_pack: it.price, regular: it.oldPrice && it.oldPrice > it.price ? it.oldPrice : null, unit_info: it.unit ? it.unit.slice(0, 40) : null, source: 'www', note: it.perUnit ? it.perUnit.slice(0, 60) : null, page: null };
      if (!res[p.id] || o.price_for_pack < res[p.id].price_for_pack) res[p.id] = o;
    }
  }
  return Object.values(res);
}
export async function rossmannOffers(products, { pages = 70, pause = 800, log = () => { } } = {}) {
  const items = [];
  for (let i = 1; i <= pages; i++) {
    let html; try { html = await getText(`https://www.rossmann.pl/promocje?Page=${i}`); } catch (e) { log(`   Rossmann: strona ${i}: ${e.message}`); break; }
    const got = rossmannItems(html); if (!got.length) break;
    items.push(...got); await new Promise(r => setTimeout(r, pause));
  }
  log(`   Rossmann: ${items.length} pozycji w promocji`);
  return { items, offers: matchRossmann(items, products) };
}
