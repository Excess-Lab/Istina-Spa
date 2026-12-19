/*
  Серверная криптографическая верификация WebAuthn / Passkeys (FIDO2).

  Реализована на встроенном модуле node:crypto без внешних зависимостей:
  - минимальный строгий CBOR-декодер для attestationObject и COSE_Key;
  - поддержка алгоритмов ES256 (ECDSA P-256, alg -7), EdDSA (Ed25519, alg -8)
    и RS256 (RSA PKCS1-v1_5, alg -257);
  - проверка clientDataJSON (type, challenge, origin), rpIdHash (SHA-256),
    флагов UP (User Present) и UV (User Verified — биометрия/PIN);
  - защита от клонирования ключа по монотонному signCount.
*/
import { createHash, createPublicKey, timingSafeEqual, verify as cryptoVerify } from 'node:crypto';
import { safeEqual } from '../crypto/index.mjs';

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;
const FLAG_AT = 0x40;

export const SUPPORTED_PUBKEY_PARAMS = Object.freeze([
  { type: 'public-key', alg: -7 }, // ES256 (P-256)
  { type: 'public-key', alg: -8 }, // EdDSA (Ed25519)
  { type: 'public-key', alg: -257 }, // RS256 (RSA)
]);

export function fromBase64Url(input) {
  const str = String(input || '').trim();
  if (!str) return Buffer.alloc(0);
  const padLen = (4 - (str.length % 4)) % 4;
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(base64, 'base64');
}

export function toBase64Url(buf) {
  return Buffer.from(buf).toString('base64url');
}

/**
 * Минимальный строгий CBOR-декодер (RFC 8949) для WebAuthn attestationObject и COSE_Key.
 * Возвращает { value, offset }.
 */
export function decodeCbor(buf, startOffset = 0, depth = 0) {
  if (depth > 16) throw new Error('CBOR nesting limit exceeded.');
  if (startOffset >= buf.length) throw new Error('Unexpected end of CBOR buffer.');

  const initial = buf[startOffset];
  const major = initial >> 5;
  const info = initial & 0x1f;
  let offset = startOffset + 1;

  function readUint(addInfo) {
    if (addInfo < 24) return addInfo;
    if (addInfo === 24) {
      if (offset + 1 > buf.length) throw new Error('Truncated CBOR uint8.');
      const val = buf[offset];
      offset += 1;
      return val;
    }
    if (addInfo === 25) {
      if (offset + 2 > buf.length) throw new Error('Truncated CBOR uint16.');
      const val = buf.readUInt16BE(offset);
      offset += 2;
      return val;
    }
    if (addInfo === 26) {
      if (offset + 4 > buf.length) throw new Error('Truncated CBOR uint32.');
      const val = buf.readUInt32BE(offset);
      offset += 4;
      return val;
    }
    throw new Error('Unsupported CBOR integer length.');
  }

  if (major === 0) {
    return { value: readUint(info), offset };
  }
  if (major === 1) {
    return { value: -1 - readUint(info), offset };
  }
  if (major === 2) {
    const len = readUint(info);
    if (offset + len > buf.length) throw new Error('Truncated CBOR byte string.');
    const slice = buf.subarray(offset, offset + len);
    return { value: Buffer.from(slice), offset: offset + len };
  }
  if (major === 3) {
    const len = readUint(info);
    if (offset + len > buf.length) throw new Error('Truncated CBOR text string.');
    const text = buf.toString('utf8', offset, offset + len);
    return { value: text, offset: offset + len };
  }
  if (major === 4) {
    const count = readUint(info);
    if (count > 1024) throw new Error('CBOR array too large.');
    const arr = [];
    for (let i = 0; i < count; i += 1) {
      const item = decodeCbor(buf, offset, depth + 1);
      arr.push(item.value);
      offset = item.offset;
    }
    return { value: arr, offset };
  }
  if (major === 5) {
    const count = readUint(info);
    if (count > 1024) throw new Error('CBOR map too large.');
    const map = new Map();
    for (let i = 0; i < count; i += 1) {
      const key = decodeCbor(buf, offset, depth + 1);
      offset = key.offset;
      const val = decodeCbor(buf, offset, depth + 1);
      offset = val.offset;
      map.set(key.value, val.value);
    }
    return { value: map, offset };
  }
  if (major === 7) {
    if (info === 20) return { value: false, offset };
    if (info === 21) return { value: true, offset };
    if (info === 22) return { value: null, offset };
  }

  throw new Error(`Unsupported CBOR major type ${major}.`);
}

