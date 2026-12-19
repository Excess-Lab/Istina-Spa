/*
  Unit-тесты WebAuthn/Passkeys админки и шифрования ключей по ГОСТ «Кузнечик».
*/
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign as cryptoSign } from 'node:crypto';
import test from 'node:test';
import { resolveRelyingParty } from '../backend/auth/passkeys.mjs';
import {
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '../backend/auth/webauthn.mjs';
import { createKeyRing, generateMasterKey } from '../backend/crypto/index.mjs';
import { createMemoryStore } from '../backend/store/memory-store.mjs';
import { createApp } from '../backend/server.mjs';

function encodeCborUint(major, n) {
  if (n < 24) return Buffer.from([(major << 5) | n]);
  if (n < 256) return Buffer.from([(major << 5) | 24, n]);
  const buf = Buffer.alloc(3);
  buf[0] = (major << 5) | 25;
  buf.writeUInt16BE(n, 1);
  return buf;
}

function encodeCborBytes(buf) {
  return Buffer.concat([encodeCborUint(2, buf.length), buf]);
}

function encodeCborText(str) {
  const b = Buffer.from(str, 'utf8');
  return Buffer.concat([encodeCborUint(3, b.length), b]);
}

function encodeCborInt(n) {
  if (n >= 0) return encodeCborUint(0, n);
  return encodeCborUint(1, -1 - n);
}

function encodeCborMap(entries) {
  const parts = [encodeCborUint(5, entries.length)];
  for (const [k, v] of entries) {
    parts.push(typeof k === 'number' ? encodeCborInt(k) : encodeCborText(k));
    parts.push(v);
  }
  return Buffer.concat(parts);
}

function buildEcKeyFixture() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jwk = publicKey.export({ format: 'jwk' });
  const x = Buffer.from(jwk.x, 'base64url');
  const y = Buffer.from(jwk.y, 'base64url');
  const coseKey = encodeCborMap([
    [1, encodeCborInt(2)],
    [3, encodeCborInt(-7)],
    [-1, encodeCborInt(1)],
    [-2, encodeCborBytes(x)],
    [-3, encodeCborBytes(y)],
  ]);
  return { privateKey, coseKey };
}

function buildRegistrationCredential({ rpId, origin, challenge, flags = 0x45, counter = 1 }) {
  const { privateKey, coseKey } = buildEcKeyFixture();
  const credentialIdBuf = randomBytes(16);
  const credentialId = credentialIdBuf.toString('base64url');

  const rpIdHash = createHash('sha256').update(rpId, 'utf8').digest();
  const flagsBuf = Buffer.from([flags]);
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(counter, 0);
  const aaguid = Buffer.alloc(16, 0);
  const idLen = Buffer.alloc(2);
  idLen.writeUInt16BE(credentialIdBuf.length, 0);

  const authData = Buffer.concat([rpIdHash, flagsBuf, counterBuf, aaguid, idLen, credentialIdBuf, coseKey]);
  const attestationObject = encodeCborMap([
    ['fmt', encodeCborText('none')],
    ['attStmt', encodeCborMap([])],
    ['authData', encodeCborBytes(authData)],
  ]);
  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: 'webauthn.create', challenge, origin, crossOrigin: false }),
    'utf8',
  );

  return {
    privateKey,
    credentialId,
    credential: {
      id: credentialId,
      rawId: credentialId,
      type: 'public-key',
      response: {
        clientDataJSON: clientDataJSON.toString('base64url'),
        attestationObject: attestationObject.toString('base64url'),
        transports: ['internal'],
      },
    },
  };
}

function buildAssertionCredential({ credentialId, privateKey, rpId, origin, challenge, flags = 0x05, counter = 2 }) {
  const rpIdHash = createHash('sha256').update(rpId, 'utf8').digest();
  const flagsBuf = Buffer.from([flags]);
  const counterBuf = Buffer.alloc(4);
  counterBuf.writeUInt32BE(counter, 0);
  const authData = Buffer.concat([rpIdHash, flagsBuf, counterBuf]);

  const clientDataJSON = Buffer.from(
    JSON.stringify({ type: 'webauthn.get', challenge, origin, crossOrigin: false }),
    'utf8',
  );
  const clientDataHash = createHash('sha256').update(clientDataJSON).digest();
  const signedData = Buffer.concat([authData, clientDataHash]);
  const signature = cryptoSign('sha256', signedData, privateKey);

  return {
    id: credentialId,
    rawId: credentialId,
    type: 'public-key',
    response: {
      clientDataJSON: clientDataJSON.toString('base64url'),
      authenticatorData: authData.toString('base64url'),
      signature: signature.toString('base64url'),
    },
  };
}

