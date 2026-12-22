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
  for (const m of text.matchAll(/(\d{1,2})[.,] ?(\d{2})\s*[-–—]\s*(\d{1,2})[.,] ?(\d{2})/g)) {
    const from = dmIso(+m[1], +m[2], now), to = dmIso(+m[3], +m[4], now);
    if (from && to && to >= from && Date.parse(to) - Date.parse(from) <= 21 * 864e5) return { from, to };
  }
  return null;
}
/** Słowa z tesseracta (TSV z położeniem) → wiersze: słowa obok siebie, na tej samej wysokości i podobnej wielkości. */
export function ocrLines(tsv) {
  const ws = String(tsv).split('\n').slice(1).map(l => l.split('\t')).filter(c => c[0] === '5' && c[11]?.trim() && +c[10] > 20)
    .map(c => ({ x: +c[6], y: +c[7], w: +c[8], h: +c[9], t: c[11].trim() })).sort((a, b) => a.x - b.x);
  const ls = [];
  for (const w of ws) {
    const l = ls.filter(l => Math.abs((l.y + l.h / 2) - (w.y + w.h / 2)) < Math.min(l.h, w.h) * 0.5 && w.x - (l.x + l.w) < Math.max(l.h, w.h) * 0.9 && w.x - (l.x + l.w) > -l.h && Math.max(l.h, w.h) / Math.min(l.h, w.h) < 2)
      .sort((a, b) => (b.x + b.w) - (a.x + a.w))[0];
    if (!l) { ls.push({ ...w }); continue; }
    const x2 = Math.max(l.x + l.w, w.x + w.w), y2 = Math.max(l.y + l.h, w.y + w.h);
    l.y = Math.min(l.y, w.y); l.w = x2 - l.x; l.h = y2 - l.y; l.t += ' ' + w.t;
  }
  return ls.sort((a, b) => a.y - b.y || a.x - b.x);
}
/** OCR stron gazetki (obrazy powiększone 2×, jeśli jest ImageMagick) – równolegle; zwraca [{ page, text, lines, zoom, dates }]. */
export async function ocrImages(urls, run, { lang = 'pol', jobs = 0 } = {}) {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises');
  const { tmpdir, availableParallelism } = await import('node:os'); jobs ||= Math.max(2, availableParallelism()); const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'ocr-')), out = [];
  try {
    const one = async (u, i) => {
      try {
        const f = join(dir, `p${i}.png`), f2 = join(dir, `z${i}.png`); await writeFile(f, await getBuffer(u));
        const zoom = await run('convert', [f, '-resize', '200%', f2], { timeout: 60000 }).then(() => 2, () => 1);
        const { stdout } = await run('tesseract', [zoom === 2 ? f2 : f, 'stdout', '-l', lang, '--psm', '11', 'tsv'], { maxBuffer: 40e6, timeout: 180000 });
        const lines = ocrLines(stdout), text = lines.map(l => l.t).join('\n');
        // żółte pole „Cena za 1 szt. przed obniżką” pod ceną jednostkową: czerwone cyfry na żółtym czyta się dopiero z kanału zielonego
        if (zoom === 2) for (const [k, u] of lines.filter(l => UNIT_LINE.test(l.t)).slice(0, 40).entries()) {
          const c = join(dir, `c${i}-${k}.png`);
          u.reg = await run('convert', [f2, '-crop', `480x180+${Math.max(0, u.x - 8)}+${u.y + u.h}`, '+repage', '-channel', 'G', '-separate', c], { timeout: 20000 })
            .then(() => run('tesseract', [c, 'stdout', '-l', lang, '--psm', '6'], { timeout: 20000 })).then(r => regularBox(r.stdout), () => null);
        }
        // daty („NIEDZIELA – PONIEDZIAŁEK 20.12-21.12”) czytamy z samego nagłówka: białe litery na pasku, więc odwracamy kolory
        let dates = null;
        for (const opt of [['-colorspace', 'Gray', '-negate'], ['-threshold', '78%', '-negate']]) {
          if (dates || zoom !== 2) break; const h = join(dir, `h${i}.png`);
          dates = await run('convert', [f, '-crop', '4000x125+0+0', '+repage', '-resize', '200%', ...opt, h], { timeout: 20000 })
            .then(() => run('tesseract', [h, 'stdout', '-l', lang, '--psm', '11'], { timeout: 20000 })).then(r => pageDates(r.stdout), () => null);
        }
        return { page: i + 1, text, lines, zoom, dates: dates || pageDates(text) };
      } catch { return null; }
    };
    // tyle stron naraz, ile rdzeni; każdy tesseract na jednym wątku (OMP_THREAD_LIMIT=1 w workflow), inaczej wątki się blokują
    let next = 0; const res = [];
    await Promise.all(Array.from({ length: jobs }, async () => { while (next < urls.length) { const i = next++; res[i] = await one(urls[i], i); } }));
    out.push(...res.filter(Boolean));
  } finally { await rm(dir, { recursive: true, force: true }); }
  return out;
}
const UNIT_LINE = /(\d{1,4}[,.]\d{2})\s*z[łlt]\s*\/\s*(\d+)?\s*(kg|g|ml|l|I|1)(?![a-z0-9])/i;
/** „Cena za 1 kg przed obniżką / poza promocją: 24,90” → 24.9 (pole „najniższa cena z 30 dni” pomijamy). */
export function regularBox(text) {
  const t = norm(text); if (!/przed|obniz|promoc/.test(t) || /najniz|30 dni/.test(t)) return null;
  // „24,90” albo zgubiony przecinek „| 2490”; druga linia pola to cena za 100 g, więc bierzemy pierwszą kwotę
  const m = [t.match(/(?:^|[\s|])(\d{1,3})[,.](\d{2})(?=\s|$)/), t.match(/\|\s*(\d{1,2})(\d{2})(?=\s*(?:\n|$))/)].filter(Boolean).sort((x, y) => x.index - y.index)[0];
  return m ? +`${m[1]}.${m[2]}` : null;
}
/** „1,30 zł/100 g” to zaokrąglenie: w zakresie ±5 gr/kg wybieramy cenę z końcówką 9 (12,99, 7,99, 5,49), bo takie są na półce. */
export function shelfPrice(v, tol) {
  const r = Math.round(v * 100); let best = null;
  for (let c = Math.ceil((v - tol) * 100 - 1e-6); c <= Math.floor((v + tol) * 100 + 1e-6); c++) if (c % 10 === 9 && (best == null || (c % 100 === 99) > (best % 100 === 99) || ((c % 100 === 99) === (best % 100 === 99) && Math.abs(c - r) < Math.abs(best - r)))) best = c;
  return (best ?? r) / 100;
}
/**
 * Pola gazetki Biedronki: nazwa produktu stoi zawsze tuż nad ceną jednostkową („1,30 zł/100 g”), wyrównana do tej samej krawędzi.
 * Dzięki położeniu wierszy nie mieszają się sąsiednie oferty. Zwraca [{ page, name, per, v, regular, cond }].
 */
