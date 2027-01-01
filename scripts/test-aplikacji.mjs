// Testy aplikacji w Chromium: dwa „telefony”, atrapa Supabase (scripts/atrapa-supabase.mjs), polityka CSP,
// praca bez sieci, zaproszenia, zmiana klucza, eksport, paragony (pdf.js i OCR z web/vendor/).
//   npx playwright install chromium && npm run test:aplikacja
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startServer, handle, routeRealtime, M, SUPA, served, rowsOf, newHouse, newInvite, houseOf, wsLog, inboxDrop } from './atrapa-supabase.mjs';

let fails = 0;
const ok = (c, m) => { if (c) console.log('✓', m); else { fails++; console.log('✗', m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 8000, step = 100) { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch { } await sleep(step); } return null; }

const { server, app: APP } = await startServer();
const browser = await chromium.launch();
const problems = [];
async function phone(name) {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 860 }, locale: 'pl-PL', timezoneId: 'Europe/Warsaw', acceptDownloads: true });
  await ctx.route(SUPA + '/**', handle);
  await routeRealtime(ctx);
  await ctx.addInitScript(() => { // „Ostatnie zmiany”: stała data i własna lista wpisów, niezależne od bieżących zmian w aplikacji
    window.__newsNow = Date.parse('2026-12-06T18:00');
    window.__changes = [{ d: '2026-12-06T13:40', ic: 'chat', t: 'Zgłoś uwagę lub błąd', x: 'Wpis testowy.', go: '@feedback' },
      { d: '2026-12-06T09:00', ic: 'home', t: 'Witaj w Domowniku', x: 'Wpis testowy.', go: 'dzis' },
      { d: '2026-12-06T08:59', ic: 'cal', t: 'Plan obiadów', x: 'Wpis testowy.', go: 'plan' }];
  });
  await ctx.addInitScript(() => document.addEventListener('securitypolicyviolation', e => console.error('CSP-NARUSZENIE ' + e.violatedDirective + ' ' + e.blockedURI)));
  const page = await ctx.newPage();
  page.on('console', m => { const t = m.text(); if (m.type() === 'error' || t.includes('CSP')) problems.push(`[${name}] ${m.type()}: ${t}`); });
  page.on('pageerror', e => problems.push(`[${name}] BŁĄD STRONY: ${e.message}`));
  return { ctx, page, name };
}
const toastText = page => page.locator('#toast').textContent();