function coseKeyToJwk(coseMap) {
  if (!(coseMap instanceof Map)) {
    throw new Error('Invalid COSE_Key structure.');
  }
  const kty = coseMap.get(1);
  const alg = coseMap.get(3);

  // EC2 (P-256 + ES256)
  if (kty === 2 && alg === -7) {
    const crv = coseMap.get(-1);
    const x = coseMap.get(-2);
    const y = coseMap.get(-3);
    if (crv !== 1 || !Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) {
      throw new Error('Invalid EC2 P-256 COSE_Key.');
    }
    return {
      kty: 'EC',
      crv: 'P-256',
      alg: 'ES256',
      x: toBase64Url(x),
      y: toBase64Url(y),
    };
  }

  // OKP (Ed25519 + EdDSA)
  if (kty === 1 && alg === -8) {
    const crv = coseMap.get(-1);
    const x = coseMap.get(-2);
    if (crv !== 6 || !Buffer.isBuffer(x) || x.length !== 32) {
      throw new Error('Invalid Ed25519 COSE_Key.');
    }
    return {
      kty: 'OKP',
      crv: 'Ed25519',
      alg: 'EdDSA',
      x: toBase64Url(x),
    };
  }

  // RSA (RS256)
  if (kty === 3 && alg === -257) {
    const n = coseMap.get(-1);
    const e = coseMap.get(-2);
    if (!Buffer.isBuffer(n) || !Buffer.isBuffer(e) || n.length < 256) {
      throw new Error('Invalid RSA RS256 COSE_Key.');
    }
    return {
      kty: 'RSA',
      alg: 'RS256',
      n: toBase64Url(n),
      e: toBase64Url(e),
    };
  }

  throw new Error(`Unsupported COSE key type=${kty} alg=${alg}.`);
}

function parseClientDataJson(clientDataB64Url, { expectedType, expectedChallenge, allowedOrigins }) {
  const rawBuf = fromBase64Url(clientDataB64Url);
  if (!rawBuf.length) throw new Error('Missing clientDataJSON.');

  let parsed;
  try {
    parsed = JSON.parse(rawBuf.toString('utf8'));
  } catch {
    throw new Error('Malformed clientDataJSON.');
  }

  if (parsed.type !== expectedType) {
    throw new Error('Invalid WebAuthn ceremony type.');
  }
  if (!parsed.challenge || !safeEqual(String(parsed.challenge), String(expectedChallenge))) {
    throw new Error('WebAuthn challenge mismatch.');
  }

  const origin = String(parsed.origin || '');
  const origins = Array.isArray(allowedOrigins) ? allowedOrigins : [allowedOrigins];
  if (!origins.some((o) => o && safeEqual(origin, String(o)))) {
    throw new Error('WebAuthn origin mismatch.');
  }

  if (parsed.crossOrigin === true) {
    throw new Error('Cross-origin WebAuthn is not allowed.');
  }

  return rawBuf;
}

function parseAuthenticatorData(authDataBuf, expectedRpId) {
  if (!Buffer.isBuffer(authDataBuf) || authDataBuf.length < 37) {
    throw new Error('Invalid authenticatorData length.');
  }

  const rpIdHash = authDataBuf.subarray(0, 32);
  const expectedHash = createHash('sha256').update(String(expectedRpId), 'utf8').digest();
  if (!timingSafeEqual(rpIdHash, expectedHash)) {
    throw new Error('WebAuthn rpIdHash mismatch.');
  }

  const flags = authDataBuf[32];
  if ((flags & FLAG_UP) === 0) {
    throw new Error('WebAuthn User Present (UP) flag is required.');
  }
  if ((flags & FLAG_UV) === 0) {
    throw new Error('WebAuthn User Verification (UV) is required.');
  }

  const counter = authDataBuf.readUInt32BE(33);
  return { flags, counter, rest: authDataBuf.subarray(37) };
}

