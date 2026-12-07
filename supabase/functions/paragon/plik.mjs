// Rozpoznanie pliku ze skrótu po pierwszych bajtach (nie ufamy nagłówkowi Content-Type).
export const MAX_SIZE = 4_500_000;
export function sniff(b) {
  const at = (i, ...xs) => xs.every((x, k) => b[i + k] === x);
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return { kind: 'pdf', mime: 'application/pdf' };            // %PDF
  if (at(0, 0xff, 0xd8, 0xff)) return { kind: 'image', mime: 'image/jpeg' };
  if (at(0, 0x89, 0x50, 0x4e, 0x47)) return { kind: 'image', mime: 'image/png' };
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return { kind: 'image', mime: 'image/webp' };
  if (at(4, 0x66, 0x74, 0x79, 0x70)) {                                                            // ....ftyp (HEIC z iPhone'a)
    const brand = String.fromCharCode(...b.slice(8, 12));
    if (/^(heic|heix|hevc|mif1|msf1|heim|heis)$/.test(brand)) return { kind: 'image', mime: 'image/heic' };
  }
  // JSON (e-paragon z Biedronki): poprawny JSON z obiektem albo listą na początku
  let i = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? 3 : 0;
  while (i < b.length && (b[i] === 0x20 || b[i] === 0x0a || b[i] === 0x0d || b[i] === 0x09)) i++;
  if (b[i] === 0x7b || b[i] === 0x5b) {
    try { JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(i))); return { kind: 'json', mime: 'application/json' }; } catch { }
  }
  return null;
}
// klucz skrótu: „dmk_” + 48 znaków hex
export const tokenOk = t => /^dmk_[0-9a-f]{48}$/.test(t || '');
export function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
export async function sha256hex(t) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(x => x.toString(16).padStart(2, '0')).join(''); }