export function tiles(pages) {
  const out = [];
  for (const pg of pages) {
    const ls = pg.lines || [], z = pg.zoom || 1;
    for (const u of ls) {
      const m = u.t.match(UNIT_LINE); if (!m) continue;
      const unit = /^(kg|g|ml)$/i.test(m[3]) ? m[3].toLowerCase() : 'l', b = BASE[unit], qty = +(m[2] || 1) * b[1]; if (!(qty > 0)) continue;
      const name = []; let top = u;
      for (let k = 0; k < 6; k++) {
        const c = ls.filter(l => l !== top && l.y + l.h <= top.y + top.h * 0.4 && top.y - (l.y + l.h) < Math.max(u.h, l.h) * 1.3 && Math.abs(l.x - u.x) < 30 * z).sort((a, b) => b.y - a.y)[0];
        if (!c || /tanie[j]|kazda z|kazde z|sztuk|obnizk|promocj|limit/.test(norm(c.t))) break; name.unshift(c.t); top = c;
      }
      const nm = name.filter(t => (norm(t).match(/[a-z]/g) || []).length >= 3 || packSize(norm(t))).join(' ').replace(/\s+/g, ' ').trim(); if (!nm) continue;
      // cena przed obniżką: żółte pole pod ceną jednostkową; warunek („każda z 2 sztuk”): w polu ceny obok albo nad nazwą
      const below = ls.filter(l => l.y > u.y && l.y - u.y < 90 * z && l.x > u.x - 20 * z && l.x < u.x + 230 * z);
      const reg = below.some(l => /przed|obnizk|poza prom/.test(norm(l.t))) ? below.map(l => l.t.match(/^(\d{1,3})[,.](\d{2})$/)).filter(Boolean).map(r => +`${r[1]}.${r[2]}`)[0] : null;
      const near = ls.filter(l => l.y > top.y - 230 * z && l.y < u.y + 40 * z && l.x > top.x - 230 * z && l.x < top.x + 120 * z).map(l => norm(l.t)).join(' ');
      const cond = near.match(/kazd[aey] z (\d) ?(?:sztuk|opak)/) || near.match(/przy zakupie (\d)/);
      out.push({ page: pg.page, name: nm, per: b[0], v: num(m[1]) / qty, exact: qty >= 1, regular: u.reg || reg || null, cond: cond ? `przy zakupie ${cond[1]}` : null });
    }
  }
  return out;
}
// słowa, które w polu Biedronki nic nie zmieniają albo zmieniają produkt
const TILE_NOISE = /\b(deserow[aey]|kraina (?:wedlin|mies)|na wage?|opak\.?|juta|box)(?![a-z])/g, TILE_OTHER = /suszon|w czekolad|w polew|marcepan|bezalkohol|energetycz/;
// gramatura z nazwy; „750 g + 150 g” to razem 900 g
function tileSize(n) {
  const plus = n.match(/(\d+)\s*(g|ml)\s*\+\s*(\d+)\s*\2(?![a-z])/); if (plus) { const b = BASE[plus[2]]; return { n: (+plus[1] + +plus[3]) * b[1], unit: b[0], count: 1 }; }
  return packSize(n);
}
export function tileOffers(pages, products) {
  const res = {};
  for (const t of tiles(pages)) {
    const n = norm(t.name), clean = n.replace(TILE_NOISE, ' ').replace(/\s+/g, ' ').trim(), size = tileSize(n), total = size && size.unit === t.per ? size.n * size.count : null;
    const piece = p => p.unit === 'szt'; // sztuki: cena z pola = cena za kg/l × gramatura
    const fits = products.filter(p => p.ref && (p.unit === t.per || (piece(p) && total)) && aggNameFits(clean, p) && !animalClash(n, p)).map(p => {
      const ks = (p.kw || []).map(norm).filter(k => { const i = clean.indexOf(k); return i !== -1 && !/[a-z]/.test(clean[i - 1] || ''); }).sort((a, b) => b.length - a.length), k = ks[0] || '';
      return { p, k, i: clean.indexOf(k), words: clean.slice(0, clean.indexOf(k)).split(' ').filter(Boolean).length };
    }).filter(f => f.words <= 2).sort((a, b) => b.k.length - a.k.length || a.i - b.i);
    const own = f => norm(f.p.name) + ' ' + f.k, pr = n.match(PROCESSED), ot = n.match(TILE_OTHER);
    const f = fits.find(f => (!pr || own(f).includes(pr[0].trim())) && (!ot || own(f).includes(ot[0])) && (/mrozon/.test(own(f)) ? /mroz/.test(n) : true)); if (!f) continue;
    const { p } = f, kg = t.exact ? t.v : shelfPrice(t.v, 0.05);
    const price = p.loose || !total ? null : shelfPrice(t.v * total, 0.006 * total + 0.001), pack = +p.pack || 1;
    const scale = v => piece(p) ? v : v / total * pack;
    const forPack = Math.round((p.loose ? kg : price != null ? scale(price) : kg * pack) * 100) / 100;
    if (!(forPack >= p.ref * (t.cond ? 0.2 : 0.28) && forPack <= p.ref * 1.1)) continue;
    const R = t.regular || null, shelf = price ?? (p.loose ? kg : null); // cena przed obniżką jest za to samo opakowanie co cena z półki
    const o = { product_id: p.id, name: t.name.slice(0, 90), price: shelf, price_for_pack: forPack, regular: R && shelf && R > shelf && R < shelf * 4 ? R : null,
      unit_info: p.loose ? 'za kg' : total ? `${size.count > 1 ? size.count + ' × ' : ''}${size.n >= 1 ? String(+size.n.toFixed(3)).replace('.', ',') + ' ' + size.unit : Math.round(size.n * 1000) + (size.unit === 'kg' ? ' g' : ' ml')}` : null,
      page: t.page, source: 'pdf', note: t.cond, conf: 3 };
    const cur = res[p.id]; if (!cur || o.price_for_pack < cur.price_for_pack) res[p.id] = o;
  }
  return Object.values(res);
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
      const o = { product_id: p.id, name: line || p.name, price: best.price ?? (p.loose ? best.forPack : null), price_for_pack: best.forPack,
        // cena przed obniżką w tej samej mierze co cena z półki (price), jak w agregatorze
        regular: regular && regular > best.forPack ? Math.round(regular * (best.price ?? best.forPack) / best.forPack * 100) / 100 : null, unit_info: unitInfo, page: pg.page, source: 'pdf', note, conf: best.conf };
      const cur = res[p.id];
      if (!cur || o.conf > cur.conf || (o.conf === cur.conf && o.price_for_pack < cur.price_for_pack)) res[p.id] = o;
    }
  }
  return Object.values(res);
}

