// Wygląd: motyw (jasny / ciemny / jak w telefonie) i zestaw kolorów. Ładowany w <head>, żeby nie mignęło.
(function () {
  // Aplikacja nie działa osadzona w ramce cudzej strony (ochrona przed podstępnym klikaniem, „clickjacking”).
  // GitHub Pages nie pozwala ustawić nagłówka frame-ancestors, więc robimy to tutaj.
  if (window.top !== window.self) { document.documentElement.style.display = 'none'; if (window.stop) window.stop(); return; }
  // Android (Chrome buduje z manifestu aplikację WebAPK): osobny manifest ze stałym adresem startowym, bez klucza domu,
  // z którego działa też „Udostępnij” → Domownik. iPhone zostaje przy starym (ikona otwiera dom z adresu).
  if (/Android/.test(navigator.userAgent)) { var ml = document.querySelector('link[rel="manifest"]'); if (ml) ml.setAttribute('href', 'manifest-android.webmanifest'); }
  var P = {
    domowy: { n: 'Domowy: niebieski + koral', l: ['#2957D6', '#C8430F'], d: ['#8BA6FF', '#FF9466'] },
    niebieski: { n: 'Niebieski + fiolet', l: ['#2F5BEA', '#6D3FE0'], d: ['#7D9BFF', '#A58BFF'] },
    fiolet: { n: 'Fiolet + niebieski', l: ['#6D3FE0', '#2F5BEA'], d: ['#A58BFF', '#7D9BFF'] },
    indygo: { n: 'Indygo + śliwka', l: ['#4338CA', '#9333EA'], d: ['#8B85FF', '#C084FC'] },
    lazur: { n: 'Lazur + lawenda', l: ['#0B6BCB', '#7048E8'], d: ['#6CB4FF', '#B197FC'] },
  };
  function get(k, d) { try { var v = localStorage.getItem('onz_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  var mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  function apply() {
    var t = get('theme', 'light'), p = P[get('accent', 'domowy')] || P.domowy;
    var dark = t === 'dark' || (t === 'auto' && mq && mq.matches), r = document.documentElement;
    r.dataset.theme = dark ? 'dark' : 'light'; r.dataset.pal = p === P.domowy ? 'domowy' : 'klasyczny';
    var c = dark ? p.d : p.l;
    r.style.setProperty('--accent', c[0]); r.style.setProperty('--violet', c[1]); r.style.setProperty('--vbtn', p.l[1]);
    r.style.setProperty('--promo', c[1]); r.style.setProperty('--s-l', c[0]);
    // pasek stanu telefonu w kolorze nagłówka
    var hc = p === P.domowy ? (dark ? '#232954' : '#323E9E') : (dark ? '#14122E' : '#1E1B4B');
    document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute('content', hc); });
  }
  if (mq && mq.addEventListener) mq.addEventListener('change', apply);
  window.THEME = { presets: P, apply: apply };
  apply();
})();