export function verifyRegistrationResponse({
  credential,
  expectedChallenge,
  expectedOrigin,
  expectedRpId,
}) {
  if (!credential || typeof credential !== 'object') {
    throw new Error('Credential payload is required.');
  }
  const response = credential.response || {};
  parseClientDataJson(response.clientDataJSON, {
    expectedType: 'webauthn.create',
    expectedChallenge,
    allowedOrigins: expectedOrigin,
  });

  const attestationBuf = fromBase64Url(response.attestationObject);
  if (!attestationBuf.length) {
    throw new Error('Missing attestationObject.');
  }

  const { value: attObj } = decodeCbor(attestationBuf, 0);
  if (!(attObj instanceof Map)) {
    throw new Error('Invalid attestationObject.');
  }
  const authData = attObj.get('authData');
  const parsedAuth = parseAuthenticatorData(authData, expectedRpId);
  if ((parsedAuth.flags & FLAG_AT) === 0) {
    throw new Error('Attested credential data flag (AT) is missing.');
  }

  const rest = parsedAuth.rest;
  if (rest.length < 18) {
    throw new Error('Truncated attestedCredentialData.');
  }
  // 16 байт AAGUID + 2 байта длины credentialId
  const credIdLen = rest.readUInt16BE(16);
  if (credIdLen === 0 || 18 + credIdLen > rest.length) {
    throw new Error('Invalid attested credentialId length.');
  }

  const credIdBuf = rest.subarray(18, 18 + credIdLen);
  const credentialId = toBase64Url(credIdBuf);
  if (credential.id && !safeEqual(String(credential.id), credentialId)) {
    throw new Error('Credential ID mismatch.');
  }

  const coseSlice = rest.subarray(18 + credIdLen);
  const { value: coseMap } = decodeCbor(coseSlice, 0);
  const jwk = coseKeyToJwk(coseMap);

  // Проверяем, что Node.js принимает импортированный публичный ключ
  createPublicKey({ key: jwk, format: 'jwk' });

  const transports = Array.isArray(response.transports)
    ? response.transports.map((t) => String(t).slice(0, 32)).filter(Boolean).slice(0, 8)
    : [];

  return {
    credentialId,
    publicKeyJwk: jwk,
    counter: parsedAuth.counter,
    transports,
  };
}

export function verifyAuthenticationResponse({
  credential,
  expectedChallenge,
  expectedOrigin,
  expectedRpId,
  storedPublicKeyJwk,
  storedCounter = 0,
}) {
  if (!credential || typeof credential !== 'object') {
    throw new Error('Credential payload is required.');
  }
  const response = credential.response || {};
  const clientDataBuf = parseClientDataJson(response.clientDataJSON, {
    expectedType: 'webauthn.get',
    expectedChallenge,
    allowedOrigins: expectedOrigin,
  });

  const authDataBuf = fromBase64Url(response.authenticatorData);
  const parsedAuth = parseAuthenticatorData(authDataBuf, expectedRpId);

  const signatureBuf = fromBase64Url(response.signature);
  if (!signatureBuf.length) {
    throw new Error('Missing WebAuthn signature.');
  }

  const jwk = typeof storedPublicKeyJwk === 'string' ? JSON.parse(storedPublicKeyJwk) : storedPublicKeyJwk;
  const keyObject = createPublicKey({ key: jwk, format: 'jwk' });

  const clientDataHash = createHash('sha256').update(clientDataBuf).digest();
  const signedData = Buffer.concat([authDataBuf, clientDataHash]);

  const hashAlg = jwk.kty === 'OKP' ? null : 'sha256';
  const valid = cryptoVerify(hashAlg, signedData, keyObject, signatureBuf);
  if (!valid) {
    throw new Error('Invalid WebAuthn signature.');
  }

  const prevCounter = Number(storedCounter || 0);
  const nextCounter = parsedAuth.counter;
  if ((prevCounter > 0 || nextCounter > 0) && nextCounter <= prevCounter) {
    throw new Error('Passkey counter regression detected.');
  }

  return {
    verified: true,
    newCounter: nextCounter,
  };
}
