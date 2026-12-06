// Funkcja „powiadomienia”: poranne powiadomienia push domowników (zadania na dziś, obiad z planu, zamrażarka).
//   POST /powiadomienia        ← pg_cron co godzinę (nagłówek x-cron = hasło z Vault); wysyła subskrypcjom z tą godziną
//   POST /powiadomienia/test   ← aplikacja (nagłówek x-dom domu); próbne powiadomienie dla własnej subskrypcji
// Klucze VAPID i hasło crona leżą w Vault bazy (poza repozytorium); funkcja czyta je przez push_config (tylko service_role).
import { sendPush, compose } from './webpush.mjs';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'x-dom, content-type, apikey, authorization', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

async function rpc(fn: string, args: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args) });
  const text = await r.text();
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}
function same(a: string, b: string) { // porównanie w stałym czasie
  if (!a || !b || a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0;
}
let CFG: { cron: string; vapid: { subject: string; publicKey: string; privateKey: string } } | null = null;
async function config() {
  if (!CFG) { const c = await rpc('push_config', {}); CFG = { cron: c.cron, vapid: { subject: 'https://sirmaasdamer.github.io/obiady-na-zapas/', publicKey: c.vapid_public, privateKey: c.vapid_private } }; }
  return CFG;
}
const warsaw = () => {
  const now = new Date();
  return { hour: +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Warsaw', hour: 'numeric', hourCycle: 'h23' }).format(now), day: now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' }) };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Dozwolone tylko POST.' }, 405);
  const route = new URL(req.url).pathname.split('/').filter(Boolean).pop();
  try {
    const { cron, vapid: VAPID } = await config();
    if (route === 'test') {
      const dom = req.headers.get('x-dom') ?? '';
      const { id } = await req.json().catch(() => ({}));
      if (!/^[0-9a-f]{64}$/.test(dom) || !/^[0-9a-f-]{36}$/.test(String(id))) return json({ ok: false, error: 'Brak uprawnień.' }, 401);
      // czy subskrypcja należy do domu wywołującego (RLS bazy, klucz domu z nagłówka)
      const own = await fetch(`${URL_}/rest/v1/hh_push?select=id&id=eq.${id}`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, 'x-dom': dom } });
      if (!own.ok || !(await own.json()).length) return json({ ok: false, error: 'Brak uprawnień.' }, 401);
      const sub = await rpc('push_test', { p_id: id });
      if (!sub) return json({ ok: false, error: 'Spróbuj ponownie za minutę.' }, 429);
      const status = await sendPush(sub, JSON.stringify({ title: 'Domownik', body: 'Powiadomienia działają. Rano dostaniesz tu zadania na dziś i obiad z planu.', url: './#dzis', tag: 'test' }), VAPID);
      if (status === 404 || status === 410) await rpc('push_gone', { p_ids: [id] });
      return json({ ok: status >= 200 && status < 300, status });
    }
    if (!same(req.headers.get('x-cron') ?? '', cron)) return json({ ok: false, error: 'Brak uprawnień.' }, 401);
    const { hour, day } = warsaw();
    const due = (await rpc('push_due', { p_hour: hour, p_day: day })) as Array<Record<string, unknown>>;
    let sent = 0, empty = 0; const gone: string[] = [], failed: number[] = [], seen = new Set<string>();
    for (const x of due) {
      if (seen.has(String(x.endpoint))) continue; // ten sam telefon zapisany dwa razy w domu: jedno powiadomienie
      seen.add(String(x.endpoint));
      const msg = compose(x);
      if (!msg) { empty++; continue; }
      const status = await sendPush(x as { endpoint: string; p256dh: string; auth: string }, JSON.stringify(msg), VAPID).catch(() => 0);
      if (status >= 200 && status < 300) sent++;
      else if (status === 404 || status === 410) gone.push(String(x.id));
      else failed.push(status);
    }
    if (gone.length) await rpc('push_gone', { p_ids: gone });
    console.log(`powiadomienia ${day} ${hour}:00 – wysłane ${sent}, puste ${empty}, wygasłe ${gone.length}, błędy ${failed.join(',') || 0}`);
    return json({ ok: true, hour, sent, empty, gone: gone.length, failed: failed.length });
  } catch (e) {
    console.error('powiadomienia:', String((e as Error)?.message ?? e));
    return json({ ok: false, error: 'Błąd wysyłki.' }, 500);
  }
});
