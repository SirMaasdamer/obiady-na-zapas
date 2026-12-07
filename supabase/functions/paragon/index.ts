// Funkcja „paragon”: skrót „Do Domownika” na iPhonie wysyła tu e-paragon (PDF albo zrzut ekranu).
//   POST /paragon?k=<klucz skrótu>   treść żądania = sam plik (PDF, JSON z Biedronki albo zdjęcie)
// Klucz skrótu pozwala tylko wrzucić plik do skrzynki domu (receipt_inbox); paragon odczytuje i zapisuje
// aplikacja przy najbliższym otwarciu. Odpowiedź to zwykły tekst, który skrót pokazuje jako powiadomienie.
import { MAX_SIZE, sniff, tokenOk, b64, sha256hex } from './plik.mjs';

const URL_ = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const text = (body: string, status = 200) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return text('Ten adres jest dla skrótu „Do Domownika”.', 405);
  const k = new URL(req.url).searchParams.get('k') ?? req.headers.get('x-klucz') ?? '';
  if (!tokenOk(k)) return text('Skrót nie ma poprawnego klucza. Skopiuj nowy link w Domowniku (Wydatki → Skrót „Do Domownika”).', 401);
  if (Number(req.headers.get('content-length') ?? 0) > MAX_SIZE) return text('Plik jest za duży (do 4 MB).', 413);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) return text('Nie dostałem pliku. Udostępnij paragon (PDF albo zrzut ekranu) do skrótu.', 400);
  if (bytes.length > MAX_SIZE) return text('Plik jest za duży (do 4 MB).', 413);
  const type = sniff(bytes);
  if (!type) return text('To nie wygląda na paragon (PDF, JSON z Biedronki albo zdjęcie).', 415);
  try {
    const r = await fetch(`${URL_}/rest/v1/rpc/inbox_add`, {
      method: 'POST',
      headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_hash: await sha256hex(k), p_kind: type.kind, p_mime: type.mime, p_data: b64(bytes), p_size: bytes.length }),
    });
    const out = await r.json().catch(() => null);
    if (!r.ok) {
      const limit = /limit/i.test(JSON.stringify(out ?? ''));
      console.warn('paragon: zapis', r.status, limit ? 'limit' : '');
      return text(limit ? 'W skrzynce czeka już dużo paragonów. Otwórz Domownika, żeby je zapisać.' : 'Nie udało się zapisać. Spróbuj za chwilę.', limit ? 429 : 500);
    }
    if (!out?.ok) return text('Ten skrót jest już nieaktywny. Skopiuj nowy link w Domowniku (Wydatki → Skrót „Do Domownika”).', 401);
    return text('Paragon jest w Domowniku. Zapisze się sam przy najbliższym otwarciu aplikacji.');
  } catch (e) {
    console.error('paragon:', String((e as Error)?.message ?? e));
    return text('Nie udało się zapisać. Spróbuj za chwilę.', 500);
  }
});
