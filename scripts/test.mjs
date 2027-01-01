// Szybkie testy logiki cen i planu zakupów na danych startowych.
import { readFileSync } from 'node:fs';
import * as L from '../web/logic.js';
import { parseJson } from './lib.mjs';
import { alarms } from './alarm.mjs';
import { matchOffers, findValidity, scoreLink, norm } from './extract.mjs';
const products = JSON.parse(readFileSync(new URL('../seed/products.json', import.meta.url)));
const recipes = JSON.parse(readFileSync(new URL('../seed/recipes.json', import.meta.url)));
L.setTable('products', products.map(({ regular, ...p }) => p));
L.setTable('recipes', recipes);
const prices = products.flatMap(p => Object.entries(p.regular || {}).map(([store, regular]) => ({ product_id: p.id, store, regular })));
prices.find(p => p.product_id === 'kurczak_filet' && p.store === 'l').promo = 14.99;
prices.find(p => p.product_id === 'kurczak_filet' && p.store === 'l').promo_to = '2099-01-01';
prices.push({ product_id: 'mascarpone', store: 'b', regular: 6.99, promo: 3.99, promo_to: '2000-01-01' }); // wygasła
L.setTable('prices', prices.filter((p, i, a) => a.findIndex(x => x.product_id === p.product_id && x.store === p.store) === i || p.promo_to === '2000-01-01').reverse().filter((p, i, a) => a.findIndex(x => x.product_id === p.product_id && x.store === p.store) === i));
let fails = 0; const eq = (a, b, m) => { if (a !== b) { fails++; console.log('✗', m, a, '!==', b); } else console.log('✓', m); };
eq(L.priceOf('kurczak_filet', 'l').p, 14.99, 'aktywna promocja');
eq(L.priceOf('mascarpone', 'b').p, 6.99, 'wygasła promocja → cena regularna');
const r = L.S.recipes['kurczak-mascarpone'], c = L.recipeCost(r, 8);
eq(c.promos.some(x => x.pid === 'kurczak_filet' && x.s === 'l'), true, 'promocja widoczna w koszcie');
eq(['b', 'l', 'k'].every(s => c.miss[s] === 0), true, 'wszystkie składniki mają ceny');
for (const rr of recipes) for (const i of rr.ingredients) { const p = L.S.products[i.pid]; if (!p.pantry && L.factor(i.unit, p) == null) { fails++; console.log('✗ jednostka', rr.id, i.pid, i.unit); } }
console.log('✓ jednostki składników zgodne z produktami');
L.S.list_items = r.ingredients.map((i, k) => ({ id: 'x' + k, product_id: i.pid, qty: L.needOf(i, 4, L.S.products[i.pid]) }));
const { rows, pantry } = L.aggList(); const ps = L.plans(rows); const { rec } = L.pickPlan(ps, 8);
console.log('  plany:', ps.map(p => p.key + '=' + p.total.toFixed(2)).join(' '), '→ polecany', rec.key);
eq(rec.key, 'l', 'polecany sklep Lidl (promocja na kurczaka)');
eq(pantry.length > 0, true, 'przyprawy w „Sprawdź w domu”');
eq(L.buyText(L.S.products.mascarpone, 0.4), '2 × 250 g', 'opakowania mascarpone');
eq(parseJson('Oto wynik:\n```json\n{"a":{"b":"}"},"c":[1]}\n```').c[0], 1, 'parsowanie JSON z odpowiedzi');

// --- darmowy odczyt gazetek ---
const cat = products.filter(p => !p.pantry).map(p => ({ ...p, ref: Object.values(p.regular).reduce((a, b) => a + b) / 3 }));
const leaflet = [
  { page: 1, text: `OFERTA WAŻNA OD 30.10 DO 02.11\nFILET Z PIERSI KURCZAKA\nkrajowy, pakowany\n24,99\n14,99 zł/kg\n\nMascarpone Galbani 250 g\n5,49 zł\ncena za szt.\n` },
  { page: 2, text: `Mięso mielone wieprzowe 500 g\n8 99 zł\nKoncentrat pomidorowy 30% 200 g  2,79\nCebula żółta luz  1,99 /kg\nKalendarz 2027  19,99\nPapryka czerwona 1 kg 7,99 zł oferta 30.10–02.11` },
];
const offs = Object.fromEntries(matchOffers(leaflet, cat).map(o => [o.product_id, o]));
eq(offs.kurczak_filet?.price_for_pack, 14.99, 'kurczak: cena za kg z gazetki, nie przekreślona');
eq(offs.kurczak_filet?.regular, 24.99, 'kurczak: cena przed obniżką');
eq(offs.mascarpone?.price_for_pack, 5.49, 'mascarpone 250 g');
eq(offs.mielone_wp?.price_for_pack, 17.98, 'mielone 500 g za 8,99 (OCR „8 99 zł”) → 17,98 zł/kg');
eq(offs.koncentrat?.price_for_pack, 2.79, 'koncentrat');
eq(offs.cebula?.price_for_pack, 1.99, 'cebula za kg');
eq(offs.papryka?.price_for_pack, 7.99, 'papryka: data nie udaje ceny');
eq(Object.keys(offs).includes('kalafior'), false, 'brak fałszywych dopasowań');
const tiles = [{ page: 'www', src: 'www', text: `Oferta ważna od 30.10.2026 do 02.11.2026\nPolski kurczak\nFilet z piersi kurczaka\nopak. ok. 1 kg\n-40%\n24,99 zł\n14,99 zł/kg\nDo koszyka\nGalbani\nSer mascarpone\n250 g\n7,49\n5,99 zł\n23,96 zł/kg\nDo koszyka\nPassata pomidorowa\n500 g\n3,49 zł\n6,98 zł/l\n` }];
const t2 = Object.fromEntries(matchOffers(tiles, cat).map(o => [o.product_id, o]));
eq(t2.kurczak_filet?.price_for_pack, 14.99, 'kafelki: kurczak 14,99 zł/kg');
eq(t2.mascarpone?.price_for_pack, 5.99, 'kafelki: mascarpone 5,99 (nie 23,96 zł/kg)');
eq(t2.passata?.price_for_pack, 3.49, 'kafelki: passata 500 g');
const v = findValidity(leaflet.map(p => p.text).join('\n'), '2026-10-30');
eq(v?.valid_from + '|' + v?.valid_to, '2026-10-30|2026-11-02', 'okres ważności gazetki');
eq(scoreLink({ href: 'https://leaflets.kaufland.com/pl-PL/PL_pl_KDZ_1060_PL44-LFT/ar/1060', text: 'Gazetka tygodnia 29.10 – 04.11' }) > scoreLink({ href: 'https://leaflets.kaufland.com/pl-PL/PL_pl_leaflet5_0_PL44/ar/0', text: 'Katalog znicze' }), true, 'gazetka tygodnia wygrywa z katalogiem zniczy');
eq(norm('Łopatka ŻÓŁTA').length, 'Łopatka ŻÓŁTA'.length, 'normalizacja zachowuje pozycje');

// --- paczki przepisów od Claude ---
const { validate } = await import('./batches.mjs');
const example = JSON.parse(readFileSync(new URL('../PRZEPISY.md', import.meta.url), 'utf8').match(/```json\n([\s\S]*?)```/)[1]);
const base = { seedProducts: products, seedRecipes: recipes };
eq(validate({ ...base, batches: [{ file: 'przyklad.json', ...example }] }).length, 0, 'przykład z PRZEPISY.md jest poprawny');
const bad = { file: 'zly.json', products: [{ id: 'nowy_ser', name: 'Ser', unit: 'kg', pack: 0.2 }], recipes: [
  { id: 'bolognese', category: 'makaron', name: 'X', ingredients: [{ pid: 'mielone_wol', amt: 1, unit: 'g' }, { pid: 'mielone_wol', amt: 1, unit: 'g' }], steps: ['a', 'b'] },
  { id: 'nowe-danie', category: 'ryby', name: 'Y', ingredients: [{ pid: 'nie_ma', amt: 1, unit: 'g' }, { pid: 'cebula', amt: 2, unit: 'garść' }], steps: ['a'] }] };
const errs = validate({ ...base, batches: [bad] });
eq(errs.length, 8, 'błędne przepisy są wyłapywane (' + errs.length + ')');
eq(errs.some(e => e.includes('„garść” spoza listy')), true, 'jednostka spoza listy jest nazwana w komunikacie');