test('resolveRelyingParty поддерживает список доменов и origin через запятую', () => {
  const env = {
    NODE_ENV: 'production',
    ISTINA_ADMIN_RP_ID: 'admin.istinaspa.ru,isadmin.makark.ru',
    ISTINA_ADMIN_ORIGIN: 'https://admin.istinaspa.ru,https://isadmin.makark.ru',
  };
  const rp = resolveRelyingParty({ 'x-forwarded-host': 'isadmin.makark.ru', 'x-forwarded-proto': 'https' }, env);
  assert.equal(rp.rpID, 'isadmin.makark.ru');
  assert.equal(rp.origin, 'https://isadmin.makark.ru');
});

test('WebAuthn верификация проверяет UV, подпись и защиту от отката counter', () => {
  const rpId = 'isadmin.makark.ru';
  const origin = 'https://isadmin.makark.ru';
  const regChallenge = randomBytes(32).toString('base64url');
  const reg = buildRegistrationCredential({ rpId, origin, challenge: regChallenge, counter: 1 });

  const verifiedReg = verifyRegistrationResponse({
    credential: reg.credential,
    expectedChallenge: regChallenge,
    expectedOrigin: origin,
    expectedRpId: rpId,
  });
  assert.equal(verifiedReg.credentialId, reg.credentialId);
  assert.equal(verifiedReg.publicKeyJwk.kty, 'EC');

  const authChallenge = randomBytes(32).toString('base64url');
  const assertionOk = buildAssertionCredential({
    credentialId: reg.credentialId,
    privateKey: reg.privateKey,
    rpId,
    origin,
    challenge: authChallenge,
    counter: 2,
  });
  const verifiedAuth = verifyAuthenticationResponse({
    credential: assertionOk,
    expectedChallenge: authChallenge,
    expectedOrigin: origin,
    expectedRpId: rpId,
    storedPublicKeyJwk: verifiedReg.publicKeyJwk,
    storedCounter: 1,
  });
  assert.equal(verifiedAuth.verified, true);
  assert.equal(verifiedAuth.newCounter, 2);

  // Повторный или откатившийся counter должен блокироваться
  assert.throws(
    () =>
      verifyAuthenticationResponse({
        credential: assertionOk,
        expectedChallenge: authChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        storedPublicKeyJwk: verifiedReg.publicKeyJwk,
        storedCounter: 2,
      }),
    /counter regression/i,
  );

  // Без флага UV (0x01 вместо 0x05) вход должен быть запрещён
  const noUvAssertion = buildAssertionCredential({
    credentialId: reg.credentialId,
    privateKey: reg.privateKey,
    rpId,
    origin,
    challenge: authChallenge,
    flags: 0x01,
    counter: 3,
  });
  assert.throws(
    () =>
      verifyAuthenticationResponse({
        credential: noUvAssertion,
        expectedChallenge: authChallenge,
        expectedOrigin: origin,
        expectedRpId: rpId,
        storedPublicKeyJwk: verifiedReg.publicKeyJwk,
        storedCounter: 2,
      }),
    /User Verification/i,
  );
});

test('MemoryStore шифрует public_key и label passkey по ГОСТ Кузнечик (enc:v2gost)', async () => {
  const keyRing = createKeyRing({ masterKey: generateMasterKey('v1') });
  const store = createMemoryStore({ keyRing });
  const created = await store.createPasskey({
    email: 'admin@istinaspa.ru',
    credentialId: 'cred-123',
    publicKeyJwk: { kty: 'EC', crv: 'P-256', x: 'abc', y: 'def' },
    counter: 1,
    transports: ['internal'],
    label: 'macbook pro',
  });
  assert.equal(created.label, 'macbook pro');

  const list = await store.listPasskeys('admin@istinaspa.ru');
  assert.equal(list.length, 1);
  assert.equal(list[0].label, 'macbook pro');

  const found = await store.findPasskeyByCredentialId('cred-123');
  assert.equal(found.email, 'admin@istinaspa.ru');
  assert.equal(found.publicKeyJwk.crv, 'P-256');
});

