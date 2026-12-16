/*
  Реализация блочного шифра ГОСТ Р 34.12-2015 «Кузнечик» (RFC 7801):
  - длина блока: 128 бит (16 байт);
  - длина ключа: 256 бит (32 байта);
  - 10 раундов (S-блок π, линейное преобразование L в GF(2^8) по полиному x^8+x^7+x^6+x+1);
  - режим гаммирования (CTR, ГОСТ Р 34.13-2015) для шифрования данных произвольной длины.

  Покрыто официальным контрольным вектором RFC 7801 / ГОСТ Р 34.12-2015 в tests/crypto.test.mjs.
*/

// Официальная таблица подстановки π (ГОСТ Р 34.12-2015, раздел 5.1.1 / RFC 7801)
const PI = new Uint8Array([
  252, 238, 221, 17, 207, 110, 49, 22, 251, 196, 250, 218, 35, 197, 4, 77,
  233, 119, 240, 219, 147, 46, 153, 186, 23, 54, 241, 187, 20, 205, 95, 193,
  249, 24, 101, 90, 226, 92, 239, 33, 129, 28, 60, 66, 139, 1, 142, 79,
  5, 132, 2, 174, 227, 106, 143, 160, 6, 11, 237, 152, 127, 212, 211, 31,
  235, 52, 44, 81, 234, 200, 72, 171, 242, 42, 104, 162, 253, 58, 206, 204,
  181, 112, 14, 86, 8, 12, 118, 18, 191, 114, 19, 71, 156, 183, 93, 135,
  21, 161, 150, 41, 16, 123, 154, 199, 243, 145, 120, 111, 157, 158, 178, 177,
  50, 117, 25, 61, 255, 53, 138, 126, 109, 84, 198, 128, 195, 189, 13, 87,
  223, 245, 36, 169, 62, 168, 67, 201, 215, 121, 214, 246, 124, 34, 185, 3,
  224, 15, 236, 222, 122, 148, 176, 188, 220, 232, 40, 80, 78, 51, 10, 74,
  167, 151, 96, 115, 30, 0, 98, 68, 26, 184, 56, 130, 100, 159, 38, 65,
  173, 69, 70, 146, 39, 94, 85, 47, 140, 163, 165, 125, 105, 213, 149, 59,
  7, 88, 179, 64, 134, 172, 29, 247, 48, 55, 107, 228, 136, 217, 231, 137,
  225, 27, 131, 73, 76, 63, 248, 254, 141, 83, 170, 144, 202, 216, 133, 97,
  32, 113, 103, 164, 45, 43, 9, 91, 203, 155, 37, 208, 190, 229, 108, 82,
  89, 166, 116, 210, 230, 244, 180, 192, 209, 102, 175, 194, 57, 75, 99, 182,
]);

// Коэффициенты линейного преобразования R (ГОСТ Р 34.12-2015, раздел 5.1.2)
const L_VEC = new Uint8Array([
  148, 32, 133, 16, 194, 192, 1, 251, 1, 192, 194, 16, 133, 32, 148, 1,
]);

// Умножение в GF(2^8) по неприводимому полиному p(x) = x^8 + x^7 + x^6 + x + 1 (0x1c3)
function gfMul(a, b) {
  let z = 0;
  let x = a;
  let y = b;
  for (let i = 0; i < 8; i += 1) {
    if (y & 1) z ^= x;
    const hi = x & 0x80;
    x = (x << 1) & 0xff;
    if (hi) x ^= 0xc3;
    y >>= 1;
  }
  return z;
}

function xorBlock(dst, a, b) {
  for (let i = 0; i < 16; i += 1) {
    dst[i] = a[i] ^ b[i];
  }
}

function applyS(block) {
  for (let i = 0; i < 16; i += 1) {
    block[i] = PI[block[i]];
  }
}

function applyR(block) {
  let a15 = 0;
  for (let i = 15; i >= 0; i -= 1) {
    a15 ^= gfMul(block[i], L_VEC[i]);
  }
  for (let i = 15; i > 0; i -= 1) {
    block[i] = block[i - 1];
  }
  block[0] = a15;
}

function applyL(block) {
  for (let i = 0; i < 16; i += 1) {
    applyR(block);
  }
}

// Предвычисляем 32 итерационные константы C_1 .. C_32
const ITER_CONSTS = Array.from({ length: 32 }, (_, idx) => {
  const c = new Uint8Array(16);
  c[15] = idx + 1;
  applyL(c);
  return c;
});

function feistelF(k1, k2, iterConst) {
  const tmp = new Uint8Array(16);
  xorBlock(tmp, k1, iterConst);
  applyS(tmp);
  applyL(tmp);
  const nextK1 = new Uint8Array(16);
  xorBlock(nextK1, tmp, k2);
  return [nextK1, new Uint8Array(k1)];
}

/**
 * Развёртывание 256-битного ключа в 10 раундовых ключей по 16 байт.
 */
export function expandKuznyechikKey(key32) {
  const key = Buffer.isBuffer(key32) ? key32 : Buffer.from(key32);
  if (key.length !== 32) {
    throw new Error('Kuznyechik requires a 32-byte (256-bit) key.');
  }
  const roundKeys = new Array(10);
  let k1 = new Uint8Array(key.subarray(0, 16));
  let k2 = new Uint8Array(key.subarray(16, 32));
  roundKeys[0] = new Uint8Array(k1);
  roundKeys[1] = new Uint8Array(k2);

  for (let pair = 0; pair < 4; pair += 1) {
    for (let j = 0; j < 8; j += 1) {
      [k1, k2] = feistelF(k1, k2, ITER_CONSTS[pair * 8 + j]);
    }
    roundKeys[2 + pair * 2] = new Uint8Array(k1);
    roundKeys[3 + pair * 2] = new Uint8Array(k2);
  }
  return roundKeys;
}

/**
 * Шифрование одного 16-байтового блока алгоритмом ГОСТ Р 34.12-2015 «Кузнечик».
 */
export function kuznyechikEncryptBlock(roundKeys, block16) {
  const state = new Uint8Array(block16);
  for (let r = 0; r < 9; r += 1) {
    xorBlock(state, state, roundKeys[r]);
    applyS(state);
    applyL(state);
  }
  xorBlock(state, state, roundKeys[9]);
  return Buffer.from(state);
}

/**
 * Режим гаммирования (CTR, ГОСТ Р 34.13-2015):
 * симметрично работает для шифрования и расшифровки.
 */
export function kuznyechikCtr(key32, iv16, input) {
  const iv = Buffer.isBuffer(iv16) ? iv16 : Buffer.from(iv16);
  if (iv.length !== 16) {
    throw new Error('Kuznyechik CTR requires a 16-byte IV.');
  }
  const data = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const roundKeys = expandKuznyechikKey(key32);
  const out = Buffer.allocUnsafe(data.length);
  const counter = new Uint8Array(iv);

  for (let offset = 0; offset < data.length; offset += 16) {
    const gamma = kuznyechikEncryptBlock(roundKeys, counter);
    const len = Math.min(16, data.length - offset);
    for (let i = 0; i < len; i += 1) {
      out[offset + i] = data[offset + i] ^ gamma[i];
    }
    // Инкремент 128-битного счётчика (big-endian)
    for (let i = 15; i >= 0; i -= 1) {
      counter[i] = (counter[i] + 1) & 0xff;
      if (counter[i] !== 0) break;
    }
  }
  return out;
}
