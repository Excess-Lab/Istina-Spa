/*
  Слепые индексы (Blind Index) и ключевое хеширование для аудит-логов.

  Позволяет искать точные совпадения по зашифрованным полям (телефон, email)
  в PostgreSQL без хранения открытого текста и без уязвимости к перебору
  радужными таблицами (как у простого SHA-256 по 10-значному телефону).
*/
import { createHmac } from 'node:crypto';

const BIDX_SCHEME = 'bidx';
const BIDX_VERSION = 'v1';

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (!digits) return null;

  if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) {
    return `7${digits.slice(1)}`;
  }
  if (digits.length === 10 && digits.startsWith('9')) {
    return `7${digits}`;
  }
  return null;
}

export function formatPhone(normalized) {
  const digits = normalizePhone(normalized);
  if (!digits) return String(normalized || '');
  return `+7 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9, 11)}`;
}

export function normalizeEmail(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  return clean || null;
}

export function computeBlindIndex(keyRing, value, { context = 'generic', kid = keyRing.currentKid } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const key = keyRing.deriveSubkey('blind-index', kid);
  const digest = createHmac('sha256', key)
    .update(`${context}:${text}`)
    .digest('base64url');
  return `${BIDX_SCHEME}:${BIDX_VERSION}:${kid}:${digest}`;
}

export function computeBlindIndexCandidates(keyRing, value, { context = 'generic' } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return [];
  return keyRing.allKids.map((kid) => computeBlindIndex(keyRing, text, { context, kid }));
}

export function hashAuditValue(keyRing, value, { context = 'audit', kid = keyRing.currentKid } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const key = keyRing.deriveSubkey('audit-hash', kid);
  return createHmac('sha256', key).update(`${context}:${text}`).digest('hex');
}