try {
  /* 1. Telefon A: nowy dom */
  const A = await phone('A');
  await A.page.goto(APP);
  await A.page.locator('#welcome').waitFor();
  ok(await A.page.locator('#w-known').isHidden(), 'A: bez znanych domów lista jest ukryta');
  await A.page.fill('#w-member', 'Ania');
  await A.page.fill('#w-house', 'Dom testowy');
  await A.page.click('#c-btn');
  await A.page.locator('#app').waitFor();
  const keyA = await until(() => new URL(A.page.url()).searchParams.get('dom'));
  ok(/^[0-9a-f]{64}$/.test(keyA || ''), 'A: klucz domu w adresie (?dom=)');
  ok(M.members.has(keyA) && !M.houses.has(keyA), 'A: telefon ma własny klucz domownika (nie wspólny klucz domu)');
  ok(await A.page.locator('#v-dzis').isVisible() && (await A.page.locator('#d-hello').textContent()).includes('Ania'), 'A: start na ekranie Dziś');
  ok(await A.page.locator('#sheet').isHidden(), 'A: nowy użytkownik nie widzi komunikatu o zmianach');
  // dotychczasowy użytkownik po aktualizacji: komunikat raz, z przejściem do nowości
  await A.page.evaluate(() => localStorage.setItem('onz_newsSeen', '0'));
  await A.page.reload(); await A.page.locator('#app').waitFor();
  ok(await until(async () => (await A.page.locator('#sheet-in').textContent().catch(() => '')).includes('Witaj w Domowniku')), 'A: komunikat „Co nowego” po aktualizacji');
  await A.page.click('[data-act="news-go"][data-k="plan"]');
  ok(await until(() => A.page.locator('#v-plan').isVisible()), 'A: z komunikatu do planu obiadów');
  await A.page.click('#dock .kseg [data-k="przepisy"]');
  await A.page.reload(); await A.page.locator('#app').waitFor(); await sleep(800);
  ok(await A.page.locator('#sheet').isHidden(), 'A: komunikat pokazany tylko raz');
  // użytkownik, który widział start Domownika: komunikat tylko z późniejszymi zmianami
  await A.page.evaluate(() => localStorage.setItem('onz_newsSeen', JSON.stringify('2026-12-06T12:00')));
  await A.page.reload(); await A.page.locator('#app').waitFor();
  ok(await until(async () => { const t = await A.page.locator('#sheet-in').textContent().catch(() => ''); return t.includes('Co nowego') && t.includes('Zgłoś uwagę') && !t.includes('Plan obiadów'); }), 'A: „Co nowego” tylko ze zmianami od ostatniej wizyty');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  await A.page.click('button.tab[data-tab="wiecej"]');
  await A.page.click('[data-act="news"]');
  ok(await until(async () => { const t = await A.page.locator('#sheet-in').textContent(); return t.includes('Ostatnie zmiany') && t.includes('Plan obiadów') && t.includes('Zgłoś uwagę'); }), 'A: Więcej → Ostatnie zmiany z całego tygodnia');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  await A.page.click('button.tab[data-tab="dzis"]');
  await A.page.click('button.tab[data-tab="kuchnia"]');
  ok(await until(() => A.page.locator('.card[data-act="open"]').count().then(n => n >= 24)), 'A: przepisy wczytane z bazy (pierwsza partia)');
  await A.page.evaluate(() => document.getElementById('rmore')?.scrollIntoView());
  ok(await until(() => A.page.locator('.card[data-act="open"]').count().then(n => n > 24)), 'A: kolejne przepisy dochodzą przy przewijaniu');
  await A.page.evaluate(() => window.scrollTo(0, 0));
  ok(await A.page.locator('.deal').count() >= 1, 'A: baner promocji');
  const fam = await A.page.evaluate(() => getComputedStyle(document.body).fontFamily);
  ok(fam.includes('Plus Jakarta Sans'), 'A: font z vendor/ ustawiony');
  ok(await A.page.evaluate(() => document.fonts.check('16px "Plus Jakarta Sans"')), 'A: font wczytany z vendor/');

  /* 2. Lista zakupów */
  await A.page.locator('.card[data-act="open"]').first().click();
  await A.page.locator('[data-act="to-list"]').click();
  ok(await until(() => rowsOf('list_items', keyA).length > 0), 'A: składniki trafiły do bazy');
  const li = rowsOf('list_items', keyA);
  ok(li.every(r => /^[0-9a-f-]{36}$/.test(r.id)), 'A: wiersze listy mają identyfikatory z telefonu');
  const ins = M.log.find(l => l.method === 'POST' && l.path.endsWith('/list_items'));
  ok(/ignore-duplicates/.test(ins?.prefer || ''), 'A: wstawianie bez dublowania (ignore-duplicates)');
  ok(await until(() => A.page.locator('#lbadge').isVisible()), 'A: licznik na zakładce Lista');
  await A.page.click('button.tab[data-tab="lista"]');
  await A.page.locator('#llist .item').first().waitFor();

  /* 3. Telefon B dołącza z zaproszenia (#dom=) */
  const B = await phone('B');
  await B.page.goto(APP + '#dom=' + newInvite(keyA));
  await B.page.locator('#f-join').waitFor({ state: 'visible' });
  ok((await B.page.locator('#j-title').textContent()).includes('Dom testowy'), 'B: zaproszenie pokazuje nazwę domu');
  await B.page.fill('#w-member', 'Bartek');
  await B.page.click('#j-btn');
  await B.page.locator('#app').waitFor();
  ok(!B.page.url().includes('#dom='), 'B: zaproszenie usunięte z adresu po wejściu');
  await B.page.click('button.tab[data-tab="lista"]');
  ok(await until(() => B.page.locator('#llist .item').count().then(n => n > 0)), 'B: widzi listę domu');

  /* 4. Synchronizacja przez kanał domu: B odhacza, A widzi */
  const pid = await B.page.locator('#llist [data-act="tick"]').first().getAttribute('data-pid');
  await B.page.locator(`#llist [data-act="tick"][data-pid="${pid}"]`).click();
  ok(await until(() => rowsOf('list_items', keyA).filter(r => r.product_id === pid).every(r => r.done)), 'B: odhaczenie zapisane w bazie');
  ok(await until(() => wsLog.some(m => m.event === 'zmiana' && (m.payload?.t || []).includes('list_items'))), 'B: sygnał na kanale domu z nazwą tabeli');
  ok(await until(() => A.page.locator(`#llist [data-act="tick"][data-pid="${pid}"].on`).count().then(n => n > 0), 6000), 'A: widzi odhaczenie bez odświeżania');

  ok(await until(async () => await B.page.locator(`#llist .grp:not(.bought) [data-act="tick"][data-pid="${pid}"]`).count() === 0), 'B: odhaczona pozycja znika z listy');
  ok((await B.page.locator('#llist .bought .grp-h').textContent()).includes('Kupione (1)') && await B.page.locator('#llist .bought .item').first().isHidden(), 'B: jest w zwiniętej sekcji „Kupione”');
  ok(await until(async () => await A.page.locator(`#llist .grp:not(.bought) [data-act="tick"][data-pid="${pid}"]`).count() === 0), 'A: znika też na drugim telefonie');
  { // pomyłka: „Cofnij” w dymku, potem przywrócenie z sekcji „Kupione”
    const p3 = await B.page.locator('#llist .grp:not(.bought) [data-act="tick"]').first().getAttribute('data-pid'), done3 = () => rowsOf('list_items', keyA).filter(r => r.product_id === p3).every(r => r.done);
    await B.page.locator(`#llist .grp:not(.bought) [data-act="tick"][data-pid="${p3}"]`).click();
    ok(await until(done3), 'B: kolejna rzecz odhaczona');
    await B.page.click('#toast [data-act="undo"]');
    ok(await until(async () => !done3() && await B.page.locator(`#llist .grp:not(.bought) [data-act="tick"][data-pid="${p3}"]:not(.on)`).count() === 1), 'B: „Cofnij” przywraca pozycję na listę');
    await B.page.locator(`#llist .grp:not(.bought) [data-act="tick"][data-pid="${p3}"]`).click();
    await until(async () => await B.page.locator(`#llist .bought [data-act="tick"][data-pid="${p3}"]`).count() === 1);
    await B.page.click('#llist [data-act="bought-toggle"]');
    await B.page.locator(`#llist .bought [data-act="tick"][data-pid="${p3}"]`).click();
    ok(await until(async () => !done3() && await B.page.locator(`#llist .grp:not(.bought) [data-act="tick"][data-pid="${p3}"]`).count() === 1), 'B: przywrócenie z sekcji „Kupione”');
    await B.page.click('#llist [data-act="bought-toggle"]');
  }

  /* 5. Bez sieci: zapis czeka w telefonie, po powrocie sieci trafia do bazy */
  const pid2 = await B.page.locator('#llist [data-act="tick"]:not(.on)').first().getAttribute('data-pid');
  M.down = true; await B.ctx.setOffline(true);
  await B.page.locator(`#llist [data-act="tick"][data-pid="${pid2}"]`).click();
  ok(await B.page.locator(`#llist [data-act="tick"][data-pid="${pid2}"].on`).count() > 0, 'B (offline): odhaczenie widać od razu');
  ok(await until(() => B.page.locator('#offline').isVisible()), 'B (offline): baner braku połączenia');
  ok(await until(async () => (await B.page.locator('#offline').textContent()).includes('zapiszę')), 'B (offline): baner mówi o zmianach czekających w telefonie');
  await B.page.reload(); // aplikacja z pamięci (service worker + IndexedDB)
  await B.page.locator('#app').waitFor();
  await B.page.click('button.tab[data-tab="lista"]');
  ok(await until(() => B.page.locator(`#llist [data-act="tick"][data-pid="${pid2}"].on`).count().then(n => n > 0)), 'B (offline, po ponownym otwarciu): zmiana nadal widoczna');
  ok(!rowsOf('list_items', keyA).filter(r => r.product_id === pid2).every(r => r.done), 'B (offline): baza jeszcze bez zmiany');
  M.down = false; await B.ctx.setOffline(false);
  ok(await until(() => rowsOf('list_items', keyA).filter(r => r.product_id === pid2).every(r => r.done)), 'B (po powrocie sieci): zmiana wysłana do bazy');
  ok(await until(() => B.page.locator('#offline').isHidden()), 'B: baner zniknął');

  /* 6. Service worker: klucz domu nie trafia do serwera strony */
  const before = served.length;
  await A.page.reload(); await A.page.locator('#app').waitFor();
  const after = served.slice(before);
  ok(after.length > 0 && !after.some(u => u.includes('dom=')), `A: po instalacji service workera serwer nie widzi ?dom= (${after.filter(u => u.endsWith('/')).join(', ')})`);

  /* 7. Link do innego domu: pytanie zamiast cichego przełączenia */
  const other = newHouse('Obcy dom');
  await A.page.goto(APP + '#dom=' + other.key);
  await A.page.locator('#w-switch').waitFor({ state: 'visible' });
  ok((await A.page.locator('#w-switch').textContent()).includes('Obcy dom'), 'A: pytanie o przełączenie na inny dom');
  await A.page.click('[data-act="stay-house"]');
  await A.page.locator('#app').waitFor();
  ok(new URL(A.page.url()).searchParams.get('dom') === keyA, 'A: „Zostań” – dalej własny dom');
  await A.page.goto(APP + '#dom=' + other.key);
  await A.page.click('[data-act="switch-house"]');
  await until(() => { const k = new URL(A.page.url()).searchParams.get('dom'); return k && k !== keyA && houseOf(k)?.name === 'Obcy dom'; });
  await A.page.locator('#app').waitFor();
  await A.page.click('#who');
  ok(await A.page.locator('[data-act="open-known"]').count() === 1, 'A: poprzedni dom na liście znanych domów');
  await A.page.click('[data-act="open-known"]');
  await until(() => new URL(A.page.url()).searchParams.get('dom') === keyA);
  await A.page.locator('#app').waitFor();
  ok(new URL(A.page.url()).searchParams.get('dom') === keyA, 'A: powrót do własnego domu jednym stuknięciem');

  /* 7b. Ikona na ekranie z dawnym kluczem w adresie (?dom=): bez komunikatu, zostaje własny dom */
  await A.page.goto(APP + '?dom=' + 'ab'.repeat(32) + '#przepisy');
  await A.page.locator('#app').waitFor();
  await sleep(800);
  ok(new URL(A.page.url()).searchParams.get('dom') === keyA && !(await A.page.locator('#toast').isVisible()), 'A: dawny klucz w adresie ikony – bez komunikatu, własny dom');

  /* 8. Prośby o przepisy: statusy i limit z bazy */
  await A.page.click('button.tab[data-tab="kuchnia"]');
  await A.page.click('#v-przepisy [data-act="ask"]');
  for (const q of ['burrito', 'tikka masala', 'leczo', 'bigos']) {
    await A.page.fill('#ask-q', q); await A.page.click('[type="submit"][form="f-ask"]');
    await sleep(900);
  }
  ok(rowsOf('recipe_requests', keyA).length === 3, 'A: 3 prośby zapisane, 4. odrzucona przez limit');
  ok((await toastText(A.page)).includes('najwyżej 3'), 'A: komunikat limitu z bazy (P0001) pokazany');
  const reqIns = M.log.filter(l => l.path.endsWith('/recipe_requests') && l.method === 'POST');
  ok(reqIns.every(l => Object.keys(Array.isArray(l.body) ? l.body[0] : l.body).every(k => ['query', 'member'].includes(k))), 'A: prośba wysyła tylko query i member');
  M.rows.recipe_requests.find(r => r.query === 'burrito').status = 'w_trakcie';
  M.rows.recipe_requests.find(r => r.query === 'leczo').status = 'blad';
  M.rows.recipe_requests.find(r => r.query === 'leczo').note = 'Nie znalazłem sprawdzonego przepisu.';
  M.hhv.set(houseOf(keyA).id + '|recipe_requests', new Date().toISOString());
  await A.page.click('[data-act="close"]').catch(() => { });
  await A.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await sleep(800);
  await A.page.click('#v-przepisy [data-act="ask"]');
  const sheet = await A.page.locator('#sheet-in').textContent();
  ok(sheet.includes('Claude szuka') && sheet.includes('nie udało się') && sheet.includes('Nie znalazłem'), 'A: statusy w_trakcie/blad i powód pokazane');
  await A.page.click('[data-act="req-retry"]');
  ok(await until(() => M.rows.recipe_requests.filter(r => r.query === 'leczo').length === 2 && M.rows.recipe_requests.some(r => r.query === 'leczo' && r.status === 'czeka')), 'A: „Spróbuj ponownie” wysyła prośbę jeszcze raz');
  ok(await until(async () => !(await A.page.locator('[data-act="req-retry"]').count())), 'A: bez drugiego ponowienia, gdy prośba już czeka');
  await A.page.click('[data-act="close"]');

  /* 8b. Filtry przepisów: rodzaj posiłku i typ obiadu z list rozwijanych */
  ok(await A.page.locator('#r-meal').isVisible() && await A.page.locator('#r-cat').isVisible(), 'A: listy rozwijane posiłku i typu obiadu');
  await A.page.selectOption('#r-cat', 'zupy');
  ok(await until(async () => { const tapes = await A.page.locator('#rlist .card .tape').allTextContents(); return tapes.length > 0 && tapes.every(x => x.startsWith('Zupy')); }), 'A: typ obiadu „Zupy” filtruje przepisy');
  await A.page.selectOption('#r-cat', 'all');
  /* 8c. Ciasto: bez porcjowania, miary z oryginału (szklanki, łyżeczki) */
  await A.page.selectOption('#r-meal', 'deser');
  ok(await until(async () => (await A.page.locator('#rlist .card .tape').allTextContents()).every(x => x.startsWith('Deser')) && !(await A.page.locator('#r-cat').count())), 'A: posiłek „Desery i ciasta” bez wyboru typu obiadu');
  await A.page.locator('#rlist .card[data-act="open"][data-id="ciasto-maslankowe-z-owocami-i-kruszonka"]').click();
  ok(await until(async () => (await A.page.locator('#sheet-in').textContent()).includes('Przepis na 12 kawałków')), 'A: ciasto bez wyboru porcji');
  ok(!(await A.page.locator('#rd-n').count()), 'A: brak licznika porcji przy cieście');
  const cake = await A.page.locator('#sheet-in .ing').textContent();
  ok(cake.includes('4 szklanki') && cake.includes('1 i 2/3 szklanki') && cake.includes('3 łyżeczki'), 'A: składniki ciasta w szklankach i łyżeczkach');
  ok((await A.page.locator('[data-act="to-list"]').textContent()).includes('Dodaj składniki do listy'), 'A: dodawanie całego przepisu do listy');
  await A.page.click('[data-act="close"]');
  await A.page.selectOption('#r-meal', 'all');
  /* 8d. Przepis ze strony: składniki „jak w oryginale” obok przeliczonych na porcje */
  await A.page.fill('#q', 'podudzia duszone na pieczarkach');
  ok(await until(() => A.page.locator('#rlist .card[data-act="open"][data-id="podudzia-duszone-na-pieczarkach-smietana"]').count().then(n => n === 1)), 'A: wyszukany przepis ze strony');
  await A.page.click('#rlist .card[data-act="open"][data-id="podudzia-duszone-na-pieczarkach-smietana"]');
  ok(await until(() => A.page.locator('[data-act="ing-mode"][data-k="orig"]').isVisible()), 'A: przełącznik „Jak w oryginale” przy przepisie ze strony');
  await A.page.click('[data-act="ing-mode"][data-k="orig"]');
  ok(await until(async () => { const t = await A.page.locator('#sheet-in .ing').textContent(); return t.includes('1 kg podudzi z kurczaka') && t.includes('250 g śmietany 18%'); }) && (await A.page.locator('#rd-dyn').textContent()).includes('3–4 osoby'), 'A: składniki jak w oryginale (bez przeliczania na porcje)');
  ok((await A.page.locator('#sheet-in .ing').textContent()).includes('→ '), 'A: linijki oryginału dopasowane do produktów');
  ok((await A.page.locator('[data-act="to-list"]').textContent()).includes('z oryginału'), 'A: przycisk dodaje składniki z oryginału');
  await A.page.click('[data-act="ing-mode"][data-k=""]');
  ok(await until(async () => !(await A.page.locator('#sheet-in .ing').textContent()).includes('1 kg podudzi')), 'A: powrót do ilości na wybrane porcje');
  ok(!(await A.page.locator('[data-act="to-list"]').textContent()).includes('z oryginału'), 'A: przycisk znów dodaje wybrane porcje');
  await A.page.click('[data-act="ing-mode"][data-k="orig"]');
  await A.page.click('[data-act="to-list"]');
  const podudzia = () => rowsOf('list_items', keyA).filter(r => r.recipe_id === 'podudzia-duszone-na-pieczarkach-smietana');
  ok(await until(() => podudzia().length > 0) && Math.abs(podudzia().find(r => r.product_id === 'podudzia').qty - 1) < 0.01
    && Math.abs(podudzia().find(r => r.product_id === 'pieczarki').qty - 0.4) < 0.01, 'A: na listę trafiają ilości z oryginału (1 kg podudzi, 400 g pieczarek)');
  await A.page.evaluate(() => localStorage.removeItem('onz_ingOrig'));
  await A.page.fill('#q', '');

  /* 8e. Własny przepis wpisany ręcznie */
  await A.page.click('#fab');
  ok(await until(() => A.page.locator('#f-own').isVisible()), 'A: przycisk + w przepisach otwiera własny przepis');
  await A.page.fill('#own-name', 'Kurczak babci');
  await A.page.fill('#own-base', '4');
  await A.page.fill('#own-ing', '500 g piersi z kurczaka\n2 ząbki czosnku\n200 ml śmietanki 30%\nsól, pieprz\nszczypta miłości');
  ok(await until(async () => { const t = await A.page.locator('#own-prev').textContent(); return t.includes('Filet z piersi kurczaka') && t.includes('nie rozpoznano') && t.includes('4 z 5'); }), 'A: podgląd rozpoznanych składników');
  await A.page.fill('#own-steps', 'Pokrój kurczaka.\nDuś ze śmietanką.');
  await A.page.click('[type="submit"][form="f-own"]');
  const own = () => rowsOf('hh_own_recipes', keyA)[0];
  ok(await until(() => !!own()) && own().ingredients.some(i => i.pid === 'kurczak_filet' && i.amt === 500 && i.unit === 'g') && own().orig.items.length === 5 && own().steps.length === 2 && own().base === 4, 'A: własny przepis zapisany w bazie (składniki, kroki, porcje)');
  ok(await until(async () => (await A.page.locator('#sheet-in').textContent()).includes('Wasz przepis') && (await A.page.locator('#sheet-in .ing').textContent()).includes('szczypta miłości')), 'A: własny przepis otwiera się z linijkami jak wpisano');
  await A.page.click('[data-act="to-list"]');
  ok(await until(() => rowsOf('list_items', keyA).some(r => r.recipe_id === own().id && r.product_id === 'kurczak_filet' && Math.abs(r.qty - 0.5) < 0.001)), 'A: składniki własnego przepisu na liście zakupów');
  await A.page.click('.view:not([hidden]) [data-act="filter"][data-k="own"]');
  ok(await until(() => A.page.locator('#rlist .card[data-act="open"]').count().then(n => n === 1)), 'A: filtr „Wasze przepisy”');
  await A.page.click('#rlist .card[data-act="open"]');
  await A.page.click('[data-act="own-edit"]');
  await A.page.fill('#own-name', 'Kurczak babci Heli');
  await A.page.click('[type="submit"][form="f-own"]');
  ok(await until(() => own()?.name === 'Kurczak babci Heli'), 'A: edycja własnego przepisu');
  await A.page.click('[data-act="ask-del"]'); await A.page.click('[data-act="del-recipe"]');
  ok(await until(() => !own()), 'A: usunięcie własnego przepisu');
  await A.page.click('.view:not([hidden]) [data-act="filter"][data-k="all"]');

  /* 9. Eksport danych domu */
  await A.page.click('#who');
  const [dl] = await Promise.all([A.page.waitForEvent('download'), A.page.click('[data-act="export"]')]);
  const data = JSON.parse(await readFile(await dl.path(), 'utf8'));
  ok(data.dom === 'Dom testowy' && data.tabele.list_items.length === rowsOf('list_items', keyA).length && data.tabele.recipe_requests.length === 4, 'A: eksport JSON z danymi domu');

  /* 10. Usunięcie domu, gdy funkcji jeszcze nie ma w bazie */
  await A.page.click('[data-act="ask-delete"]');
  await A.page.click('[data-act="delete-house"]');
  ok(await until(async () => (await toastText(A.page)).includes('nie jest jeszcze włączone')), 'A: łagodny komunikat bez funkcji delete_household');
  ok(new URL(A.page.url()).searchParams.get('dom') === keyA, 'A: dom nie został opuszczony');

  /* 11. Domownicy: lista i usunięcie – B od razu traci dostęp */
  const memText = await A.page.locator('#sheet-in').textContent();
  ok(memText.includes('Bartek') && memText.includes('Ty'), 'A: lista domowników z Bartkiem i oznaczeniem „Ty”');
  const keyB = new URL(B.page.url()).searchParams.get('dom');
  ok(M.members.has(keyB) && keyB !== keyA, 'B: własny klucz telefonu');
  ok(await until(() => A.page.evaluate(() => { const b = document.querySelector('[data-act="mem-ask"]'); b?.click(); return !!b; })), 'A: przycisk usunięcia domownika');
  ok(await until(() => A.page.evaluate(() => { const b = document.querySelector('[data-act="mem-rm"]'); b?.click(); return !!b; })), 'A: potwierdzenie usunięcia');
  ok(await until(() => !M.members.has(keyB)), 'A: Bartek usunięty z domu');
  ok(M.members.has(keyA) && rowsOf('list_items', keyA).length > 0, 'A: pozostali domownicy działają bez zmian');
  ok(await until(() => B.page.locator('#lost').isVisible(), 8000), 'B: komunikat o utracie dostępu');

  /* 11b. Zadania domowe: gotowa lista, odhaczenie zadania powtarzalnego przesuwa termin i zapisuje historię */
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  await A.page.click('button.tab[data-tab="zadania"]');
  await A.page.click('[data-act="tpl"][data-i="1"]');
  ok(await until(() => rowsOf('hh_tasks', keyA).length === 4 && rowsOf('hh_task_lists', keyA).length === 1), 'A: lista „Rachunki” z 4 zadaniami');
  await A.page.click('[data-act="tfilter"][data-k="wszystkie"]');
  const czynsz = () => rowsOf('hh_tasks', keyA).find(t => t.title === 'Czynsz');
  const due0 = czynsz().due;
  await A.page.locator('.task', { hasText: 'Czynsz' }).locator('[data-act="task-tick"]').click();
  ok(await until(() => czynsz().due > due0 && rowsOf('hh_task_log', keyA).length === 1), 'A: odhaczony czynsz przesunięty na następny miesiąc, wpis w historii');

  /* 11b2. Listy zadań: kafelek listy → widok listy → „‹ Wszystkie listy” i ponowne stuknięcie zakładki wracają do kafelków */
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  await A.page.click('button.tab[data-tab="zadania"]');
  await A.page.locator('.tlcard', { hasText: 'Rachunki' }).click();
  ok(await until(async () => (await A.page.locator('#t-h1').textContent().catch(() => '')) === 'Rachunki' && !(await A.page.locator('.tlcard').count())), 'A: lista „Rachunki” otwarta z kafelka');
  ok(await A.page.locator('#v-zadania .vh #t-back').isVisible() && await A.page.locator('#t-edit').isVisible(), 'A: otwarta lista ma powrót i Edytuj w nagłówku ekranu');
  await A.page.click('#t-back');
  ok(await until(async () => (await A.page.locator('.tlcard').count()) >= 2) && await A.page.locator('#t-back').isHidden() && (await A.page.locator('#t-h1').textContent()) === 'Zadania', 'A: „‹ Listy” wraca do kafelków list');
  await A.page.locator('.tlcard', { hasText: 'Rachunki' }).click();
  await A.page.click('button.tab[data-tab="zadania"]');
  ok(await until(async () => (await A.page.locator('.tlcard').count()) >= 2), 'A: ponowne stuknięcie zakładki Zadania wraca do list');

  { // obsługa jednym kciukiem: pole i zamykanie na dole, przeciągnięcie w dół i gest „wstecz” zamykają okno
    const P = A.page, closed = () => P.locator('#sheet').isHidden(), open = async () => { await P.locator('#fab').click(); await P.locator('#manual').waitFor(); await sleep(300); };
    const drag = (sel, dy) => P.evaluate(async ([sel, dy]) => {
      const t = document.querySelector(sel), r = t.getBoundingClientRect(), x = r.left + 30, y = r.top + 12, ev = (type, yy) => { const o = new Touch({ identifier: 1, target: t, clientX: x, clientY: yy }); t.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [o], changedTouches: [o] })); };
      ev('touchstart', y); for (let i = 1; i <= 8; i++) { ev('touchmove', y + dy * i / 8); await new Promise(r => setTimeout(r, 25)); } ev('touchend', y + dy);
    }, [sel, dy]);
    await P.click('button.tab[data-tab="lista"]'); await open();
    const H = P.viewportSize().height, y = async s => (await P.locator(s).boundingBox()).y;
    ok(await y('#manual') > H * .8 && await y('#sheet [data-act="close"]') > H * .8 && await P.locator('#sheet [data-act="close"]').count() === 1, 'A: pole i zamykanie na dole okna');
    await P.fill('#manual', 'ser'); await until(async () => await P.locator('#sugg .sg').count() > 1);
    ok(await y('#sugg .sg >> nth=0') > await y('#sugg .sg >> nth=1'), 'A: najlepsza podpowiedź najbliżej pola');
    await drag('#sheet .sheet-head', 30); await sleep(300); ok(!await closed(), 'A: lekkie przesunięcie nie zamyka okna');
    await drag('#sheet .sheet-head', 200); ok(await until(closed), 'A: przeciągnięcie w dół zamyka okno');
    await sleep(600); ok(await P.evaluate(() => !history.state?.sheet && location.hash === '#lista'), 'A: po zamknięciu historia wraca na miejsce');
    await open(); await P.goBack(); ok(await until(closed) && await P.evaluate(() => location.hash === '#lista') && await P.locator('#v-lista').isVisible(), 'A: „wstecz” zamyka okno i zostaje na liście');
    await open(); await P.click('#sheet [data-act="close"]'); await P.click('button.tab[data-tab="przepisy"],button.tab[data-tab="kuchnia"]'); await sleep(700);
    ok(await P.evaluate(() => location.hash === '#przepisy'), 'A: szybka zmiana zakładki po zamknięciu okna zostaje');
    await P.click('#dock [data-act="dock-find"]'); ok(await P.evaluate(() => document.activeElement?.id === 'q'), 'A: lupa przy menu otwiera wyszukiwanie przepisów');
    await P.locator('.card[data-act="open"]').first().click(); ok(await y('#sheet [data-act="to-list"]') > H * .8, 'A: „Dodaj do listy” w przepisie na dole okna');
    await P.click('#sheet [data-act="close"]'); await sleep(600);
  }
  { // zapasy: napis o promocji jest czytelny (kiedyś dziedziczył tło kafelka promocji z przepisów)
    const P = A.page, hh = houseOf(keyA).id, id = crypto.randomUUID(), at = () => new Date(Date.now() + 2000).toISOString();
    M.rows.hh_stock.push({ id, household_id: hh, product_id: 'kurczak_filet', name: 'Filet testowy', low: false, position: 0, created_at: at(), updated_at: at() });
    M.hhv.set(hh + '|hh_stock', at()); await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await P.click('button.tab[data-tab="wiecej"]'); await P.locator('#v-wiecej [data-k="zapasy"]').first().click();
    const row = P.locator('#stlist .stk', { hasText: 'Filet testowy' }).locator('small span');
    ok(await until(async () => await row.count() === 1) && await row.evaluate(e => getComputedStyle(e).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(e).display === 'inline'), 'A: promocja w zapasach to zwykły, czytelny napis');
    ok(await P.evaluate(() => /promocja Biedronka 14,39 zł/.test(document.querySelector('#stlist .stk small')?.textContent || '')), 'A: promocja w zapasach ma sklep i cenę');
    M.rows.hh_stock = M.rows.hh_stock.filter(r => r.id !== id); M.hhv.set(hh + '|hh_stock', new Date(Date.now() + 4000).toISOString()); await P.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await until(async () => await row.count() === 0);
  }
  { // „Ostatnio na liście”: usunięta rzecz wraca jednym stuknięciem, a z podpowiedzi można ją usunąć
    const P = A.page, n = () => rowsOf('list_items', keyA).filter(r => r.name === 'Lampion testowy').length, chip = P.locator('#llist .rchip', { hasText: 'Lampion testowy' });
    await P.click('button.tab[data-tab="lista"]'); await P.locator('[data-act="list-quick"]:visible').first().click(); await P.fill('#manual', 'Lampion testowy'); await P.press('#manual', 'Enter'); await until(() => n() === 1);
    await P.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
    ok(await chip.count() === 0, 'A: rzecz na liście nie jest w „Ostatnio”');
    await P.click(`[data-act="del-item"][data-id="${rowsOf('list_items', keyA).find(r => r.name === 'Lampion testowy').id}"]`);
    ok(await until(async () => n() === 0 && await chip.count() === 1), 'A: po usunięciu jest w „Ostatnio na liście”');
    await chip.click(); ok(await until(async () => n() === 1 && await chip.count() === 0), 'A: jedno stuknięcie dopisuje ją znowu');
    { // dwa produkty kupowane regularnie, jeden z nich był też ostatnio na liście
      const hh = houseOf(keyA).id, bump = () => { for (const t of ['receipts', 'receipt_items', 'hh_recent']) M.hhv.set(hh + '|' + t, new Date(Date.now() + 1000 + Math.random() * 1000).toISOString()); return P.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); };
      const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), ids = ['szampon', 'karma_kot_mokra'], rs = [3, 12].map(n => ({ id: crypto.randomUUID(), household_id: hh, store: 'lidl', bought_on: day(n), total: 20, created_at: new Date().toISOString() }));
      M.rows.receipts.push(...rs); for (const r of rs) for (const k of ids) M.rows.receipt_items.push({ id: crypto.randomUUID(), household_id: hh, receipt_id: r.id, product_id: k, name: k, qty: 1, total: 10, weighed: false });
      M.rows.hh_recent.push({ household_id: hh, key: 'szampon', product_id: 'szampon', name: null, qty: 1, last_at: new Date().toISOString() });
      await bump(); await P.waitForSelector('#llist .rchip[data-pid="szampon"]');
      await P.locator('[data-act="list-quick"]:visible').first().click();
      const has = s => P.locator('#sugg ' + s).count();
      ok(await until(async () => await has('.rchip[data-pid="szampon"]') === 1 && await has('.sg[data-pid="karma_kot_mokra"]') === 1) && await has('.sg[data-pid="szampon"]') === 0, 'A: „Zwykle kupujecie” nie powtarza rzeczy z „Ostatnio”');
      await P.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
      M.rows.receipts = M.rows.receipts.filter(r => !rs.includes(r)); M.rows.receipt_items = M.rows.receipt_items.filter(r => !rs.some(x => x.id === r.receipt_id)); M.rows.hh_recent = M.rows.hh_recent.filter(r => r.key !== 'szampon');
      await bump(); await until(async () => await P.locator('#llist .rchip[data-pid="szampon"]').count() === 0);
    }
    await P.click(`[data-act="del-item"][data-id="${rowsOf('list_items', keyA).find(r => r.name === 'Lampion testowy').id}"]`); await until(async () => await chip.count() === 1);
    await P.click('#llist [data-act="rec-edit"]'); await chip.click();
    ok(await until(async () => !rowsOf('hh_recent', keyA).some(r => r.name === 'Lampion testowy') && await chip.count() === 0), 'A: rzecz usunięta z podpowiedzi');
    await P.evaluate(() => document.querySelector('#llist [data-act="rec-edit"]')?.click());
  }
  { // zadanie przypisane do osoby ma jej kolor; kolor zmieniony w ustawieniach domu
    const t = rowsOf('hh_tasks', keyA)[0], A1 = A.page;
    await A1.locator('button.tab[data-tab="zadania"]').click(); await A1.click('[data-act="tfilter"][data-k="wszystkie"]');
    const row = A1.locator(`.task:has([data-act="task-edit"][data-id="${t.id}"])`);
    ok(await row.evaluate(e => !e.classList.contains('tint')), 'A: wspólne zadanie bez koloru');
    await row.locator('[data-act="task-edit"]').click(); await A1.selectOption('#te-assignee', { index: 1 }); await A1.locator('#sheet button[type="submit"]').first().click();
    ok(await until(() => row.evaluate(e => e.classList.contains('tint'))), 'A: przypisane zadanie ma odcień osoby');
    await A1.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
    const aidNow = () => rowsOf('hh_tasks', keyA).find(x => x.id === t.id)?.assignee; await until(() => !!aidNow());
    const aid = aidNow();
    await A1.locator('[data-act="whoami"]:visible').first().click(); await A1.click(`[data-act="mem-color"][data-id="${aid}"]`); await A1.click('[data-act="mem-color-set"][data-k="fiolet"]');
    ok(await until(() => rowsOf('hh_colors', keyA).some(x => x.color === 'fiolet')), 'A: kolor osoby zapisany dla domu');
    await A1.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
    ok(await until(() => row.evaluate(e => e.style.getPropertyValue('--pc') === '#7448D6')), 'A: zadanie zmienia odcień');
  }

  /* 11b3. Nowa pusta lista: „Pusta lista” zamiast szablonów, szybkie zadanie trafia do niej, zmiana nazwy */
  await A.page.click('[data-act="tlist-new"]');
  await A.page.fill('#tl-name', 'Zamówienia');
  await A.page.click('#f-tlist button[type="submit"]');
  ok(await until(async () => { const t = await A.page.locator('#tlist').textContent(); return t.includes('Pusta lista') && !t.includes('Zacznij od gotowej listy'); }), 'A: nowa lista pokazuje „Pusta lista”, nie szablony');
  ok(await A.page.locator('#fab').isVisible() && await A.page.getAttribute('#fab', 'data-act') === 'task-quick', 'A: przycisk + nad zakładkami w Zadaniach');
  await A.page.click('#fab');
  ok(await until(() => A.page.locator('#task-q').isVisible()) && await A.page.evaluate(() => document.activeElement?.id === 'task-q'), 'A: + otwiera szybkie dodawanie z kursorem w polu');
  await A.page.fill('#task-q', 'Odebrać paczkę');
  await A.page.click('[data-act="tq-when"][data-k="jutro"]');
  await A.page.click('#f-task button[type="submit"]');
  const zam = () => rowsOf('hh_task_lists', keyA).find(l => l.name === 'Zamówienia' || l.name === 'Paczki');
  const jutro = new Date(Date.now() + 864e5).toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
  ok(await until(() => rowsOf('hh_tasks', keyA).some(x => x.title === 'Odebrać paczkę' && x.list_id === zam()?.id && x.due === jutro)), 'A: szybkie zadanie dodane do otwartej listy, z terminem „Jutro”');
  ok(await A.page.locator('#task-q').isVisible() && (await A.page.inputValue('#task-q')) === '', 'A: arkusz zostaje otwarty na kolejne zadanie');
  await A.page.click('[data-act="tq-more"]');
  ok(await until(() => A.page.locator('#te-title').isVisible()), 'A: „Więcej opcji” otwiera pełny formularz zadania');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  ok(await A.page.locator('#tlist [data-act="task-quick"]').count() > 0, 'A: na końcu listy jest „+ Dodaj zadanie”');
  await A.page.click('[data-act="tlist-edit"]');
  await A.page.fill('#tle-name', 'Paczki');
  await A.page.click('[type="submit"][form="f-tlistedit"]');
  ok(await until(() => zam()?.name === 'Paczki'), 'A: zmiana nazwy listy');
  await A.page.click('#t-back');

  /* 11b4. Zakupy: + → arkusz „Dopisz do listy” z podpowiedziami, Enter dopisuje i zostawia pole gotowe na kolejną rzecz */
  await A.page.click('button.tab[data-tab="lista"]');
  await A.page.click('#fab');
  await A.page.fill('#manual', 'cebula 0,4');
  ok(await until(async () => (await A.page.locator('#sugg [data-act="pick"][data-pid="cebula"] .qtag').textContent().catch(() => '')) === '0,4 kg'), 'A: „cebula 0,4” podpowiada Cebulę z ilością 0,4 kg');
  await A.page.click('#sugg [data-act="pick"][data-pid="cebula"]');
  ok(await until(() => rowsOf('list_items', keyA).some(x => x.product_id === 'cebula' && +x.qty === 0.4)), 'A: dopisana cebula 0,4 kg');
  await A.page.fill('#manual', 'śmietanka 30% 2');
  ok(await until(async () => (await A.page.locator('#sugg [data-act="pick"][data-pid="smietanka30"] .qtag').textContent().catch(() => '')) === '2 szt.'), 'A: „śmietanka 30% 2” też podpowiada Śmietankę 30% × 2 szt.');
  await A.page.fill('#manual', 'Śmietana 30% 2');
  ok(await until(async () => (await A.page.locator('#sugg [data-act="pick"][data-pid="smietanka30"] .qtag').textContent().catch(() => '')) === '2 szt.'), 'A: „Śmietana 30% 2” podpowiada Śmietankę 30% × 2 szt.');
  await A.page.press('#manual', 'Enter');
  ok(await until(() => rowsOf('list_items', keyA).some(x => x.product_id === 'smietanka30' && Math.abs(x.qty - 0.66) < 1e-6)), 'A: Enter dopisuje Śmietankę 30% w ilości 2 szt.');
  await A.page.fill('#manual', 'Ręczniki z bambusa');
  await A.page.press('#manual', 'Enter');
  ok(await until(() => rowsOf('list_items', keyA).some(x => x.name === 'Ręczniki z bambusa')), 'A: + w Zakupach dopisuje rzecz');
  ok(await A.page.evaluate(() => document.activeElement?.id === 'manual' && !document.querySelector('#manual').value), 'A: po dopisaniu pole puste, kursor w nim');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  ok(await until(async () => (await A.page.locator('#llist').textContent()).includes('Ręczniki z bambusa') && await A.page.locator('#llist [data-act="list-quick"]').count() > 0), 'A: rzecz na liście, na końcu „+ Dopisz rzecz”');
  await A.page.locator('#llist [data-act="item-edit"][data-pid="cebula"]').first().click();
  const cebQ = rowsOf('list_items', keyA).filter(x => x.product_id === 'cebula' && !x.done).reduce((t, x) => t + +x.qty, 0);
  ok(await until(async () => (await A.page.locator('#it-q').inputValue()) === `${Math.round(cebQ * 1000)} g`), 'A: edycja pozycji pokazuje obecną ilość');
  await A.page.fill('#it-q', '1,5 kg');
  ok(await until(async () => (await A.page.locator('#it-hint').textContent()).includes('Kupisz')), 'A: podpowiedź przy zmianie ilości');
  await A.page.click('[type="submit"][form="f-item"]');
  ok(await until(() => Math.abs(rowsOf('list_items', keyA).filter(x => x.product_id === 'cebula' && !x.done).reduce((t, x) => t + +x.qty, 0) - 1.5) < 1e-6), 'A: ilość pozycji zmieniona bez usuwania (razem 1,5 kg)');
  const smQ = () => rowsOf('list_items', keyA).filter(x => x.product_id === 'smietanka30' && !x.done).reduce((t, x) => t + +x.qty, 0), sm0 = smQ();
  await A.page.locator('#llist [data-act="item-edit"][data-pid="smietanka30"]').first().click();
  await A.page.click('[data-act="it-step"][data-k="1"]');
  ok(await until(async () => (await A.page.locator('#it-hint').textContent()).includes(`${Math.round((sm0 + 0.33) / 0.33)} × 330 ml`)), 'A: przycisk + w edycji dodaje opakowanie');
  await A.page.click('[type="submit"][form="f-item"]');
  ok(await until(() => Math.abs(smQ() - sm0 - 0.33) < 1e-6), 'A: śmietanka zwiększona o opakowanie');
  { // „Zła cena”: promocja z gazetki wyłączona z karty ceny i przywrócona
    const pr = M.shared.prices.find(x => x.store === 'b' && x.promo != null), money = v => v.toLocaleString('pl-PL', { minimumFractionDigits: 2 });
    await A.page.evaluate(() => { location.hash = '#ceny'; }); await A.page.click('button.tab[data-tab="wiecej"]');
    await A.page.locator('#v-wiecej [data-k="ceny"]').first().click();
    await A.page.locator(`#plist .offer[data-pid="${pr.product_id}"]`).first().click();
    await A.page.click('[data-act="bad-offer"]');
    ok(await until(() => rowsOf('hh_bad_offers', keyA).some(x => x.product_id === pr.product_id && +x.price === pr.promo)), 'A: „Zła cena” zapisana dla domu');
    ok(await until(async () => { const t = await A.page.locator('#sheet-in').textContent(); return t.includes('nie liczę jej') && t.includes(money(pr.promo)) && !t.includes('Teraz w promocji'); }), 'A: oznaczona promocja nie jest liczona');
    await A.page.click('[data-act="bad-undo"]');
    ok(await until(async () => !rowsOf('hh_bad_offers', keyA).length && (await A.page.locator('#sheet-in').textContent()).includes('Teraz w promocji')), 'A: promocję można przywrócić');
    await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
    await A.page.click('button.tab[data-tab="lista"]');
  }
  await A.page.locator('#llist [data-act="item-edit-m"]', { hasText: 'Ręczniki z bambusa' }).click();
  await A.page.fill('#it-name', 'Ręczniki papierowe z bambusa');
  await A.page.click('[type="submit"][form="f-item-m"]');
  ok(await until(() => rowsOf('list_items', keyA).some(x => x.name === 'Ręczniki papierowe z bambusa')), 'A: zmiana nazwy pozycji wpisanej tekstem');
  await A.page.locator('.item', { hasText: 'Ręczniki papierowe z bambusa' }).locator('[data-act="tick-m"]').click();
  for (const sel of ['[data-act="tick"][data-pid="cebula"]', '[data-act="tick"][data-pid="smietanka30"]']) if (await A.page.locator(sel).count()) await A.page.locator(sel).first().click();
  await until(async () => await A.page.locator('#llist [data-gone]').count() === 0);
  await A.page.click('#llist [data-act="bought-toggle"]');
  await A.page.click('[data-act="clear-done"]');
  ok(await until(() => !rowsOf('list_items', keyA).some(x => x.name === 'Ręczniki z bambusa')), 'A: kupiona rzecz usunięta');

  /* 11c. Zapasy domowe: „kończy się” → lista zakupów, kupione → wraca na stan */
  await A.page.click('button.tab[data-tab="wiecej"]');
  ok(await A.page.locator('#fab').isHidden(), 'A: na ekranie Więcej nie ma przycisku +');
  await A.page.click('[data-act="go"][data-k="ceny"]');
  ok(await A.page.locator('#v-ceny .vh > .back').isVisible(), 'A: „‹ Więcej” w ciemnym nagłówku podstrony');
  await A.page.click('#v-ceny .vh > .back');
  ok(await until(() => A.page.locator('#v-wiecej').isVisible()), 'A: „‹ Więcej” wraca do Więcej');
  await A.page.click('[data-act="go"][data-k="zapasy"]');
  await A.page.click('[data-act="stock-starter"]');
  ok(await until(() => rowsOf('hh_stock', keyA).length >= 15), `A: podstawowe zapasy dodane (${rowsOf('hh_stock', keyA).length})`);
  const kawa = () => rowsOf('hh_stock', keyA).find(x => x.name.startsWith('Kawa'));
  ok(!!kawa()?.product_id, 'A: kawa powiązana z produktem z bazy');
  const listN = rowsOf('list_items', keyA).length;
  await A.page.locator('.stk', { hasText: kawa().name }).locator('[data-act="stock-low"]').click();
  ok(await until(() => kawa().low === true && rowsOf('list_items', keyA).length === listN + 1), 'A: kończy się → na liście zakupów');
  await A.page.click('button.tab[data-tab="dzis"]');
  ok(await until(async () => (await A.page.locator('#dlist').textContent()).includes('Kończy się w domu')), 'A: karta „Kończy się w domu” na ekranie Dziś');
  await A.page.click('button.tab[data-tab="lista"]');
  await A.page.locator(`[data-act="tick"][data-pid="${kawa().product_id}"]`).first().click();
  ok(await until(() => kawa().low === false), 'A: kupiona kawa wraca na stan w zapasach');

  /* 11d. Plan obiadów: przepis na dziś, składniki na listę, zjedzone */
  await A.page.click('button.tab[data-tab="kuchnia"]');
  await A.page.click('#dock .kseg [data-k="plan"]');
  await A.page.locator('.pday.today [data-act="meal-add"]').click();
  await A.page.click('[data-act="meal-tab"][data-k="r"]');
  await A.page.fill('#ml-q', 'gulasz');
  await sleep(300);
  await A.page.locator('#ml-res [data-act="meal-pick"]').first().click();
  ok(await until(() => rowsOf('hh_meals', keyA).length === 1 && rowsOf('hh_meals', keyA)[0].recipe_id), 'A: przepis zaplanowany na dziś');
  const meal = rowsOf('hh_meals', keyA)[0];
  await A.page.click('[data-act="plan-shop"]');
  ok(await until(() => rowsOf('list_items', keyA).some(i => i.batch === 'plan-' + meal.id)), 'A: składniki z planu na liście');
  const n1 = rowsOf('list_items', keyA).length;
  await A.page.click('[data-act="plan-shop"]');
  await sleep(500);
  ok(rowsOf('list_items', keyA).length === n1, 'A: ponowne „Brakujące → lista” nie dubluje składników');
  await A.page.locator('.pday.today [data-act="meal-done"]').click();
  ok(await until(() => rowsOf('hh_meals', keyA)[0].done === true), 'A: obiad oznaczony jako zjedzony');

  /* 11e. Tablica domu: licznik z odczytem i przypięta karteczka */
  await A.page.click('button.tab[data-tab="wiecej"]');
  await A.page.click('[data-act="go"][data-k="tablica"]');
  await A.page.click('[data-act="note-tpl"][data-k="3"]');
  ok(await until(() => rowsOf('hh_board', keyA).some(n => n.kind === 'meter')), 'A: licznik prądu dodany');
  await A.page.fill('form[data-form="reading"] input', '12345,6');
  await A.page.click('form[data-form="reading"] button');
  ok(await until(() => /\d{4}-\d{2}-\d{2} 12345\.6/.test(rowsOf('hh_board', keyA).find(n => n.kind === 'meter').body)), 'A: odczyt licznika zapisany');
  await A.page.click('[data-act="note-tpl"][data-k="0"]');
  ok(await until(() => rowsOf('hh_board', keyA).length === 2), 'A: karteczka Wi‑Fi dodana');
  await A.page.locator('.note', { hasText: 'Wi‑Fi' }).locator('[data-act="note-edit"]').click();
  await A.page.fill('#nt-body', 'Sieć: Dom\nHasło: test-123');
  await A.page.check('#nt-pin');
  await A.page.click('[type="submit"][form="f-note"]');
  ok(await until(() => rowsOf('hh_board', keyA).find(n => n.title === 'Wi‑Fi')?.pinned === true), 'A: karteczka przypięta');
  await A.page.click('button.tab[data-tab="dzis"]');
  ok(await until(async () => (await A.page.locator('#dlist').textContent()).includes('test-123')), 'A: przypięta karteczka na ekranie Dziś');

  /* 11f. Powiadomienia: włączenie (subskrypcja zastąpiona atrapą), godzina, próbne, wyłączenie */
  await A.page.context().grantPermissions(['notifications']);
  await A.page.evaluate(() => {
    const raw = n => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(n)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const fake = { endpoint: 'https://web.push.apple.com/QAB' + raw(30), toJSON() { return { endpoint: this.endpoint, keys: { p256dh: raw(65), auth: raw(16) } }; }, unsubscribe: async () => true };
    let cur = null;
    PushManager.prototype.getSubscription = async () => cur;
    PushManager.prototype.subscribe = async () => (cur = fake);
  });
  let testCalls = 0;
  await A.page.route('**/functions/v1/powiadomienia/test', r => { testCalls++; r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"ok":true,"status":201}' }); });
  await A.page.click('button.tab[data-tab="wiecej"]');
  await A.page.click('[data-act="push"]');
  await A.page.click('[data-act="push-on"]');
  ok(await until(() => rowsOf('hh_push', keyA).length === 1 && /^https:\/\/web\.push\.apple\.com\//.test(rowsOf('hh_push', keyA)[0].endpoint)), 'A: subskrypcja powiadomień zapisana');
  await A.page.selectOption('#pu-hour', '7');
  ok(await until(() => rowsOf('hh_push', keyA)[0].hour === 7), 'A: godzina powiadomienia zmieniona');
  await A.page.click('[data-act="push-test"]');
  ok(await until(() => testCalls === 1), 'A: próbne powiadomienie wysłane do funkcji');
  await A.page.click('[data-act="push-off"]');
  ok(await until(() => rowsOf('hh_push', keyA).length === 0), 'A: powiadomienia wyłączone, subskrypcja usunięta');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());

  /* 11g. Nowa ikona bez utraty domu: link „#dom=” z kluczem telefonu otwarty w pustej pamięci (nowa ikona / Safari) */
  await A.page.click('button.tab[data-tab="wiecej"]');
  await A.page.click('[data-act="reicon"]');
  await A.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await A.page.click('[data-act="copy-mylink"]');
  const myLink = await until(() => A.page.evaluate(() => navigator.clipboard.readText()).catch(() => ''));
  ok(myLink.endsWith('#dom=' + keyA), 'A: link do własnego domu skopiowany');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  const I = await phone('I');
  await I.page.goto(myLink);
  ok(await until(() => I.page.locator('#app').isVisible()), 'I: nowa ikona wchodzi prosto do domu (bez ekranu powitania)');
  ok(await until(() => new URL(I.page.url()).searchParams.get('dom') === keyA), 'I: adres z kluczem telefonu gotowy do dodania na ekran');
  ok(await until(async () => (await I.page.locator('#d-hello').textContent()).includes('Ania')), 'I: imię domownika zachowane');
  await I.ctx.close();

  /* 11h. Zgłoszenia: A wysyła pomysł z diagnostyką, potem jako autor aplikacji odpowiada i widzi odpowiedź u siebie */
  await A.page.click('button.tab[data-tab="wiecej"]');
  await A.page.click('[data-act="feedback"]');
  await A.page.click('[data-act="fb-kind"][data-k="pomysl"]');
  await A.page.fill('#fb-body', 'Przydałby się <b>tryb</b> ciemny w kalendarzu');
  await A.page.click('[type="submit"][form="f-fb"]');
  ok(await until(() => M.rows.feedback.length === 1 && M.rows.feedback[0].kind === 'pomysl' && M.rows.feedback[0].diag?.wersja), 'A: zgłoszenie wysłane z informacjami technicznymi');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  ok(!(await A.page.locator('[data-act="fbadmin"]').count()), 'A: bez roli autora nie widzi panelu zgłoszeń');
  M.admins.add([...M.members.values()].find(m => m.name === 'Ania').id);
  await A.page.reload(); await A.page.locator('#app').waitFor();
  await A.page.click('button.tab[data-tab="wiecej"]');
  ok(await until(() => A.page.locator('[data-act="fbadmin"]').isVisible()), 'A (autor): panel „Zgłoszenia użytkowników”');
  await A.page.click('[data-act="fbadmin"]');
  ok(await until(async () => (await A.page.locator('#sheet-in').textContent()).includes('<b>tryb</b>')), 'A: treść zgłoszenia widoczna jako tekst (bez HTML)');
  await A.page.click('[data-act="fb-st"][data-k="przyjete"]');
  await A.page.fill('form[data-form="fbans"] textarea', 'Dzięki, dodam!');
  await A.page.click('form[data-form="fbans"] button[type="submit"]');
  ok(await until(() => M.rows.feedback[0].status === 'przyjete' && M.rows.feedback[0].reply === 'Dzięki, dodam!'), 'A: status i odpowiedź zapisane');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  await A.page.reload(); await A.page.locator('#app').waitFor();
  await A.page.click('button.tab[data-tab="wiecej"]');
  ok(await until(async () => (await A.page.locator('#mlist').textContent()).includes('Nowa odpowiedź')), 'A: informacja o odpowiedzi w Więcej');
  await A.page.click('[data-act="feedback"]');
  ok(await until(async () => (await A.page.locator('#sheet-in').textContent()).includes('Dzięki, dodam!')), 'A: odpowiedź widoczna przy zgłoszeniu');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());

  /* 12. Paragony: PDF z tekstem, PDF z obrazkiem (OCR) – biblioteki z vendor/ pod CSP */
  const gen = await browser.newPage();
  const receiptHtml = `<pre style="font:30px/1.5 'DejaVu Sans Mono',monospace;padding:30px;margin:0;color:#000;background:#fff">BIEDRONKA
JERONIMO MARTINS POLSKA
PARAGON FISKALNY
2026-10-30
Mleko UHT 1L       2 x3,49   6,98C
Ser gouda          1 x8,99   8,99C
Banany luz     0,756 x4,99   3,77C
SUMA PLN                    19,74</pre>`;
  await gen.setContent(receiptHtml);
  const textPdf = await gen.pdf({ width: '600px', height: '700px' });
  const png = await gen.locator('pre').screenshot();
  await gen.setContent(`<img src="data:image/png;base64,${png.toString('base64')}" style="width:100%">`);
  const imgPdf = await gen.pdf({ width: '800px', height: '900px' });
  await gen.close();
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  await A.page.click('button.tab[data-tab="wiecej"]');
  await A.page.click('[data-act="go"][data-k="wydatki"]');
  await A.page.setInputFiles('#rfile', { name: 'paragon.pdf', mimeType: 'application/pdf', buffer: textPdf });
  ok(await until(() => A.page.locator('[data-act="save-receipt"]').isVisible(), 20000), 'A: PDF z tekstem odczytany (pdf.js z vendor/)');
  const items1 = await A.page.locator('#sheet-in .ri').count();
  ok(items1 >= 3, `A: pozycje z PDF (${items1})`);
  await A.page.click('[data-act="save-receipt"]');
  const keyNow = new URL(A.page.url()).searchParams.get('dom');
  ok(await until(() => rowsOf('receipts', keyNow).length === 1 && rowsOf('receipt_items', keyNow).length >= 3), 'A: paragon i pozycje zapisane (z identyfikatorami z telefonu)');
  await A.page.setInputFiles('#rfile', { name: 'skan.pdf', mimeType: 'application/pdf', buffer: imgPdf });
  ok(await until(() => A.page.locator('[data-act="save-receipt"]').isVisible(), 120000, 500), 'A: PDF z obrazkiem odczytany przez OCR (tesseract z vendor/)');
  const ocrText = await A.page.locator('#sheet-in pre').textContent();
  ok(/mleko/i.test(ocrText) && /19[,.]74/.test(ocrText), `A: OCR rozpoznał tekst (${ocrText.replace(/\s+/g, ' ').slice(0, 80)}…)`);
  await A.page.click('[data-act="close"]');
  await A.page.setInputFiles('#rfile', { name: 'zrzut.png', mimeType: 'image/png', buffer: png });
  ok(await until(() => A.page.locator('[data-act="save-receipt"]').isVisible(), 60000, 500), 'A: zrzut ekranu odczytany przez OCR');
  await A.page.click('[data-act="close"]');

  /* 12b. Skrót „Do Domownika”: link z kluczem, pewny paragon zapisuje się sam, duplikat jest pomijany, niepewny czeka na sprawdzenie */
  const mkPdf = async (date, sum) => { const g = await browser.newPage(); await g.setContent(receiptHtml.replace('2026-10-30', date).replace('SUMA PLN                    19,74', 'SUMA PLN                    ' + sum)); const b = await g.pdf({ width: '600px', height: '700px' }); await g.close(); return b; };
  await A.page.click('[data-act="shortcut"]');
  await A.page.click('[data-act="sc-new"]');
  ok(await until(async () => /functions\/v1\/paragon\?k=dmk_[0-9a-f]{48}/.test(await A.page.locator('#sheet-in').textContent())), 'A: link do skrótu z kluczem tylko do paragonów');
  const scTok = (await A.page.locator('#sheet-in .box').textContent()).match(/dmk_[0-9a-f]{48}/)[0];
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="close"]')?.click());
  const nRec = rowsOf('receipts', keyNow).length;
  ok(inboxDrop(scTok, await mkPdf('2026-10-31', '19,74')) && inboxDrop(scTok, textPdf), 'skrót: dwa pliki w skrzynce (nowy i duplikat)');
  await A.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await until(() => rowsOf('receipts', keyNow).length === nRec + 1 && rowsOf('receipt_inbox', keyNow).length === 0, 30000), 'A: pewny paragon ze skrótu zapisał się sam, duplikat pominięty');
  ok(rowsOf('receipts', keyNow).some(r => r.bought_on === '2026-10-31' && +r.total === 19.74), 'A: paragon ze skrótu z właściwą datą i kwotą');
  inboxDrop(scTok, await mkPdf('2026-11-02', '25,00'));
  await A.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await until(async () => (await A.page.locator('#wlist').textContent()).includes('Paragon do sprawdzenia'), 30000), 'A: niepewny paragon (suma ≠ kwota) czeka na sprawdzenie');
  // po ponownym uruchomieniu aplikacji ten sam telefon od razu wraca do zajętego pliku (bez czekania 10 minut)
  await A.page.reload(); await A.page.locator('#app').waitFor();
  await A.page.click('button.tab[data-tab="wiecej"]'); await A.page.click('[data-act="go"][data-k="wydatki"]');
  ok(await until(async () => (await A.page.locator('#wlist').textContent()).includes('Paragon do sprawdzenia'), 30000), 'A: po ponownym uruchomieniu paragon nadal czeka na sprawdzenie');
  await A.page.click('[data-act="inbox-open"]');
  ok(await until(() => A.page.locator('[data-act="save-receipt"]').isVisible()), 'A: arkusz sprawdzenia paragonu ze skrótu');
  await A.page.click('[data-act="save-receipt"]');
  ok(await until(() => rowsOf('receipts', keyNow).length === nRec + 2 && rowsOf('receipt_inbox', keyNow).length === 0), 'A: po sprawdzeniu zapisany, skrzynka pusta');
  ok(!(await A.page.locator('#wlist').textContent()).includes('Paragon do sprawdzenia'), 'A: karta „do sprawdzenia” znika');
  // plik, którego nie da się odczytać: ponowna próba, wysłanie szczegółów błędu, odrzucenie
  inboxDrop(scTok, Buffer.from('%PDF-1.4\nto nie jest prawdziwy PDF\n%%EOF\n'));
  await A.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  ok(await until(async () => (await A.page.locator('#wlist').textContent()).includes('Paragon do sprawdzenia'), 30000), 'A: nieczytelny plik ze skrótu czeka w karcie');
  await A.page.click('[data-act="inbox-open"]');
  ok(await until(() => A.page.locator('[data-act="inbox-retry"]').isVisible()), 'A: przy błędzie odczytu jest „Spróbuj ponownie”');
  const nFb = rowsOf('feedback', keyNow).length;
  await A.page.click('[data-act="rerr-send"]');
  ok(await until(() => rowsOf('feedback', keyNow).length === nFb + 1), 'A: szczegóły błędu odczytu wysłane jako zgłoszenie');
  ok(/\w+: \S/.test(rowsOf('feedback', keyNow).at(-1)?.diag?.blad_odczytu || ''), 'A: zgłoszenie zawiera treść błędu odczytu');
  await A.page.evaluate(() => document.querySelector('#sheet:not([hidden]) [data-act="inbox-retry"]')?.click());
  ok(await until(async () => (await A.page.locator('#wlist').textContent()).includes('Paragon do sprawdzenia'), 30000), 'A: po ponownej próbie plik nadal czeka (wciąż nieczytelny)');
  await A.page.click('[data-act="inbox-open"]');
  await A.page.click('[data-act="inbox-drop"]');
  ok(await until(() => rowsOf('receipt_inbox', keyNow).length === 0), 'A: odrzucony plik usunięty ze skrzynki');
  // Android: „Udostępnij” → Domownik (share_target) – plik idzie przez service worker prosto do odczytu w telefonie
  const mf = await (await fetch(new URL('manifest.webmanifest', A.page.url()))).json();
  ok(mf.share_target?.method === 'POST' && mf.share_target.params.files[0].accept.includes('application/pdf'), 'manifest: Domownik w menu „Udostępnij” (PDF i zdjęcia)');
  const ma = await (await fetch(new URL('manifest-android.webmanifest', A.page.url()))).json();
  ok(ma.start_url === './' && ma.id === './' && ma.share_target?.action === mf.share_target.action && ma.share_target.params.files[0].accept.includes('application/octet-stream'), 'manifest Androida: stały adres startowy (bez klucza domu) i „Udostępnij” także dla plików bez typu');
  { const g = await browser.newPage({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' }); await g.goto(APP);
    ok(await g.getAttribute('link[rel="manifest"]', 'href') === 'manifest-android.webmanifest', 'Android dostaje swój manifest'); await g.close(); }
  ok(await until(() => A.page.evaluate(() => !!navigator.serviceWorker?.controller), 20000), 'A: service worker steruje stroną');
  const nRec3 = rowsOf('receipts', keyNow).length, shPdf = await mkPdf('2026-11-03', '19,74');
  await A.page.evaluate(b64 => {
    const f = Object.assign(document.createElement('form'), { method: 'POST', action: 'udostepnij', enctype: 'multipart/form-data' });
    const i = Object.assign(document.createElement('input'), { type: 'file', name: 'plik' }), dt = new DataTransfer();
    dt.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], 'e-paragon', { type: 'application/octet-stream' })); i.files = dt.files;
    f.append(i); document.body.append(f); f.submit();
  }, shPdf.toString('base64'));
  ok(await until(() => A.page.locator('[data-act="save-receipt"]').isVisible(), 60000, 500), 'A: udostępniony e-paragon otwiera się od razu do zapisania');
  ok(!/udostepnione/.test(A.page.url()) && /dom=/.test(A.page.url()), 'A: po udostępnieniu adres wraca do zwykłego (bez znacznika)');
  ok(await A.page.evaluate(async () => (await (await caches.open('domownik-udostepnione')).keys()).length) === 0, 'A: udostępniony plik nie zostaje w pamięci telefonu');
  await A.page.click('[data-act="save-receipt"]');
  ok(await until(() => rowsOf('receipts', keyNow).length === nRec3 + 1 && rowsOf('receipts', keyNow).some(r => r.bought_on === '2026-11-03')), 'A: udostępniony paragon zapisany');

  /* 13. Ceny: pochodzenie ceny regularnej, ostrzeżenie o przebiegu, HTML z nazwy oferty nie jest wykonywany */
  await A.page.click('button.tab[data-tab="wiecej"]');
  await A.page.click('#mlist [data-act="go"][data-k="ceny"]');
  ok((await A.page.locator('#pstores').textContent()).includes('mniej ofert niż zwykle'), 'A: ostrzeżenie o słabym przebiegu scrapera');
  ok(await A.page.locator('#plist b').count() === 0 && (await A.page.locator('#plist').textContent()).includes('<b>testowa</b>'), 'A: HTML z nazwy oferty pokazany jako tekst');
  await A.page.click('#pm-table');
  ok((await A.page.locator('#plist').textContent()).includes('szac.'), 'A: ceny „szac.” w tabeli');

  /* 15. Aktualizacja ze starej wersji (localStorage) i stary format zaproszenia (?dom=) */
  const U = await phone('U');
  const old = newHouse('Stary dom');
  await U.page.goto(APP + 'manifest.webmanifest');
  await U.page.evaluate(({ k }) => {
    localStorage.setItem('onz_house', JSON.stringify({ key: k, name: 'Stary dom' }));
    localStorage.setItem('onz_member', JSON.stringify('Celina z bardzo długim imieniem, które przekracza czterdzieści znaków'));
    localStorage.setItem('onz_cache_recipes', JSON.stringify([{ id: 'stary-przepis', name: 'Przepis z pamięci', category: 'zupy', ingredients: [], steps: [] }]));
  }, { k: old.key });
  M.down = true;
  await U.page.goto(APP + '#przepisy');
  await U.page.locator('#app').waitFor();
  ok(await until(() => U.page.locator('.card[data-act="open"]').count().then(n => n === 1)), 'U: bez sieci dane ze starej pamięci (localStorage) widoczne');
  M.down = false;
  await U.page.evaluate(() => window.dispatchEvent(new Event('online')));
  ok(await until(() => U.page.locator('.card[data-act="open"]').count().then(n => n >= 24)), 'U: po połączeniu katalog z bazy');
  ok(await U.page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('onz_cache_')).length) === 0, 'U: stara pamięć w localStorage usunięta');
  ok(await until(async () => (await U.page.locator('#sheet-in').textContent().catch(() => '')).includes('Witaj w Domowniku')), 'U: dotychczasowy użytkownik widzi „Co nowego”');
  await U.page.click('#sheet [data-act="close"] >> nth=0');
  await U.page.click('.card[data-act="open"] [data-act="like"]');
  ok(await until(() => rowsOf('reactions', old.key).length === 1 && rowsOf('reactions', old.key)[0].member.length <= 40), 'U: zbyt długie imię skrócone do limitu bazy');
  const V = await phone('V');
  await V.page.goto(APP + '?dom=' + old.key);
  await V.page.locator('#f-join').waitFor({ state: 'visible' });
  ok((await V.page.locator('#j-title').textContent()).includes('Stary dom'), 'V: stary link ?dom= nadal działa (z potwierdzeniem)');

  /* 14. Ramka: aplikacja nie daje się osadzić */
  const F = await phone('F');
  await F.page.setContent(`<iframe src="${APP}" style="width:400px;height:600px"></iframe>`);
  await sleep(1500);
  const frame = F.page.frames().find(f => f.url().startsWith(APP));
  ok(frame && await frame.evaluate(() => getComputedStyle(document.documentElement).display === 'none'), 'Ramka: aplikacja ukryta w cudzej stronie');
} catch (e) { fails++; console.log('✗ WYJĄTEK', e); }

const csp = problems.filter(p => p.includes('CSP'));
ok(csp.length === 0, 'Brak naruszeń CSP' + (csp.length ? ': ' + csp.slice(0, 5).join(' | ') : ''));
const errs = problems.filter(p => !p.includes('CSP') && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR|FetchError|Failed to fetch|NetworkError/.test(p));
ok(errs.length === 0, 'Brak błędów w konsoli' + (errs.length ? ':\n  ' + errs.slice(0, 12).join('\n  ') : ''));
await browser.close(); server.close();
console.log(fails ? `\n${fails} niepowodzeń` : '\nWszystkie testy przeglądarki przeszły.');
process.exit(fails ? 1 : 0);
