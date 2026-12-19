/*
  Интерактивный генератор production-файла .env для Istina-Spa.

  Запуск:
    npm run setup:env

  Сам генерирует:
  - POSTGRES_PASSWORD (24 байта hex);
  - ISTINA_MASTER_KEY (мастер-ключ ГОСТ «Кузнечик» + HKDF, kid=v1);
  - ISTINA_ADMIN_USERS (scrypt-хеш пароля + секрет 2FA TOTP);
  - ISTINA_VAPID_PUBLIC_KEY / ISTINA_VAPID_PRIVATE_KEY (Web Push).
*/
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { generateVAPIDKeys } from 'web-push';
import {
  generateMasterKey,
  generateTotpSecret,
  hashPassword,
} from '../backend/crypto/index.mjs';

export function buildProductionEnvContent({
  domain = 'istina.makark.ru',
  adminDomain = '',
  adminEmail = 'admin@istina.makark.ru',
  adminPassword,
  yandexClientId = '',
  yandexClientSecret = '',
} = {}) {
  const cleanDomain = String(domain || 'istina.makark.ru').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const resolvedAdminDomain =
    String(adminDomain || '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '') ||
    (cleanDomain === 'istina.makark.ru' ? 'isadmin.makark.ru' : `admin.${cleanDomain}`);
  const cleanEmail = String(adminEmail || `admin@${cleanDomain}`).trim().toLowerCase();
  const cleanPassword = String(adminPassword || '').trim();
  if (cleanPassword.length < 8) {
    throw new Error('Пароль администратора должен быть не короче 8 символов.');
  }

  const postgresPassword = randomBytes(24).toString('hex');
  const masterKey = generateMasterKey('v1');
  const totpSecret = generateTotpSecret();
  const passwordHash = hashPassword(cleanPassword).replaceAll('$', ':');
  const vapid = generateVAPIDKeys();

  const adminUsersJson = JSON.stringify([
    {
      email: cleanEmail,
      role: 'admin',
      passwordHash,
      totpSecret,
    },
  ]);

  const origin = `https://${cleanDomain}`;
  const adminOrigin = `https://${resolvedAdminDomain}`;
  const redirectUri = `${origin}/api/auth/yandex/callback`;
  const otpauthUri = `otpauth://totp/Istina-Spa:${encodeURIComponent(cleanEmail)}?secret=${totpSecret}&issuer=Istina-Spa`;

  const lines = [
    '# Сгенерировано через npm run setup:env',
    'NODE_ENV=production',
    'HOST=0.0.0.0',
    'PORT=8787',
    `APP_DOMAIN=${cleanDomain}`,
    '',
    '# PostgreSQL',
    'POSTGRES_DB=istina_spa',
    'POSTGRES_USER=istina',
    `POSTGRES_PASSWORD=${postgresPassword}`,
    '',
    '# Криптография (ГОСТ Кузнечик + HKDF)',
    `ISTINA_MASTER_KEY=${masterKey}`,
    'ISTINA_MASTER_KEY_PREVIOUS=',
    '',
    '# Админка (scrypt + обязательная 2FA TOTP)',
    'ISTINA_ADMIN_MFA_REQUIRED=true',
    'ISTINA_ADMIN_SESSION_TTL_HOURS=12',
    // Одинарные кавычки обязательны: scrypt-хеш содержит "$", а docker compose иначе подставит переменные и испортит хеш
    `ISTINA_ADMIN_USERS='${adminUsersJson}'`,
    `ISTINA_ADMIN_RP_ID=${resolvedAdminDomain}`,
    `ISTINA_ADMIN_ORIGIN=${adminOrigin}`,
    '',
    '# Яндекс ID (OAuth 2.0)',
    `ISTINA_YANDEX_CLIENT_ID=${String(yandexClientId || '').trim()}`,
    `ISTINA_YANDEX_CLIENT_SECRET=${String(yandexClientSecret || '').trim()}`,
    `ISTINA_YANDEX_REDIRECT_URI=${redirectUri}`,
    '',
    '# Web Push (VAPID)',
    `ISTINA_VAPID_PUBLIC_KEY=${vapid.publicKey}`,
    `ISTINA_VAPID_PRIVATE_KEY=${vapid.privateKey}`,
    `ISTINA_VAPID_SUBJECT=mailto:${cleanEmail}`,
    '',
    '# VK-бэкапы (опционально)',
    'ISTINA_VK_BACKUP_TOKEN=',
    'ISTINA_VK_BACKUP_PEER_ID=',
    '',
  ];

  return {
    envText: lines.join('\n'),
    domain: cleanDomain,
    adminEmail: cleanEmail,
    masterKey,
    totpSecret,
    otpauthUri,
  };
}

async function runCli() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const envPath = join(process.cwd(), '.env');

  try {
    console.log('\n=== Настройка .env для Istina-Spa (production) ===\n');

    if (existsSync(envPath)) {
      const answer = (await rl.question('Файл .env уже существует. Перезаписать? (y/N): ')).trim().toLowerCase();
      if (answer !== 'y' && answer !== 'yes' && answer !== 'д' && answer !== 'да') {
        console.log('Отменено. Текущий .env не тронут.');
        return;
      }
    }

    const domainInput = (await rl.question('1. Домен сайта [istina.makark.ru]: ')).trim();
    const domain = domainInput || 'istina.makark.ru';

    const emailDefault = `admin@${domain}`;
    const emailInput = (await rl.question(`2. Email админа [${emailDefault}]: `)).trim();
    const adminEmail = emailInput || emailDefault;

    let adminPassword = '';
    while (adminPassword.length < 8) {
      adminPassword = (await rl.question('3. Придумай пароль админа (от 8 символов): ')).trim();
      if (adminPassword.length < 8) {
        console.log('   Слишком короткий — нужно минимум 8 символов.');
      }
    }

    const yandexClientId = (await rl.question('4. Яндекс ClientID (Enter — пропустить и вписать позже): ')).trim();
    const yandexClientSecret = yandexClientId
      ? (await rl.question('5. Яндекс Client secret: ')).trim()
      : '';

    const result = buildProductionEnvContent({
      domain,
      adminEmail,
      adminPassword,
      yandexClientId,
      yandexClientSecret,
    });

    writeFileSync(envPath, result.envText, { encoding: 'utf8', mode: 0o600 });

    console.log('\nГотово! Файл .env создан (права 0600).\n');
    console.log('=== СОХРАНИ СЕБЕ В МЕНЕДЖЕР ПАРОЛЕЙ ===');
    console.log(`Логин админки:  ${result.adminEmail}`);
    console.log(`2FA ключ:       ${result.totpSecret}`);
    console.log(`2FA ссылка:     ${result.otpauthUri}`);
    console.log(`Мастер-ключ БД: ${result.masterKey}`);
    console.log('=======================================\n');
    console.log('Дальше запускай: npm run build && docker compose up -d --build\n');
  } finally {
    rl.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCli().catch((err) => {
    console.error('Ошибка генерации .env:', err.message);
    process.exit(1);
  });
}