// --- paragony ---
const R = await import('../web/receipt.js');
const bied = `Jeronimo Martins Polska S.A.\nBiedronka nr 1234\nNIP 779-10-11-327\n2026-10-30 nr wydr. 123456\nPARAGON FISKALNY\nMleko UHT 3,2% 1L C   2 x3,49   6,98C\nFilet z piersi kurczaka A\n  1,036 x22,99   23,82A\nRabat                  -3,00A\nPieczarki 500g C   1 x6,99   6,99C\nBanany luz C   0,756 x4,99   3,77C\nSPRZEDAŻ OPODATK. A   20,82\nPTU A 8,00%   1,54\nSUMA PLN   38,56\nKarta płatnicza   38,56`;
const lidl = `Lidl sp. z o.o. sp.k.\n30.10.2026 18:42\nFilet z piersi kurczaka XXL        15,53 A\n1,036 kg x 14,99 PLN/kg\nMascarpone 250 g                    5,49 B\nPassata pomidorowa 500 g            6,98 B\n2 x 3,49\nRabat Lidl Plus                    -1,00\nSuma                               27,00 PLN`;
for (const [n, t, cnt, total] of [['Biedronka', bied, 4, 38.56], ['Lidl', lidl, 3, 27]]) {
  const r = R.parseReceipt(t, '2026-10-31');
  eq(r.items.length + '|' + r.total + '|' + (Math.abs(r.sum - r.total) < 0.02), cnt + '|' + total + '|' + true, `paragon ${n}: pozycje, suma, zgodność`);
}
const rb = R.parseReceipt(bied, '2026-10-31');
eq(rb.store + '|' + rb.bought_on, 'b|2026-10-30', 'paragon: sklep i data');
eq(rb.items[1].discount + '|' + rb.items[1].total + '|' + rb.items[1].weighed, '3|20.82|true', 'paragon: rabat i waga');
const kat2 = cat.map(p => ({ ...p }));
const pf = R.matchProduct('Filet z piersi kurczaka', kat2), pm = R.matchProduct('Mascarpone 250 g', kat2);
eq(pf?.id + '|' + pm?.id, 'kurczak_filet|mascarpone', 'paragon: dopasowanie do katalogu');
eq(R.packPrice(rb.items[1], pf, pf.ref), 20.1, 'paragon: cena za kg po rabacie');
eq(R.packPrice({ name: 'Mascarpone 250 g', qty: 1, unit_price: 5.49, total: 5.49, discount: 0 }, pm, pm.ref), 5.49, 'paragon: cena opakowania');
eq(R.categoryOf('Piwo Pilsner 0,5 l') + '|' + R.categoryOf('Chleb wiejski') + '|' + R.categoryOf('Mleko', null), 'Alkohol|Pieczywo|Nabiał', 'paragon: kategorie');
{ // kategoria z pierwszego słowa nazwy, „mrożony” przesądza, katalog nie przykrywa innego rzeczownika
  const kc = n => R.categoryOf(n, R.matchProduct(n, kat2));
  const cases = [['Sok jabłko-mango 3 l', 'Napoje'], ['Herbatniki maślane 200 g', 'Słodycze i przekąski'], ['Chipsy paprykowe 140 g', 'Słodycze i przekąski'],
    ['Rurki z kremem waniliowym 280 g', 'Słodycze i przekąski'], ['Pulpa pomidorowa 400 g', 'Spiżarnia'], ['Pomidory malinowe luz', 'Warzywa i owoce'],
    ['Groszek z marchewką słoik 420 g', 'Spiżarnia'], ['Groszek zielony mrożony 450 g', 'Mrożonki'], ['Herbata mrożona cytrynowa 1,5 l', 'Napoje'],
    ['Patyczki higieniczne 200 szt.', 'Chemia i higiena'], ['Woda micelarna 400 ml', 'Chemia i higiena'], ['Papier do pieczenia 10 m', 'Dom'],
    ['Zupa ogórkowa instant', 'Spiżarnia'], ['Szynka konserwowa 455 g', 'Mięso i ryby'], ['Cukierki mleczne', 'Słodycze i przekąski'], ['Mleko 3,2% 1 l', 'Nabiał']];
  eq(cases.map(([n]) => kc(n)).join('|'), cases.map(c => c[1]).join('|'), 'paragon: kategorie wg pierwszego słowa nazwy');
  eq(String(R.matchProduct('Sok jabłkowy 1 l', kat2)?.id === 'jablka') + '|' + String(R.matchProduct('Pulpa pomidorowa 400 g', kat2)?.cat === 'warzywa'), 'false|false', 'paragon: sok i pulpa nie są świeżymi owocami/warzywami');
  eq(R.parseItems(['Rurki kokosowe 280g        C 1x 3,99   3,99 (©', 'Woda niegazowana  A 2x 1,99  3,98 (e']).map(i => i.name).join('|'), 'Rurki kokosowe 280g|Woda niegazowana', 'paragon: bez śmieci „(©” na końcu nazwy');
}
{ // ilość wpisana przy dopisywaniu do listy
  const pq = x => { const r = L.parseQty(x); return `${r.text}|${r.n}|${r.unit}`; };
  eq(['cebula czerwona 0,4', 'Śmietana 30% 2', 'mleko 3,2%', 'mleko 2 l', 'jajka x10', 'jogurt 3x', '2 śmietany', '0,5 kg cebuli', 'masło 250g', '2 opakowania śmietanki', 'banany'].map(pq).join(' / '),
    'cebula czerwona|0.4|null / Śmietana 30%|2|null / mleko 3,2%|null|null / mleko|2|l / jajka|10|null / jogurt|3|szt / śmietany|2|null / cebuli|0.5|kg / masło|250|g / śmietanki|2|op / banany|null|null', 'lista: odczyt ilości z wpisu');
  const P = { luz: { unit: 'kg', pack: 1, loose: true }, smt: { unit: 'l', pack: 0.33 }, mas: { unit: 'kg', pack: 0.2 }, jaj: { unit: 'szt', pack: 10 } };
  const qf = (k, x) => { const r = L.qtyFor(P[k], L.parseQty(x)); return r ? `${r.qty}:${r.label}` : '-'; };
  eq([qf('luz', 'cebula 0,4'), qf('luz', 'cebula 400 g'), qf('luz', 'cebula 3 szt'), qf('smt', 'śmietanka 2'), qf('smt', 'śmietanka 500 ml'), qf('mas', 'masło 2'), qf('jaj', 'jajka 10'), qf('jaj', 'jajka 2 op'), qf('mas', 'masło 2 l')].join(' '),
    '0.4:0,4 kg 0.4:400 g - 0.66:2 szt. 0.5:500 ml 0.4:2 szt. 10:10 szt. 20:2 op. -', 'lista: ilość w jednostkach produktu');
  eq([['smietany', 'smietanka 30%'], ['cebuli', 'cebula czerwona'], ['sera', 'ser zolty'], ['smietana 30', 'smietana 18%'], ['makaron', 'mleko']].map(([q, c]) => L.wordsMatch(q.split(' '), c)).join(' '), 'true true true false false', 'lista: dopasowanie słów z odmianą');
}
{ // skróty nazw z paragonów → produkt z katalogu
  const K = [{ id: 'kf', cat: 'mięso', kw: ['filet z piersi kurczaka', 'filet z kurczaka'] }, { id: 'ku', cat: 'mięso', kw: ['filet z uda kurczaka'] },
    { id: 'md', cat: 'owoce', kw: ['mandarynki'] }, { id: 'pk', cat: 'mrożonki', kw: ['pierogi ruskie'] }];
  eq(['Filet z pi kurcz 1kg', 'Filet ud kurczak kg', 'Mandarynka luz', 'Pierogi z kurczakiem', 'Kurczak filet z piersi'].map(n => R.matchProduct(n, K)?.id || '-').join(' '), 'kf ku md - -', 'paragon: skróty nazw (filet pi kurcz, mandarynka)');
}
{ // cena promocyjna z paragonu: ważna tydzień, niższa niż regularna
  const t0 = L.today(), old = L.S.hhp;
  L.S.hhp = { xx: { b: { regular: 24.9, promo: 12.99, promo_on: t0, src: 'paragon', seen_on: t0 } }, yy: { b: { regular: 10, promo: 8, promo_on: L.addDays(t0, -9), src: 'paragon' } } };
  const a = L.priceOf('xx', 'b'), b = L.priceOf('yy', 'b');
  eq(`${a.p} ${a.promo} ${a.regular} | ${b.p} ${b.promo}`, '12.99 true 24.9 | 10 false', 'ceny: promocja z paragonu przez tydzień, potem cena regularna');
  // stała promocja: dwa zakupy w 60 dni, oba z rabatem ~48% → zwykła cena po rabacie, choć ostatni paragon ma 10 dni
  const or = L.S.receipts, oi = L.S.receipt_items;
  L.S.hhp = { xx: { b: { regular: 24.9, promo: 12.99, promo_on: L.addDays(t0, -10), src: 'paragon' } } };
  L.S.receipts = [{ id: 'r1', store: 'b', bought_on: L.addDays(t0, -10) }, { id: 'r2', store: 'b', bought_on: L.addDays(t0, -18) }];
  L.S.receipt_items = [{ receipt_id: 'r1', product_id: 'xx', qty: 1.545, unit_price: 24.9, total: 20.07 }, { receipt_id: 'r2', product_id: 'xx', qty: 1.53, unit_price: 24.9, total: 19.87 }];
  const h = L.priceOf('xx', 'b');
  eq(`${h.p} ${h.habit}`, '12.99 true', 'ceny: stała promocja z paragonów (2 zakupy z rabatem) zamiast ceny regularnej');
  L.S.receipt_items = [...L.S.receipt_items, { receipt_id: 'r1', product_id: 'xx', qty: 1, unit_price: 24.9, total: 24.9 }];
  eq(L.priceOf('xx', 'b').p, 24.9, 'ceny: zakup bez rabatu kończy stałą promocję');
  L.S.receipts = or; L.S.receipt_items = oi; L.S.hhp = old;
}
{ // waga rozbita przez OCR („0 400” zamiast „0,400”) i kontrola ilość × cena = wartość
  const r = R.parseReceipt(['Pomidory luz C 0 400 x16,99 6,80', 'Ziemniaki luz C 1 , 250 x3,99 4,99', 'Woda niegaz A 2 500 x1,99 3,98', 'Suma PLN 15,77'].join('\n'), '2026-12-10');
  eq(r.items.map(i => `${i.name}:${i.qty}:${i.weighed}`).join(' '), 'Pomidory luz:0.4:true Ziemniaki luz:1.25:true Woda niegaz:2:false', 'paragon: waga rozbita przez OCR');
}
eq(R.joinShots(['a\nb\nc', 'b\nc\nd']), 'a\nb\nc\nd', 'paragon: łączenie zrzutów');
// --- agregator gazetki.pl ---
{
  const E = await import('./extract.mjs');
  const P = [{ id: 'kurczak_filet', unit: 'kg', pack: 1, loose: true, kw: ['filet z kurczaka', 'filet z piersi kurczaka'], ref: 24 },
    { id: 'tunczyk', unit: 'kg', pack: 0.17, kw: ['tunczyk'], ref: 8 }, { id: 'limonka', unit: 'szt', pack: 1, kw: ['limonki', 'limonka'], ref: 1.4 }];
  const items = [{ kw: 'filet z kurczaka', cards: [
      { href: '/sklepy/biedronka/oferty/x-promocja-1/', text: 'Filet z kurczaka Kraina Mięs 1 kg\n3 dni\n24,90 zł\n14,99 zł' },
      { href: '/sklepy/biedronka/oferty/y-promocja-2/', text: 'Filet z kurczaka wędzony 100 g\n3 dni\n2,99 zł' },
      { href: '/sklepy/kaufland/oferty/z-promocja-3/', text: 'Filet z kurczaka\n3 dni\n9,99 zł' }],
    rows: [['', 'Filet z kurczaka Kraina Mięs 3 kg', 'Biedronka', '24,90 zł', '13,99 zł', '9,91 zł Rabat', '31 października 2026', '02 listopada 2026'],
      ['', 'Filet z kurczaka 1 kg', 'Biedronka', '', '11,99 zł', '', '01 października 2026', '03 października 2026']] },
    { kw: 'tunczyk', cards: [{ href: '/sklepy/biedronka/oferty/a/', text: 'Sałatka z tuńczykiem z kuskusem Seko\n6,99 zł' }], rows: [] },
    { kw: 'limonki', cards: [{ href: '/sklepy/lidl/oferty/a/', text: 'Limonki\n1,00 zł' }], rows: [] }];
  const o = E.aggOffers(items, P, 'biedronka', 'Biedronka', '2026-11-01');
  eq(o.map(x => x.product_id + ':' + x.price_for_pack + ':' + (x.valid_to || '')).join(','), 'kurczak_filet:13.99:2026-11-02', 'agregator: tylko ten sklep, aktualne, bez wędlin i sałatek');
  const o2 = E.aggOffers([{ kw: 'filet z kurczaka', cards: [
      { href: '', logos: 'Biedronka /img/biedronka-logo.png', text: 'Świeży filet z piersi kurczaka Kraina Mięs, Mega Paka\n3 dni\n24,90 zł\n12,99 zł' },
      { href: '', logos: 'Netto /img/netto.png', text: 'Filet z kurczaka\n3 dni\n9,99 zł' }], rows: [] }], P, 'biedronka', 'Biedronka', '2026-11-01');
  eq(o2.map(x => x.product_id + ':' + x.price_for_pack).join(','), 'kurczak_filet:12.99', 'agregator: kafelek rozpoznany po logo sklepu');
  eq(E.aggOffers([{ kw: 'gouda', cards: [{ href: '/sklepy/biedronka/oferty/a/', text: 'Ser Gouda z kurkami i cebulką\n2,99 zł' }], rows: [] }], [{ id: 'ser', unit: 'kg', pack: 0.15, kw: ['gouda'], ref: 5 }], 'biedronka', 'Biedronka', '2026-11-01').length, 0, 'agregator: bez serów smakowych');
  const P3 = [{ id: 'dynia', unit: 'kg', pack: 1, loose: true, kw: ['dynia'], ref: 4.5 }, { id: 'cytryna', unit: 'szt', pack: 1, kw: ['cytryna', 'cytryny'], ref: 1.3 }];
  eq(E.aggOffers([{ kw: 'dynia', cards: [{ href: '/sklepy/biedronka/oferty/a/', text: 'Bułka z dynią 70 g\n1,25 zł' }, { href: '/sklepy/biedronka/oferty/b/', text: 'Dynia piżmowa 1 kg\n2,99 zł' }], rows: [] },
    { kw: 'cytryny', cards: [{ href: '/sklepy/biedronka/oferty/c/', text: 'Lemoniada o smaku cytryny 1 l\n0,99 zł' }], rows: [] }], P3, 'biedronka', 'Biedronka', '2026-11-01').map(x => x.product_id + ':' + x.price_for_pack).join(','), 'dynia:2.99', 'agregator: produkt jako dodatek pomijany');
  eq(E.plDate('02 listopada 2026'), '2026-11-02', 'agregator: polska data');
}
// --- skróty z paragonów ---
{
  const R = await import('../web/receipt.js');
  eq(R.expandName('JogRyżBelrPistac200g'), 'Jogurt ryżowy Belr pistacjowy 200 g', 'paragon: skrót jogurtu rozwinięty');
  eq(R.expandName('PlynNacz.Ludwik'), 'Płyn do naczyń Ludwik', 'paragon: płyn do naczyń');
  eq(R.expandName('Chl.Zyt.Razowy'), 'Chleb żytni razowy', 'paragon: skróty z kropkami');
  eq(R.expandName('Banany luz'), 'Banany luz', 'paragon: zwykła nazwa bez zmian');
  eq(R.aliasKey('JogRyżBelr Pistac,200g'), 'jogryzbelr pistac 200g', 'paragon: klucz skrótu');
}
// --- zadania domowe ---
{
  eq(L.nextDue('d:1', '2026-12-06'), '2026-12-07', 'zadania: codziennie');
  eq(L.nextDue('d:90', '2026-12-06'), '2027-03-06', 'zadania: co 90 dni');
  eq(L.nextDue('w:1,4', '2026-12-06'), '2026-12-07', 'zadania: niedziela → poniedziałek');
  eq(L.nextDue('w:1,4', '2026-12-07'), '2026-12-10', 'zadania: poniedziałek → czwartek');
  eq(L.nextDue('m:31', '2027-02-10'), '2027-02-28', 'zadania: 31. dzień w lutym → ostatni dzień');
  eq(L.nextDue('m:10', '2026-12-10'), '2027-01-10', 'zadania: co miesiąc, po terminie → następny miesiąc');
  eq(L.repeatLabel('w:1,4'), 'co tydzień: pn, czw', 'zadania: opis powtarzania');
  eq(L.dueGroup('2026-12-01', '2026-12-06') + L.dueGroup('2026-12-07', '2026-12-06') + L.dueGroup(null), 'zaleglejutrobez', 'zadania: grupy terminów');
  eq(JSON.stringify(L.parseNote('Zakupy\n- [ ] odkurzyć\n☑ wynieść śmieci\n• pranie\n\n1. podlać kwiaty')), JSON.stringify([{ title: 'Zakupy', done: false }, { title: 'odkurzyć', done: false }, { title: 'wynieść śmieci', done: true }, { title: 'pranie', done: false }, { title: 'podlać kwiaty', done: false }]), 'zadania: wklejona notatka');
}
// ---------- tablica domu i plan obiadów ----------
{
  const b = L.addReading(L.addReading('', '2026-11-01', 1200.5), '2026-12-01', '1290,5'.replace(',', '.'));
  const rs = L.parseReadings(b + '\nśmieci\n2026-11-15 1250');
  eq(!!(rs.length === 3 && rs[0].d === '2026-11-01' && rs[2].v === 1290.5), true, 'odczyty liczników: sortowanie i przecinek');
  const s = L.meterStats(rs);
  eq(!!(s.diff === 40.5 && s.days === 16 && Math.abs(s.perDay - 40.5 / 16) < 1e-9), true, 'zużycie od poprzedniego odczytu');
  eq(!!(L.parseReadings(L.addReading(b, '2026-12-01', 1300)).length === 2), true, 'ten sam dzień nadpisuje odczyt');
  let big = ''; for (let i = 0; i < 400; i++) big = L.addReading(big, L.addDays('2020-01-01', i), 100000 + i);
  eq(!!(big.length <= 3900 && L.parseReadings(big).at(-1).v === 100399), true, 'długa historia odczytów: wypadają najstarsze');
  eq(!!(L.meterStats([{ d: '2026-01-01', v: 1 }]).diff === null), true, 'jeden odczyt: brak zużycia');
  const days = L.weekDays('2026-12-28', 7);
  eq(!!(days.length === 7 && days[4] === '2027-01-01'), true, 'dni tygodnia przez Nowy Rok');
  eq(!!(L.dayLabel('2026-12-06', '2026-12-06') === 'Dziś' && L.dayLabel('2026-12-07', '2026-12-06') === 'Jutro'), true, 'etykiety dni');
  const fill = L.fillFromFreezer(days, [{ day: days[0], freezer_id: 'a', servings: 2 }], [{ id: 'a', name: 'Gulasz', portions: 4, frozen_on: '2026-10-01' }, { id: 'b', name: 'Leczo', portions: 1, frozen_on: '2026-11-01' }]);
  eq(!!(fill.length === 2 && fill[0].day === days[1] && fill[0].freezer_id === 'a' && fill[1].freezer_id === 'b' && fill[1].servings === 1), true, 'plan z zamrażarki: najstarsze pudełka, bez przekroczenia porcji');
}