/** Łączy oferty z agregatora (pewne ceny i daty) z ofertami z PDF (gramatura, warunki, aplikacja).
 *  Zgodna cena (±4%): oferta agregatora dostaje gramaturę i uwagi z PDF. Bez oferty w agregatorze: PDF tylko,
 *  gdy cena jednostkowa zgadza się z ceną z gazetki (conf 3), albo dla sklepów bez agregatora (minConf). */
const overlaps = (a, b) => !((a.valid_from && b.valid_to && a.valid_from > b.valid_to) || (b.valid_from && a.valid_to && b.valid_from > a.valid_to));
export function mergeOffers(agg, pdf, { minConf = 3 } = {}) {
  const out = agg.map(a => ({ ...a }));
  for (const p of pdf) {
    const { conf, ...o } = p, a = out.find(a => a.product_id === o.product_id && a.source !== 'pdf' && overlaps(a, o));
    if (a) {
      if (Math.abs(a.price_for_pack - o.price_for_pack) <= Math.max(0.05, a.price_for_pack * 0.04)) {
        a.unit_info = a.unit_info || o.unit_info; a.regular = a.regular || (o.regular && a.price ? Math.round(o.regular / (o.price ?? o.price_for_pack) * a.price * 100) / 100 : null);
        a.note = [...new Set([a.note, o.note].filter(Boolean))].join(' · ').slice(0, 200) || null;
      }
    } else if (conf >= minConf) out.push(o);
  }
  return out;
}
/** Ten sam produkt w kilku gazetkach: najpewniejsza i najtańsza oferta, a droższa tylko wtedy, gdy trwa dłużej (żeby po końcu tańszej nie było luki). */
export function bestOffers(offers) {
  const out = [];
  for (const o of [...offers].sort((a, b) => b.conf - a.conf || a.price_for_pack - b.price_for_pack))
    if (!out.some(k => k.product_id === o.product_id && overlaps(k, o) && String(k.valid_to || '9') >= String(o.valid_to || '9'))) out.push(o);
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
