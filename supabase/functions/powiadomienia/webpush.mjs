// Web Push bez bibliotek: szyfrowanie treści (RFC 8291, aes128gcm) i podpis VAPID (RFC 8292) na WebCrypto.
// Działa tak samo w Deno (funkcja Supabase) i w Node (testy).
const enc = new TextEncoder();
export const b64u = buf => { let s = ''; for (const b of new Uint8Array(buf)) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const ub64 = s => { s = String(s).replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), c => c.charCodeAt(0)); };
const concat = (...a) => { const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length; } return out; };
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}
// HKDF-SHA256 (wynik do 32 bajtów wystarcza: jeden blok)
async function hkdf(salt, ikm, info, len) { const prk = await hmac(salt, ikm); return (await hmac(prk, concat(info, new Uint8Array([1])))).slice(0, len); }

export async function encrypt(payload, p256dh, auth, opts = {}) {
  const uaPub = ub64(p256dh), secret = ub64(auth), salt = opts.salt || crypto.getRandomValues(new Uint8Array(16));
  if (uaPub.length !== 65 || secret.length !== 16) throw new Error('Nieprawidłowe klucze subskrypcji');
  const kp = opts.local || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, kp.privateKey, 256));
  const ikm = await hkdf(secret, shared, concat(enc.encode('WebPush: info\0'), uaPub, asPub), 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(enc.encode(payload), new Uint8Array([2]))));
  return concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([asPub.length]), asPub, ct); // rs = 4096
}

export async function vapidAuth(endpoint, { subject, publicKey, privateKey }) {
  const aud = new URL(endpoint).origin, exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), body = b64u(enc.encode(JSON.stringify({ aud, exp, sub: subject })));
  const pub = ub64(publicKey);
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: privateKey, ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(head + '.' + body));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${publicKey}`;
}

// tylko usługi push przeglądarek (to samo ograniczenie jest w bazie)
export const PUSH_HOST = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\/[A-Za-z0-9_:/.=+%-]+$/;

export async function sendPush(sub, payload, vapid, fetchFn = fetch) {
  if (!PUSH_HOST.test(sub.endpoint)) return 400;
  const body = await encrypt(payload, sub.p256dh, sub.auth);
  const r = await fetchFn(sub.endpoint, {
    method: 'POST', body,
    headers: { Authorization: await vapidAuth(sub.endpoint, vapid), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '43200', Urgency: 'normal' },
  });
  try { await r.arrayBuffer(); } catch { }
  return r.status;
}

// treść porannego powiadomienia z danych push_due
export function compose(x) {
  const parts = [];
  const t = x.tasks;
  if (t?.n) { const ts = t.titles || []; parts.push(`Zadania: ${ts.join(', ')}${t.n > ts.length ? ` i ${t.n - ts.length} więcej` : ''}`); }
  if (x.meals?.length) parts.push(`Obiad: ${x.meals.join(', ')}`);
  if (x.freezer) parts.push(`Zamrażarka: ${x.freezer} ${x.freezer === 1 ? 'pudełko' : x.freezer < 5 ? 'pudełka' : 'pudełek'} do zjedzenia wkrótce`);
  if (x.feedback) parts.push(`Nowe zgłoszenia użytkowników: ${x.feedback}`);
  if (!parts.length) return null;
  return { title: 'Domownik · dziś', body: parts.join('\n'), url: './#dzis', tag: 'dzis' };
}