// ---------- powiadomienia push: szyfrowanie (RFC 8291) i VAPID sprawdzone niezależną implementacją z node:crypto ----------
{
  const crypto = await import('node:crypto');
  const W = await import('../supabase/functions/powiadomienia/webpush.mjs');
  const b = x => Buffer.from(x).toString('base64url');
  const ua = crypto.createECDH('prime256v1'); ua.generateKeys(); const authS = crypto.randomBytes(16);
  const msg = JSON.stringify({ title: 'Domownik · dziś', body: 'Zadania: Odkurzanie\nObiad: Gulasz — zażółć gęślą jaźń' });
  const buf = Buffer.from(await W.encrypt(msg, b(ua.getPublicKey()), b(authS)));
  const salt = buf.subarray(0, 16), rs = buf.readUInt32BE(16), idlen = buf[20], asPub = buf.subarray(21, 21 + idlen), ct = buf.subarray(21 + idlen);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', ua.computeSecret(asPub), authS, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  eq(rs === 4096 && plain[plain.length - 1] === 2 && plain.subarray(0, -1).toString() === msg, true, 'push: treść zaszyfrowana zgodnie z RFC 8291');
  const v = crypto.createECDH('prime256v1'); v.generateKeys();
  const vapid = { subject: 'https://example.org/', publicKey: b(v.getPublicKey()), privateKey: b(v.getPrivateKey()) };
  const [, jwt, k] = (await W.vapidAuth('https://web.push.apple.com/abc', vapid)).match(/^vapid t=([^,]+), k=(.+)$/);
  const [hd, pl, sg] = jwt.split('.');
  const pub = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b(v.getPublicKey().subarray(1, 33)), y: b(v.getPublicKey().subarray(33)) }, format: 'jwk' });
  eq(crypto.verify('sha256', Buffer.from(hd + '.' + pl), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url')) && JSON.parse(Buffer.from(pl, 'base64url')).aud === 'https://web.push.apple.com' && k === vapid.publicKey, true, 'push: podpis VAPID (ES256) poprawny');
  eq(await W.sendPush({ endpoint: 'https://evil.example/x', p256dh: 'a', auth: 'b' }, msg, vapid, () => { throw new Error('nie powinno wysyłać'); }), 400, 'push: adresy spoza usług push odrzucone');
  eq(W.compose({ tasks: { n: 6, titles: ['A', 'B', 'C', 'D'] }, meals: ['Gulasz'], freezer: 2 }).body, 'Zadania: A, B, C, D i 2 więcej\nObiad: Gulasz\nZamrażarka: 2 pudełka do zjedzenia wkrótce', 'push: treść porannego powiadomienia');
  eq(W.compose({ tasks: { n: 0 }, meals: null, freezer: 0 }), null, 'push: nic do zrobienia → bez powiadomienia');
}

// ---------- ostatnie zmiany: tydzień i niewidziane ----------
{
  const ch = [{ d: '2026-12-06T11:30', t: 'a' }, { d: '2026-12-06T17:30', t: 'b' }, { d: '2026-11-20T10:00', t: 'stare' }];
  const now = Date.parse('2026-12-07T09:00');
  eq(L.recentChanges(ch, now).map(c => c.t).join(), 'b,a', 'zmiany: tylko z ostatnich 7 dni, od najnowszych');
  eq(L.recentChanges(ch, Date.parse('2026-12-14T12:00')).length, 0, 'zmiany: po tygodniu lista pusta');
  eq(L.unseenChanges(ch, '2026-12-06T12:00', now).map(c => c.t).join(), 'b', 'zmiany: komunikat tylko z niewidzianymi');
  eq(L.unseenChanges(ch, '', now).length, 2, 'zmiany: pierwszy raz wszystkie świeże');
}

// ---------- „Jak w oryginale”: ilości z linijek i dopasowanie do składników ----------
{
  const q = t => L.origQty(t).map(x => x.n + ' ' + x.u).join(', ');
  eq(q('1 duża pierś z kurczaka - około 700 g'), '1 szt, 700 g', 'oryginał: sztuki i gramy z jednej linijki');
  eq(q('1 i 1/2 szklanki mleka'), '1.5 szklanka', 'oryginał: „1 i 1/2 szklanki”');
  eq(q('80 dag kapusty kiszonej'), '800 g', 'oryginał: dekagramy');
  eq(q('1,5L bulionu'), '1500 ml', 'oryginał: litry bez spacji');
  eq(q('½ łyżeczki soli'), '0.5 łyżeczka', 'oryginał: ułamek ½');
  const keep = L.S.products;
  L.S.products = { ...keep,
    t_udka: { id: 't_udka', name: 'Podudzia z kurczaka', unit: 'kg', kw: ['podudzia'] },
    t_oliwa: { id: 't_oliwa', name: 'Oliwa z oliwek', unit: 'l', kw: ['oliwa z oliwek'] },
    t_oliwki: { id: 't_oliwki', name: 'Oliwki', unit: 'szt', kw: ['oliwki'] },
    t_feta: { id: 't_feta', name: 'Feta', unit: 'kg', kw: ['feta'] },
    t_sol: { id: 't_sol', name: 'Sól', unit: 'łyżka', pantry: true } };
  const r = { base: 2, orig: { yield: '4 porcje', items: ['1 kg podudzi', '200 g fety', '100 g oliwek', '4 łyżki oliwy z oliwek', 'Do podania:', 'sól, sos'] },
    ingredients: [{ pid: 't_udka', amt: 500, unit: 'g' }, { pid: 't_feta', amt: 100, unit: 'g' }, { pid: 't_oliwki', amt: 1, unit: 'szt' }, { pid: 't_oliwa', amt: 30, unit: 'ml' }, { pid: 't_sol', amt: 1, unit: 'łyżeczka' }] };
  const pl = L.origPlan(r), pid = k => pl.lines[k].i >= 0 ? r.ingredients[pl.lines[k].i].pid : '-';
  eq([0, 1, 2, 3, 4, 5].map(pid).join(), 't_udka,t_feta,t_oliwki,t_oliwa,-,t_sol', 'oryginał: linijki dopasowane do składników (oliwki ≠ oliwa, nagłówek pominięty)');
  eq(pl.lines[4].head, true, 'oryginał: „Do podania:” to nagłówek');
  eq(+pl.scale.toFixed(2), 2, 'oryginał: skala z ilości (1 kg / 500 g, 200 g / 100 g)');
  eq(+L.origPlan({ ...r, orig: { yield: '6 porcji', items: ['oliwki', 'feta'] } }).scale.toFixed(2), 3, 'oryginał: bez ilości skala z liczby porcji');
  eq(L.origPlan({ ...r, orig: { items: ['feta', 'oliwki'] } }).scale, null, 'oryginał: bez ilości i porcji brak skali');
  L.S.products = keep;
}

// ---------- własne przepisy: linijka składnika → produkt i ilość ----------
{
  const f = t => { const i = L.ingredientFromLine(t); return i ? `${i.pid} ${i.amt} ${i.unit}` : '-'; };
  eq(f('500 g piersi z kurczaka'), 'kurczak_filet 500 g', 'własny: pierś z kurczaka w gramach');
  eq(f('2 ząbki czosnku'), 'czosnek 2 ząbek', 'własny: ząbki czosnku');
  eq(f('200 ml śmietanki 30%'), 'smietanka30 200 ml', 'własny: procent tłuszczu wybiera właściwą śmietankę');
  eq(f('500 g mięsa mielonego wieprzowego'), 'mielone_wp 500 g', 'własny: mielone wieprzowe');
  eq(f('1 łyżeczka cukru'), 'cukier 1 łyżeczka', 'własny: odmiana „cukru”');
  eq(f('sól'), 'sol 1 szczypta', 'własny: przyprawa bez ilości → szczypta');
  eq(f('szczypta miłości'), '-', 'własny: nieznana linijka bez produktu');
  eq(f('woda'), '-', 'własny: woda nie trafia na listę');
}

// ---------- przepis z oryginałem: miary jak w oryginale ----------
{
  const { origUnitErrors } = await import('./batches.mjs');
  const prods = new Map([['maka', { id: 'maka', name: 'Mąka', unit: 'łyżka', pantry: true, kw: ['maka'] }], ['marchew', { id: 'marchew', name: 'Marchew', unit: 'kg', kw: ['marchew'] }], ['olej', { id: 'olej', name: 'Olej', unit: 'łyżka', pantry: true }]]);
  const r = { base: 2, orig: { items: ['500 g marchewki', '80 g mąki pszennej (ok. pół szklanki)', '4 łyżki oleju do smażenia'] },
    ingredients: [{ pid: 'marchew', amt: 170, unit: 'g' }, { pid: 'maka', amt: 3, unit: 'łyżka' }, { pid: 'olej', amt: 3, unit: 'łyżka' }] };
  eq(origUnitErrors(r, prods).length === 1 && origUnitErrors(r, prods)[0].startsWith('maka: oryginał podaje „80 g mąki'), true, 'walidator: mąka w łyżkach, gdy oryginał podaje gramy');
  eq(origUnitErrors({ ...r, ingredients: [r.ingredients[0], { pid: 'maka', amt: 27, unit: 'g' }, r.ingredients[2]] }, prods).length, 0, 'walidator: mąka w gramach jak w oryginale, olej do smażenia w łyżkach');
}

// ---------- gazetki PDF: cena jednostkowa, gramatura, warunki; łączenie z agregatorem ----------
{
  const G = await import('./gazetki.mjs');
  const u = t => G.unitPrices(norm(t)).map(x => `${x.v}/${x.per}${x.reg ? ' reg' : ''}`).join(', ');
  eq(u('285/340 g puszka\n(=100 g 1,54)'), '15.4/kg', 'PDF: cena za 100 g (Kaufland)');
  eq(u('1 L = 4,99'), '4.99/l', 'PDF: cena za litr (Lidl)');
  eq(u('cena poza promocją: 1 kg = 15,95'), '15.95/kg reg', 'PDF: cena regularna za kg');
  eq(u('200 g, 17,50 zł / 1 kg'), '17.5/kg', 'PDF: cena za kg (Intermarché)');
  eq(JSON.stringify(G.packSize('czterosztuk, 4 x 2 l')), JSON.stringify({ n: 2, unit: 'l', count: 4, text: '4 x 2 l' }), 'PDF: wielopak 4 × 2 l');
  const prods = [{ id: 't_kuk', name: 'Kukurydza konserwowa', unit: 'kg', pack: 0.34, kw: ['kukurydza'], ref: 4.5 }, { id: 't_ogk', name: 'Ogórki kiszone', unit: 'kg', pack: 1, kw: ['ogorki kiszone'], ref: 8 }, { id: 't_og', name: 'Ogórki', unit: 'kg', pack: 1, loose: true, kw: ['ogorki'], ref: 7 }];
  const pages = [{ page: 3, text: 'BONDUELLE\nKukurydza\nzłocista\n285/340 g\npuszka\n(=100 g 1,54)\n\nTYLKO\nZ KARTĄ\n\n4\n\n39\n\nOgórki kiszone\n1 kg\n1 kg = 5,99\n5,99\n' }];
  const of = G.matchPdf(pages, prods, { store: 'k' });
  const kuk = of.find(o => o.product_id === 't_kuk');
  eq(kuk && kuk.price_for_pack === 5.24 && /Kaufland Card/.test(kuk.note || ''), true, 'PDF: kukurydza z ceny za 100 g × opakowanie z katalogu, z kartą');
  eq(of.some(o => o.product_id === 't_og'), false, 'PDF: „Ogórki kiszone” nie są ogórkami świeżymi');
  const m = G.mergeOffers([{ product_id: 't_ogk', price_for_pack: 6.0, note: null }], [{ product_id: 't_ogk', price_for_pack: 5.99, unit_info: '1 kg', note: 'z aplikacją Lidl Plus', conf: 3 }, { product_id: 't_kuk', price_for_pack: 5.24, conf: 2 }]);
  eq(m.length === 1 && m[0].unit_info === '1 kg' && m[0].note === 'z aplikacją Lidl Plus', true, 'PDF: zgodna oferta agregatora dostaje gramaturę i uwagę; niepewna oferta z PDF pominięta');
  const html = '<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify({ props: { items: [{ type: 'Product', brand: 'Velvet', name: '', caption: 'papier toaletowy, 8 rolek', price: 9.99, oldPrice: 13.49, unit: '8 szt.', pricePerUnit: '1 szt. = 1,25 zł' }] } }) + '</script>';
  const ri = G.rossmannItems(html);
  eq(ri.length === 1 && ri[0].price === 9.99 && ri[0].name.startsWith('Velvet papier toaletowy'), true, 'Rossmann: pozycja z danych strony');
  eq(G.matchRossmann(ri, [{ id: 'pt', name: 'Papier toaletowy', kw: ['papier toaletowy'], ref: 12 }])[0]?.regular, 13.49, 'Rossmann: dopasowanie z ceną przed obniżką');
  // Biedronka: pola gazetki z położeniem słów (dane syntetyczne w formacie TSV tesseracta)
  const tsv = rows => 'naglowek\n' + rows.map(([x, y, h, t]) => t.split(' ').map((w, i) => ['5', 1, 1, 1, 1, i, x + t.split(' ').slice(0, i).join(' ').length * 20 + (i ? 20 : 0), y, w.length * 20, h, 95, w].join('\t')).join('\n')).join('\n');
  const L1 = G.ocrLines(tsv([[100, 300, 40, 'Świeży filet z piersi'], [100, 350, 40, 'kurczaka Testowe Mięso'], [100, 400, 34, '1,30 zł/100 g'], [1200, 310, 40, 'Masło ekstra testowe'], [1200, 200, 24, 'KAŻDA Z 3 SZTUK'], [1200, 360, 40, 'Mleczarnia, 200 g'], [1200, 410, 34, '9,95 zł/kg'], [100, 900, 40, 'Łosoś marynowany'], [100, 950, 40, 'z sosem, 100 g'], [100, 1000, 34, '133,25 zł/kg'], [1200, 900, 40, 'Ser pleśniowy testowy,'], [1200, 950, 40, '120 g: naturalny'], [1200, 1000, 34, '45,75 zł/kg']]));
  L1.find(l => l.t.startsWith('1,30')).reg = 24.9; L1.find(l => l.t.startsWith('9,95')).reg = 5.99;
  const tp = [{ id: 't_fil', name: 'Filet z piersi kurczaka', unit: 'kg', pack: 1, loose: true, kw: ['filet z piersi'], ref: 24 }, { id: 't_mas', name: 'Masło', unit: 'kg', pack: 0.2, kw: ['maslo'], ref: 6.9 }, { id: 't_los', name: 'Łosoś świeży', unit: 'kg', pack: 0.25, kw: ['losos'], ref: 20 }, { id: 't_ser', name: 'Ser pleśniowy', unit: 'szt', pack: 1, kw: ['ser plesniowy'], ref: 7 }];
  eq(G.tileOffers([{ page: 1, lines: L1, zoom: 2 }], tp).map(o => `${o.product_id} ${o.price_for_pack} (${o.regular}) ${o.note || '-'}`).join(' | '), 't_fil 12.99 (24.9) - | t_mas 1.99 (5.99) przy zakupie 3 | t_ser 5.49 (null) -', 'Biedronka: pola nie mieszają się, 12,99 z „1,30 zł/100 g”, warunek „każda z 3 sztuk”, sztuki z gramatury');
  eq([G.shelfPrice(13, 0.05), G.shelfPrice(8, 0.05), G.shelfPrice(5.5, 0.05), G.shelfPrice(1.66, 0.001)].join(' '), '12.99 7.99 5.49 1.66', 'Biedronka: cena z półki z zaokrąglonej ceny za 100 g');
  eq([G.regularBox('Cena za 1 szt. / przed obniżką/ 6,99 / poza promocją: 58,25/kg'), G.regularBox('Cenaza1kg\nprzedobniżką/ | 2490\npoza promocją: 2,49'), G.regularBox('Najniższa cena z 30 dni przed obniżką: 2,49')].join(' '), '6.99 24.9 ', 'Biedronka: cena przed obniżką (bez „najniższej z 30 dni”)');
  const wk = [{ product_id: 'x', price_for_pack: 8, conf: 3, valid_from: '2026-12-20', valid_to: '2026-12-21' }, { product_id: 'x', price_for_pack: 9, conf: 3, valid_from: '2026-12-20', valid_to: '2026-12-23' }, { product_id: 'x', price_for_pack: 9.5, conf: 3, valid_from: '2026-12-22', valid_to: '2026-12-23' }];
  eq(G.bestOffers(wk).map(o => o.price_for_pack).join(), '8,9', 'gazetki: droższa oferta zostaje tylko wtedy, gdy trwa dłużej');
  // Biedronka: OCR obrazów gazetki (tekst syntetyczny, układ jak po tesseract)
  const dec = new Date('2026-12-20T12:00:00Z');
  eq(JSON.stringify(G.pageDates('NIEDZIELA — ŚRODA 20.12-23.12', dec)), JSON.stringify({ from: '2026-12-20', to: '2026-12-23' }), 'OCR: daty z nagłówka strony');
  eq(G.dmIso(2, 1, dec), '2027-01-02', 'OCR: styczeń w grudniu to kolejny rok');
  eq(G.packSize('mega paka\n1,30 zł/100 g'), null, 'PDF: „zł/100 g” to cena jednostkowa, nie gramatura');
  const bp = [{ id: 't_fil', name: 'Filet z piersi kurczaka', unit: 'kg', pack: 1, loose: true, kw: ['filet z piersi'], ref: 24 }, { id: 't_los', name: 'Łosoś świeży', unit: 'kg', pack: 0.25, kw: ['losos'], ref: 20 }];
  const bo = G.matchPdf([{ page: 5, text: 'Świeży filet z piersi\n\nkurczaka Kraina Mięs,\n\nMega Paka\n\n1,30 zł/100 g\n\nLimit dzienny 5 kg na kartę MB.\n\nŁOSOŚ\n\n20\n\nŁosoś marynowany\n\n100g\n\n133,25 zł/kg\n' }], bp, { store: 'b', strict: true });
  eq(bo.map(o => `${o.product_id} ${o.price_for_pack} ${o.unit_info}`).join(' | '), 't_fil 13 za kg', 'OCR: filet z ceny za 100 g (bez „5 kg” z limitu), łosoś marynowany to nie świeży łosoś');
}

// ---------- oferty: przetwory to nie świeże produkty ----------
{
  const E = await import('./extract.mjs'), F = (n, p) => E.aggNameFits(n, p);
  const los = { name: 'Filet z łososia', cat: 'mięso', kw: ['losos'] }, og = { name: 'Ogórki zielone', cat: 'warzywa', kw: ['ogorki'] }, ogk = { name: 'Ogórki kiszone', cat: 'puszki i sosy', kw: ['ogorki kiszone'] };
  const cz = { name: 'Czosnek', cat: 'warzywa', kw: ['czosnek'] }, mo = { name: 'Owoce mrożone', cat: 'mrożonki', kw: ['owoce mrozone'] }, tr = { name: 'Truskawki', cat: 'owoce', kw: ['truskawki'] }, sal = { name: 'Salami', cat: 'wędliny', kw: ['salami'] };
  eq([F('Łosoś pieczony Testowy', los), F('Łosoś wędzony', los), F('Łosoś norweski filet', los)].join(), 'false,false,true', 'oferty: łosoś pieczony i wędzony to nie świeży („sos” w „łosoś” nie myli)');
  eq([F('Ogórki kiszone 1 kg', og), F('Ogórki konserwowe', og), F('Ogórki kiszone 1 kg', ogk), F('Ogórki gruntowe', og)].join(), 'false,false,true,true', 'oferty: ogórki kiszone i konserwowe to nie świeże');
  eq([F('Przyprawa czosnek granulowany', cz), F('Owoce mrożone w czekoladzie', mo), F('Owoce mrożone 500 g', mo), F('Truskawki Hortex', tr), F('Ser Salami', sal), F('Salami 100 g', sal)].join(), 'false,false,true,false,false,true', 'oferty: przyprawa, słodycze, mrożonki i ser odróżnione');
}

{
  const E = await import('./extract.mjs'), pom = { id: 't_p', name: 'Pomidory', cat: 'warzywa', unit: 'kg', pack: 1, loose: true, kw: ['pomidory'], ref: 12 }, kaw = { id: 't_k', name: 'Kawa mielona 500 g', cat: 'napoje', unit: 'szt', pack: 1, kw: ['kawa mielona', 'kawa'], ref: 23 };
  eq([E.aggNameFits('Pomidory bez skórki w kawałkach Polpa', pom), E.aggNameFits('Pomidory malinowe', pom), E.aggNameFits('Kawa w kapsułkach', kaw), E.aggNameFits('Pomarańcze deserowe', { name: 'Pomarańcze', cat: 'owoce', kw: ['pomarancze'] })].join(), 'false,true,false,true', 'oferty: pomidory z puszki i kawa w kapsułkach odrzucone, pomarańcze deserowe przyjęte');
  eq(E.matchOffers([{ page: 1, text: 'kawałku, XXL\n14,99 zł' }], [kaw]).length, 0, 'oferty: „kawa” w „kawałku” to nie kawa');
}

// ---------- obrazki ----------
{
  const O = await import('../web/obrazki.js'), P = (n, c) => O.productPic(n, c)[0];
  eq([P('Ser żółty gouda', 'Nabiał'), P('Serwetki', 'Dom'), P('Granat', 'Warzywa i owoce'), P('Kawa mielona', 'Napoje'), P('Sos sojowy', 'Spiżarnia'), P('Sok jabłkowy', 'Napoje'), P('Coś nieznanego', 'Mrożonki')].join(' '), '🧀 🧻 🍎 ☕ 🥫 🧃 ❄️', 'obrazki: produkty i kategoria zastępcza');
  eq([O.taskPic('Odkurzanie'), O.taskPic('Gaz'), O.taskPic('Xyz', 'Rachunki'), O.taskPic('Xyz')].join(' '), '🧹 🔥 🧾 📌', 'obrazki: zadania, potem nazwa listy');
  eq([O.recipePic('Pierogi ruskie', 'wege', 'obiad')[0], O.recipePic('Coś dobrego', 'zupy', 'obiad')[0]].join(' '), '🥟 🍲', 'obrazki: przepisy');
}

// ---------- alarm o cenach ----------
{
  const run = (store, xs) => xs.map((m, i) => ({ store, ran_at: new Date(Date.UTC(2027, 0, 20 - i)).toISOString(), status: m < 0 ? 'error' : 'ok', matched: Math.max(0, m) }));
  eq(alarms(run('i', [18, 53, 50, 50, 50, 50, 27, 82]), [{ store: 'i' }]).length, 0, 'alarm: jednorazowy spadek (brak gazetki w święto) nie wysyła maila');
  eq(alarms(run('b', [3, 3, 3, 70, 68, 69, 75])).length, 1, 'alarm: trzy słabe dni z rzędu');
  eq(alarms(run('l', [-1, -1, -1, 80, 80, 80])).length, 1, 'alarm: trzy dni błędów');
  eq(alarms([], [{ store: 'b' }, { store: 'l' }]).length, 1, 'alarm: spadek w dwóch sklepach naraz');
}

// ---------- ostatnio na liście ----------
{
  const k = { l: L.S.list_items, p: L.S.products, r: L.S.hh_recent };
  L.S.products = { t_c: { id: 't_c', name: 'Cebula', unit: 'kg' }, t_m: { id: 't_m', name: 'Mleko', unit: 'l' }, t_s: { id: 't_s', name: 'Sól', pantry: true } };
  L.S.hh_recent = [{ key: 't_c', product_id: 't_c', qty: 0.5, last_at: '2027-01-01' }, { key: 't_m', product_id: 't_m', qty: 2, last_at: '2027-01-03' }, { key: '~baterie', name: 'Baterie', last_at: '2027-01-02' }, { key: 't_s', product_id: 't_s', last_at: '2027-01-04' }, { key: 'nie_ma', product_id: 'nie_ma', last_at: '2027-01-05' }];
  L.S.list_items = []; eq(L.recents().map(r => `${r.name} ${r.qty}`).join(', '), 'Mleko 2, Baterie 0, Cebula 0.5', 'ostatnie: najnowsze pierwsze, bez spiżarni i wycofanych produktów');
  L.S.list_items = [{ product_id: 't_m' }, { manual: true, name: 'baterie ' }]; eq(L.recents().map(r => r.name).join(), 'Cebula', 'ostatnie: bez tego, co jest na liście');
  Object.assign(L.S, { list_items: k.l, products: k.p, hh_recent: k.r });
}

// ---------- kolory domowników ----------
{
  const ms = ['Ala', 'Olek', 'ala ', 'Ela'].map(name => ({ name }));
  eq(JSON.stringify(L.personColors(ms, [])), '{"ala":"niebieski","olek":"roz","ela":"zielony"}', 'kolory: każda osoba inny, dwa telefony jednej osoby ten sam');
  const c = L.personColors(ms, [{ person: 'olek', color: 'niebieski' }]);
  eq([c.ala, c.olek, c.ela].join(), 'roz,niebieski,zielony', 'kolory: wybrany ma pierwszeństwo, reszta bierze wolne');
}

// ---------- lista: kupione osobno ----------
{
  const l = L.S.list_items, pr = L.S.products;
  L.S.products = { t_c: { id: 't_c', name: 'Cebula', unit: 'kg', pack: 1, loose: true } };
  L.S.list_items = [{ id: '1', product_id: 't_c', qty: 1, done: true }, { id: '2', product_id: 't_c', qty: 0.3, done: false }];
  eq(L.aggList().rows.map(g => `${g.q} ${g.done}`).join(' | '), '0.3 false | 1 true', 'lista: dopisana cebula nie zwiększa się o tę już kupioną');
  L.S.list_items = l; L.S.products = pr;
}

// ---------- promocja od kilku sztuk ----------
{
  const t0 = L.today(), pr = L.S.prices, hh = L.S.hhp, p = { id: 't_mas', name: 'Masło', unit: 'kg', pack: 0.2 };
  L.S.hhp = {}; L.S.prices = { t_mas: { b: { regular: 5.99, promo: 1.99, promo_to: L.addDays(t0, 1), promo_note: 'Masło testowe, 200 g · przy zakupie 3' } } };
  eq([L.promoMin('przy zakupie 3'), L.promoMin('warunek: 2+1 gratis'), L.promoMin('każda z 2 sztuk'), L.promoMin('z kartą')].join(), '3,3,2,1', 'promocja: od ilu sztuk');
  const a = L.priceAt(p, 'b', 0.2);
  eq(`${L.costBuy(p, 'b', 0.2)} ${a.promo} ${a.need} ${a.offer}`, '5.99 false 3 1.99', 'promocja: jedna kostka „przy zakupie 3” liczy się po cenie regularnej');
  eq(Math.round(L.costBuy(p, 'b', 0.6) * 100) / 100, 5.97, 'promocja: trzy kostki po cenie promocyjnej');
  L.S.prices = pr; L.S.hhp = hh;
}

// ---------- przerwy w handlu ----------
{
  const sundays = y => { const o = []; for (let d = `${y}-01-01`; d <= `${y}-12-31`; d = L.addDays(d, 1)) if (new Date(d + 'T12:00:00Z').getUTCDay() === 0 && !L.shopsClosed(d)) o.push(d.slice(5)); return o.join(' '); };
  eq(sundays(2026), '01-25 03-29 04-26 06-28 08-30 12-06 12-13 12-20', 'handel: niedziele handlowe 2026');
  eq(sundays(2027), '01-31 03-21 04-25 06-27 08-29 12-05 12-12 12-19', 'handel: niedziele handlowe 2027');
  const b = L.shopBreak('2026-12-22');
  eq(`${b.from} ${b.to} ${b.n} ${b.last} ${b.reopen}`, '2026-12-24 2026-12-27 4 2026-12-23 2026-12-28', 'handel: cztery dni przerwy w święta 2026');
  eq(L.shopNotice('2026-12-19'), null, 'handel: bez przypomnienia, gdy do przerwy jest daleko');
  eq(L.shopNotice('2026-12-23').text, 'Dziś jest ostatni dzień na zakupy. Otwarte znowu od 28.12.', 'handel: ostatni dzień zakupów');
  eq(L.shopNotice('2026-12-25').text, 'Otworzą się w poniedziałek, 28.12.', 'handel: w trakcie przerwy');
  eq(/do 14:00/.test(L.shopNotice('2027-03-27').text), true, 'handel: Wielka Sobota do 14:00');
  eq(L.shopNotice('2027-01-09').title, 'Jutro sklepy zamknięte', 'handel: zwykła niedziela dzień wcześniej');
  eq(L.holiday('2027-05-27'), 'Boże Ciało', 'handel: Boże Ciało 2027');
}

// ---------- zwykle kupujecie, zła cena ----------
{
  const t0 = L.today(), keep = { r: L.S.receipts, i: L.S.receipt_items, l: L.S.list_items, p: L.S.products, pr: L.S.prices, b: L.S.bad, h: L.S.hhp };
  L.S.products = { t_mle: { id: 't_mle', name: 'Mleko', unit: 'l', pack: 1 }, t_ceb: { id: 't_ceb', name: 'Cebula', unit: 'kg', pack: 1, loose: true }, t_sol: { id: 't_sol', name: 'Sól', unit: 'kg', pack: 1, pantry: true }, t_raz: { id: 't_raz', name: 'Raz', unit: 'szt', pack: 1 } };
  L.S.receipts = [{ id: 'a', store: 'b', bought_on: L.addDays(t0, -10) }, { id: 'b', store: 'b', bought_on: L.addDays(t0, -6) }];
  const it = (receipt_id, product_id, qty, weighed, name) => ({ receipt_id, product_id, qty, weighed: !!weighed, name: name || product_id, total: 5, unit_price: 5 });
  L.S.receipt_items = [it('a', 't_mle', 2), it('b', 't_mle', 2), it('a', 't_ceb', 0.33, true), it('a', 't_ceb', 0.2, true), it('b', 't_ceb', 0.51, true), it('a', 't_sol', 1), it('b', 't_sol', 1), it('b', 't_raz', 1), it('a', null, 1, false, 'Napój testowy'), it('b', null, 1, false, 'Napój testowy')];
  L.S.list_items = [];
  eq(L.usuals().map(u => `${u.name} ${u.qty}`).join(', '), 'Cebula 0.5, Mleko 2, Napój testowy 1', 'zwykle kupujecie: co najmniej 2 dni zakupów, typowa ilość, bez spiżarni');
  L.S.list_items = [{ id: 'x', product_id: 't_mle', qty: 1 }, { id: 'y', manual: true, name: 'napój testowy' }];
  eq(L.usuals().map(u => u.name).join(), 'Cebula', 'zwykle kupujecie: bez rzeczy, które już są na liście');
  L.S.hhp = {}; L.S.prices = { t_mle: { b: { regular: 4, promo: 1.5, promo_to: L.addDays(t0, 2) } } };
  eq(L.priceOf('t_mle', 'b').p, 1.5, 'zła cena: przed oznaczeniem liczy się promocja');
  L.setTable('hh_bad_offers', [{ product_id: 't_mle', store: 'b', price: 1.5, until: L.addDays(t0, 2) }]);
  eq(L.priceOf('t_mle', 'b').p, 4, 'zła cena: ukryta promocja, wraca cena regularna');
  L.S.prices.t_mle.b.promo = 2.99;
  eq(L.priceOf('t_mle', 'b').p, 2.99, 'zła cena: nowa oferta w innej cenie znowu się liczy');
  L.S.prices.t_mle.b.promo = 1.5; L.setTable('hh_bad_offers', [{ product_id: 't_mle', store: 'b', price: 1.5, until: L.addDays(t0, -1) }]);
  eq(L.priceOf('t_mle', 'b').p, 1.5, 'zła cena: oznaczenie wygasa');
  Object.assign(L.S, { receipts: keep.r, receipt_items: keep.i, list_items: keep.l, products: keep.p, prices: keep.pr, bad: keep.b, hhp: keep.h });
}

// ---------- skrót „Do Domownika”: rozpoznanie pliku i klucza ----------
{
  const P = await import('../supabase/functions/paragon/plik.mjs');
  eq(P.sniff(new TextEncoder().encode('%PDF-1.7 ...'))?.kind, 'pdf', 'skrót: PDF po pierwszych bajtach');
  eq(P.sniff(Uint8Array.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]))?.mime, 'image/heic', 'skrót: zdjęcie HEIC z iPhone’a');
  eq(P.sniff(new TextEncoder().encode('<html><script>')), null, 'skrót: HTML odrzucony');
  eq(P.tokenOk('dmk_' + 'ab'.repeat(24)) && !P.tokenOk('dmk_x') && !P.tokenOk("dmk_' or 1=1"), true, 'skrót: format klucza');
  eq(await P.sha256hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad', 'skrót: skrót SHA-256 klucza');
}