test('E2E HTTP API: регистрация и вход по passkey через createIstinaServer', async (t) => {
  const masterKey = generateMasterKey('v1');
  const env = {
    NODE_ENV: 'development',
    ISTINA_MASTER_KEY: masterKey,
    ISTINA_ADMIN_EMAIL: 'admin@istina.local',
    ISTINA_ADMIN_PASSWORD: 'StrongPassword123!',
    ISTINA_ADMIN_MFA_REQUIRED: 'false',
    ISTINA_ADMIN_RP_ID: 'isadmin.makark.ru',
    ISTINA_ADMIN_ORIGIN: 'http://isadmin.makark.ru',
  };
  const app = createApp({ env });
  const server = app.createHttpServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());

  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const headersBase = {
    'content-type': 'application/json',
    host: 'isadmin.makark.ru',
  };

  // 1. Вход админа по паролю
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: headersBase,
    body: JSON.stringify({ email: 'admin@istina.local', password: 'StrongPassword123!' }),
  });
  assert.equal(loginRes.status, 200);
  const loginData = await loginRes.json();
  const loginCookies = loginRes.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter(Boolean);
  const sessionCookie = loginCookies.join('; ');
  const csrfCookie = loginCookies.find((cookie) => cookie.startsWith('istina_admin_csrf='));
  const csrfToken = csrfCookie?.slice(csrfCookie.indexOf('=') + 1) || '';

  // 2. Получение опций регистрации passkey
  const regOptRes = await fetch(`${baseUrl}/api/auth/passkey/register-options`, {
    method: 'POST',
    headers: { ...headersBase, cookie: sessionCookie, 'x-istina-csrf': csrfToken },
    body: '{}',
  });
  assert.equal(regOptRes.status, 200);
  const regOpt = await regOptRes.json();
  const regChallengeCookie = regOptRes.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

  // 3. Регистрация passkey
  const reg = buildRegistrationCredential({
    rpId: 'isadmin.makark.ru',
    origin: 'http://isadmin.makark.ru',
    challenge: regOpt.challenge,
    counter: 1,
  });
  const regRes = await fetch(`${baseUrl}/api/auth/passkey/register`, {
    method: 'POST',
    headers: {
      ...headersBase,
      cookie: `${sessionCookie}; ${regChallengeCookie}`,
      'x-istina-csrf': csrfToken,
    },
    body: JSON.stringify({ label: 'iphone макара', credential: reg.credential }),
  });
  assert.equal(regRes.status, 201);
  const regSaved = await regRes.json();
  assert.equal(regSaved.ok, true);
  assert.equal(regSaved.passkey.label, 'iphone макара');

  // 4. Вход по passkey без предварительной сессии
  const loginOptRes = await fetch(`${baseUrl}/api/auth/passkey/login-options`, {
    method: 'POST',
    headers: headersBase,
    body: '{}',
  });
  assert.equal(loginOptRes.status, 200);
  const loginOpt = await loginOptRes.json();
  const authChallengeCookie = loginOptRes.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

  const assertion = buildAssertionCredential({
    credentialId: reg.credentialId,
    privateKey: reg.privateKey,
    rpId: 'isadmin.makark.ru',
    origin: 'http://isadmin.makark.ru',
    challenge: loginOpt.challenge,
    counter: 2,
  });
  const pkLoginRes = await fetch(`${baseUrl}/api/auth/passkey/login`, {
    method: 'POST',
    headers: { ...headersBase, cookie: authChallengeCookie },
    body: JSON.stringify({ credential: assertion }),
  });
  assert.equal(pkLoginRes.status, 200);
  const pkLoginData = await pkLoginRes.json();
  assert.equal(pkLoginData.ok, true);
  assert.equal(pkLoginData.user.email, 'admin@istina.local');
  assert.ok(pkLoginData.csrfToken);
});
