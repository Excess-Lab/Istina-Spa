/*
  Unit-тесты криптографической подсистемы backend/crypto/.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOtpAuthUri,
  computeBlindIndex,
  computeBlindIndexCandidates,
  createKeyRing,
  createTotpVerifier,
  decryptField,
  decryptJson,
  encryptField,
  encryptJson,
  expandKuznyechikKey,
  formatPhone,
  generateMasterKey,
  generateTotpCode,
  generateTotpSecret,
  hashAuditValue,
  hashPassword,
  isScryptHash,
  kuznyechikEncryptBlock,
  needsReencrypt,
  normalizePhone,
  reencryptField,
  signToken,
  verifyPassword,
  verifyToken,
} from '../backend/crypto/index.mjs';

test('KeyRing разделяет ключи по доменам и поддерживает ротацию kid', () => {
  const keyV1 = generateMasterKey('v1');
  const keyV2 = generateMasterKey('v2');
  const ringV1 = createKeyRing({ masterKey: keyV1 });

  const kPii = ringV1.deriveSubkey('pii-encryption');
  const kBidx = ringV1.deriveSubkey('blind-index');
  const kSess = ringV1.deriveSubkey('session-signing');
  assert.notEqual(kPii.toString('hex'), kBidx.toString('hex'));
  assert.notEqual(kPii.toString('hex'), kSess.toString('hex'));

  const encryptedV1 = encryptField(ringV1, '+79061234567', { aad: 'clients:phone:42' });
  assert.match(encryptedV1, /^enc:v2gost:v1:/);

  const ringV2 = createKeyRing({ masterKey: keyV2, previousKeys: [keyV1] });
  assert.equal(needsReencrypt(ringV2, encryptedV1), true);
  assert.equal(decryptField(ringV2, encryptedV1, { aad: 'clients:phone:42' }), '+79061234567');

  const reencrypted = reencryptField(ringV2, encryptedV1, { aad: 'clients:phone:42' });
  assert.match(reencrypted, /^enc:v2gost:v2:/);
  assert.equal(needsReencrypt(ringV2, reencrypted), false);
  assert.equal(decryptField(ringV2, reencrypted, { aad: 'clients:phone:42' }), '+79061234567');
});

test('AES-256-GCM отклоняет подмену AAD и повреждённый шифротекст', () => {
  const ring = createKeyRing({ masterKey: generateMasterKey('v1') });
  const env = encryptJson(ring, { allergy: 'лаванда' }, { aad: 'submission_answers:1:q1', cipherSuite: 'aes-256-gcm' });
  assert.deepEqual(decryptJson(ring, env, { aad: 'submission_answers:1:q1' }), { allergy: 'лаванда' });

  assert.throws(
    () => decryptJson(ring, env, { aad: 'submission_answers:2:q1' }),
    /Unsupported state or unable to authenticate data/,
  );

  const tampered = `${env.slice(0, -2)}AA`;
  assert.throws(() => decryptField(ring, tampered, { aad: 'submission_answers:1:q1' }));
});

test('нормализация телефона, слепой индекс и кандидаты при ротации', () => {
  assert.equal(normalizePhone('+7 (906) 123-45-67'), '79061234567');
  assert.equal(normalizePhone('8 906 123 45 67'), '79061234567');
  assert.equal(normalizePhone('9061234567'), '79061234567');
  assert.equal(normalizePhone('12345'), null);
  assert.equal(formatPhone('79061234567'), '+7 906 123 45 67');

  const k1 = generateMasterKey('v1');
  const k2 = generateMasterKey('v2');
  const ring1 = createKeyRing({ masterKey: k1 });
  const ring2 = createKeyRing({ masterKey: k2, previousKeys: [k1] });

  const oldIdx = computeBlindIndex(ring1, '79061234567', { context: 'clients:phone' });
  const candidates = computeBlindIndexCandidates(ring2, '79061234567', { context: 'clients:phone' });
  assert.equal(candidates.length, 2);
  assert.ok(candidates.includes(oldIdx));

  const h1 = hashAuditValue(ring1, '127.0.0.1', { context: 'audit:ip' });
  const h2 = hashAuditValue(ring1, '127.0.0.1', { context: 'audit:ip' });
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
});

test('scrypt-хеш пароля и проверка', () => {
  const hash = hashPassword('super-secret-pass');
  assert.equal(isScryptHash(hash), true);
  assert.equal(verifyPassword('super-secret-pass', hash), true);
  assert.equal(verifyPassword('wrong-pass', hash), false);

  const colonHash = hash.replaceAll('$', ':');
  assert.equal(isScryptHash(colonHash), true);
  assert.equal(verifyPassword('super-secret-pass', colonHash), true);
  assert.equal(verifyPassword('wrong-pass', colonHash), false);
});

test('TOTP RFC 6238 и защита от повторного использования кода', () => {
  const secret = generateTotpSecret();
  const uri = buildOtpAuthUri({ secret, accountName: 'admin@istinaspa.ru' });
  assert.match(uri, /^otpauth:\/\/totp\//);

  const now = 1_700_000_000_000;
  const code = generateTotpCode(secret, now);
  assert.match(code, /^\d{6}$/);

  const verifier = createTotpVerifier({ window: 1, replayTtlMs: 120_000 });
  assert.equal(verifier.verify(secret, code, now), true);
  // Повторное предъявление того же кода отклоняется
  assert.equal(verifier.verify(secret, code, now + 5_000), false);
  // Неверный код отклоняется
  assert.equal(verifier.verify(secret, '000000', now), false);
});

test('подписанные токены проверяют подпись, purpose и TTL', () => {
  const ring = createKeyRing({ masterKey: generateMasterKey('v1') });
  const now = 1_700_000_000_000;
  const tok = signToken(ring, { email: 'admin@istinaspa.ru' }, { purpose: 'admin_session', ttlMs: 60_000, nowMs: now });

  const ok = verifyToken(ring, tok, { expectedPurpose: 'admin_session', nowMs: now + 10_000 });
  assert.equal(ok?.email, 'admin@istinaspa.ru');

  assert.equal(verifyToken(ring, tok, { expectedPurpose: 'other_purpose', nowMs: now + 10_000 }), null);
  assert.equal(verifyToken(ring, tok, { expectedPurpose: 'admin_session', nowMs: now + 61_000 }), null);
  assert.equal(verifyToken(ring, `${tok}x`, { expectedPurpose: 'admin_session', nowMs: now + 10_000 }), null);
});

test('ГОСТ Р 34.12-2015 «Кузнечик» совпадает с официальным контрольным вектором RFC 7801 и защищает AAD', () => {
  const key = Buffer.from(
    '8899aabbccddeeff0011223344556677fedcba98765432100123456789abcdef',
    'hex',
  );
  const pt = Buffer.from('1122334455667700ffeeddccbbaa9988', 'hex');
  const expectedCt = '7f679d90bebc24305a468d42b9d4edcd';

  const roundKeys = expandKuznyechikKey(key);
  const ct = kuznyechikEncryptBlock(roundKeys, pt);
  assert.equal(ct.toString('hex'), expectedCt);

  const ring = createKeyRing({ masterKey: generateMasterKey('v1') });
  const gostEnv = encryptField(ring, 'Истина СПА — +79991234567', { aad: 'clients:phone:7', cipherSuite: 'kuznyechik' });
  assert.ok(gostEnv.startsWith('enc:v2gost:v1:'));
  assert.equal(decryptField(ring, gostEnv, { aad: 'clients:phone:7' }), 'Истина СПА — +79991234567');
  assert.throws(() => decryptField(ring, gostEnv, { aad: 'clients:phone:8' }));

  const aesEnv = encryptField(ring, 'legacy-value', { aad: 'clients:note:1', cipherSuite: 'aes-256-gcm' });
  assert.ok(aesEnv.startsWith('enc:v1:v1:'));
  assert.equal(decryptField(ring, aesEnv, { aad: 'clients:note:1' }), 'legacy-value');
});