// ---------- miary kuchenne: odmiana, ułamki, przeliczenie na produkt ----------
{
  eq(L.fmtAmt(1.6667, 'szklanka'), '1 i 2/3 szklanki', 'miary: 1 i 2/3 szklanki');
  eq(L.fmtAmt(0.5, 'szklanka') + ' · ' + L.fmtAmt(3, 'łyżeczka') + ' · ' + L.fmtAmt(5, 'łyżeczka') + ' · ' + L.fmtAmt(1, 'łyżka'), '1/2 szklanki · 3 łyżeczki · 5 łyżeczek · 1 łyżka', 'miary: odmiana i ułamki');
  eq(L.fmtAmt(2, 'ząbek') + ' · ' + L.fmtAmt(1.5, 'ząbek'), '2 ząbki · 1 i 1/2 ząbka', 'miary: ząbki czosnku');
  eq(L.factor('szklanka', { unit: 'l' }), 0.25, 'miary: szklanka płynu = 0,25 l');
  eq(L.factor('szklanka', { unit: 'kg', conv: { szklanka: 0.16 } }), 0.16, 'miary: szklanka mąki z przelicznika produktu');
  eq(L.factor('szklanka', { unit: 'kg' }), null, 'miary: bez przelicznika produktu sypkiego – brak (walidator to wyłapie)');
}

