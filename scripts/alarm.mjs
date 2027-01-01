// Kiedy przebieg „Ceny z gazetek” ma się skończyć błędem (= mail od GitHuba). Jednorazowy spadek liczby ofert jest normalny
// (np. 1 stycznia Intermarché nie ma żadnej gazetki), więc alarm jest dopiero, gdy:
// - w jednym przebiegu spadek mają co najmniej 2 sklepy albo
// - ten sam sklep przez 3 dni z rzędu ma błąd albo mniej niż 40% tego, co zwykle.
const median = xs => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function alarms(runs, anomalies = []) {
  const out = []; if (anomalies.length >= 2) out.push(`spadek w ${anomalies.length} sklepach naraz (${anomalies.map(a => a.store).join(', ')})`);
  const by = {};
  for (const r of [...runs].sort((a, b) => String(b.ran_at).localeCompare(String(a.ran_at)))) { // najnowszy przebieg z każdego dnia
    const days = (by[r.store] ??= new Map()), d = String(r.ran_at).slice(0, 10); if (!days.has(d)) days.set(d, r);
  }
  for (const [store, days] of Object.entries(by)) {
    const xs = [...days.values()], last = xs.slice(0, 3), before = xs.slice(3, 13).filter(r => r.status !== 'error').map(r => +r.matched || 0);
    if (last.length < 3) continue;
    const usual = before.length >= 3 ? median(before) : 0;
    if (last.every(r => r.status === 'error' || !+r.matched || +r.matched < usual * .4)) out.push(`${store}: 3 dni z rzędu za mało ofert (${last.map(r => r.status === 'error' ? 'błąd' : r.matched).join(', ')}; zwykle około ${Math.round(usual)})`);
  }
  return out;
}
