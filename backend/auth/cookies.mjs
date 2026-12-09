/*
  Разбор и сериализация HTTP cookies для сессий админки, CSRF и passkey challenge.
*/
export function parseCookies(cookieHeader) {
  const result = {};
  const raw = String(cookieHeader || '');
  if (!raw) return result;

  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

export function serializeCookie(
  name,
  value,
  { httpOnly = false, sameSite = 'Lax', secure = false, path = '/', maxAge } = {},
) {
  const parts = [`${name}=${encodeURIComponent(String(value ?? ''))}`, `Path=${path}`];
  if (Number.isFinite(maxAge)) {
    parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  }
  if (httpOnly) parts.push('HttpOnly');
  if (sameSite) parts.push(`SameSite=${sameSite}`);
  if (secure) parts.push('Secure');
  return parts.join('; ');
}