// ---------- paragon: opusty i rabaty w różnych układach (tekst syntetyczny) ----------
{
  const r = R.parseReceipt(['SKLEP', 'Mandarynki luz C 1,234 x6,99 8,63', 'Opust -2,47', '6,16', 'Papier toaletowy C 1 x14,99 14,99', 'Opust', '-5,00', '9,99',
    'Makaron udon C 2 x5,99 11,98', '-3,00', 'Mleko C 1 x3,49 3,49', 'SUMA PLN 28,62'].join('\n'), '2026-12-07');
  eq(r.items.map(i => i.total).join(' '), '6.16 9.99 8.98 3.49', 'paragon: opust w linii, w następnej linii i sama ujemna kwota');
  eq(r.items[1].discount, 5, 'paragon: rabat zapisany przy pozycji');
  eq(Math.round(r.items.reduce((a, i) => a + i.total, 0) * 100) / 100, r.total, 'paragon: suma pozycji po rabatach = kwota do zapłaty');
}

// ---------- paragon: podsumowanie opustów, cena po rabacie sklejona z następną pozycją (tekst syntetyczny) ----------
{
  const r = R.parseReceipt(['PARAGON FISKALNY', 'Nazwa PTU Ilość Cena Wartość', 'Jogurt naturalny C 2x 1,50 3,00', 'Kawa mielona 250g C 1x 19,99 19,99', 'Opust -6,00', '13,99',
    'Ryż basmati 1kg C 1x 7,49 7,49', 'Opust', '-2,00', '5,49 Szampon ziołowy A 1x 9,99 9,99', 'Ręcznik papierowy A 2x 8,00 16,00', 'Opust -4,00', '12,00',
    'OPUSTY ŁĄCZNIE: -12,00', 'Sprzedaż opodatkowana A 21,99', 'Suma PTU 3,00', 'Suma PLN 44,47', 'Udzielono łącznie rabatów: 12,00'].join('\n'), '2026-12-07');
  eq(r.total, 44.47, 'paragon: kwota z „Suma PLN”, nie z „OPUSTY ŁĄCZNIE”');
  eq(r.items.map(i => i.name.split(' ')[0] + ' ' + i.total).join(', '), 'Jogurt 3, Kawa 13.99, Ryż 5.49, Szampon 9.99, Ręcznik 12', 'paragon: podsumowanie opustów nie zmienia ostatniej pozycji, sklejona linia nie gubi pozycji');
  eq(Math.round(r.items.reduce((a, i) => a + i.total, 0) * 100) / 100, r.total, 'paragon: suma pozycji = kwota');
}

// ---------- paragon: OCR bez przecinków w kwotach (tekst syntetyczny) ----------
{
  eq(R.fixOcrLine('Herbata czarna c 2x 459 918'), 'Herbata czarna c 2 x 4,59 9,18', 'OCR: brakujące przecinki w cenie i wartości');
  eq(R.fixOcrLine('Banany luz C 0,850x — 5,99 5,09'), 'Banany luz C 0,850 x 5,99 5,09', 'OCR: kreska między ilością a ceną');
  eq(R.fixOcrLine('Sok jabłkowy 2x 450 1234'), 'Sok jabłkowy 2x 450 1234', 'OCR: bez poprawki, gdy ilość × cena ≠ wartość');
  const r = R.parseReceipt(['Herbata czarna c 2x 459 918', 'Opust -1.18', '800', 'Kasza gryczana c 1x 399 3,99', 'Suma PLN 11,99'].join('\n'), '2026-12-07');
  eq(r.items.map(i => i.total).join(' '), '8 3.99', 'OCR: pozycje z kwotami bez przecinków i rabatem');
}

// ---------- paragon: rabat bez przecinka i cena po rabacie jako kontrola (tekst syntetyczny) ----------
{
  const r = R.parseReceipt(['Ciastka owsiane c 1x 459 4,59', 'Opust -099', '3.60', 'Sok pomarańczowy c 1x 2399 2399', 'Opust', '-5.50', '18.49',
    'Woda gazowana c 1x 199 1,99', 'Opust -0,50', '1,49', 'Herbatniki c 1x 349 3,49', 'Opust ?,??', '2,49', 'OPUSTY ŁĄCZNIE: -8.99', 'Suma PLN 26,07'].join('\n'), '2026-12-07');
  eq(r.items.map(i => i.total).join(' '), '3.6 18.49 1.49 2.49', 'paragon: „Opust -099”, nieczytelny opust poprawiony ceną po rabacie');
  eq(Math.round(r.items.reduce((a, i) => a + i.total, 0) * 100) / 100, r.total, 'paragon: suma po poprawkach = kwota');
}

if (fails) { console.log(fails, 'błędów'); process.exit(1); } else console.log('Wszystkie testy przeszły.');

