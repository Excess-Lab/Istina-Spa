# Карта проекта: что где лежит

Каждый файл кода — одной строкой. `tests/docs.test.mjs` падает, если файл есть
в коде, но его нет здесь, или наоборот: новый файл — сразу строкой сюда,
удалённый — убрать. Подробности — в заглавном комментарии самого файла.

## Конфигурация и инфраструктура

- `package.json` — манифест проекта (ESM) и скрипты запуска тестов.
- `Dockerfile` — multi-stage сборка: `backend` (Node.js), `frontend-builder` (`npm run build`) и `nginx` (статика из `dist/` + `nginx/default.conf`).
- `.dockerignore` — исключения из контекста сборки Docker (`.env`, `node_modules`, `dist`, `uploads`, `.git`).
- `docker-compose.yml` — единый контур PostgreSQL 16 + backend + Nginx (`127.0.0.1:8080`).
- `nginx/default.conf` — конфиг Nginx: проксирование `/api/*` на backend и заголовки безопасности.
- `.env.example` — шаблон переменных окружения без секретов.
- `scripts/setup-env.mjs` — интерактивный генератор production-файла `.env` (`npm run setup:env`: пароль БД, ГОСТ-ключ, админ scrypt+2FA, VAPID).

## Криптография (`backend/crypto/`)

- `backend/crypto/keys.mjs` — иерархия ключей HKDF-SHA256, ротация `kid` (`ISTINA_MASTER_KEY`, `ISTINA_MASTER_KEY_PREVIOUS`), `safeEqual`.
- `backend/crypto/cipher.mjs` — аутентифицированное шифрование ПДн ГОСТ Р 34.12-2015 «Кузнечик» (CTR + HMAC-SHA256) и AES-256-GCM с AAD и перешифровкой при ротации.
- `backend/crypto/kuznyechik.mjs` — блочный шифр ГОСТ Р 34.12-2015 «Кузнечик» (128-бит блок, 256-бит ключ, режим гаммирования CTR) с проверкой контрольного вектора RFC 7801.
- `backend/crypto/blind-index.mjs` — нормализация телефонов/email, слепые индексы HMAC-SHA256 и ключевое хеширование аудит-логов.
- `backend/crypto/passwords.mjs` — memory-hard хеширование паролей `scrypt` (v1) и dummy-проверка от timing-атак.
- `backend/crypto/totp.mjs` — TOTP (RFC 6238, HMAC-SHA1, Base32) с `otpauth://` и защитой от повторного использования кода.
- `backend/crypto/tokens.mjs` — версионированные подписанные токены HMAC-SHA256 с проверкой `purpose` и TTL.
- `backend/crypto/index.mjs` — точка входа криптографической подсистемы.

## Аутентификация и безопасность (`backend/auth/`)

- `backend/auth/cookies.mjs` — разбор и сериализация HTTP cookies.
- `backend/auth/rate-limit.mjs` — ограничитель частоты запросов (sliding window) для входа.
- `backend/auth/admin-auth.mjs` — вход админки (scrypt + TOTP), httpOnly-сессии, double-submit CSRF и RBAC (`admin`, `operator`, `viewer`).
- `backend/auth/passkeys.mjs` — одноразовые WebAuthn/Passkey challenge и определение Relying Party.
- `backend/auth/webauthn.mjs` — серверная криптографическая верификация WebAuthn (CBOR, COSE ES256/EdDSA/RS256, проверка UP/UV и защита от отката signCount).
- `backend/auth/yandex-oauth.mjs` — OAuth 2.0 авторизация клиентов через Яндекс ID с подписанным `state`.

## База данных, хранилище и сервер (`backend/`)

- `backend/db/schema.sql` — чистая схема PostgreSQL (админы, passkeys, аудит, клиенты, записи, мастера, услуги, формы/райдер, ИИ-раздел) с шифрованными колонками `*_enc` и слепыми индексами `*_bidx`.
- `backend/store/memory-store.mjs` — зашифрованное хранилище в памяти (контракт для PostgreSQL-адаптера и unit-тестов).
- `backend/store/postgres-store.mjs` — PostgreSQL-хранилище (`pg`) с шифрованием ПДн (AES-256-GCM + AAD) и поиском по слепым индексам.
- `backend/store/mvp-extension.mjs` — расширение хранилища MVP: настройки студии (DIKIDI URL, адрес, уровни лояльности, шаблон райдера), мастера с видеовизитками, намёки, абонементы, сертификаты (deposit/service), лояльность и оценки визитов.
- `backend/services/push-service.mjs` — сервис Web Push (VAPID / RFC 8291): шифрованное хранение подписок, рассылка кампаний и автоудаление 404/410.
- `backend/services/vk-backup-service.mjs` — сервис зашифрованных VK-бэкапов (gzip + AES-256-GCM, 4-шаговая отправка в VK API и локальное скачивание архива).
- `backend/server.mjs` — HTTP-сервер API (`/api/health`, `/api/auth/*`, `/api/client/*`, `/api/istina/*`, `/api/ai/status`).

## Тесты и сторожа (`tests/`)

- `tests/docs.test.mjs` — сторож документации: проверяет полноту карты, живые пути и ссылки, маршруты в `AGENTS.md` / `CLAUDE.md` и статусы в `docs/TASKS.md`.
- `tests/crypto.test.mjs` — unit-тесты криптографии: HKDF, ротация `kid`, AES-256-GCM + AAD, слепые индексы, scrypt, TOTP anti-replay, подписанные токены.
- `tests/backend.test.mjs` — unit-тесты backend API: вход с TOTP, CSRF, RBAC, шифрованный CRUD клиентов, privacy export/delete, аудит-логи, Яндекс ID OAuth и ИИ-статус.
- `tests/onboarding.test.mjs` — unit-тесты правил приветствия по времени суток, границ роста/веса и персонального приветствия.
- `tests/home.test.mjs` — unit-тесты Главной: правила кнопок карусели, окно генерации кода лояльности, уникальные штрихи абонемента и флоу «Намекнуть».
- `tests/mvp-admin.test.mjs` — unit-тесты MVP админки и клиента: настройки DIKIDI/уровней, мастера с видео, намёки, списание абонементов, сертификаты 2 видов, коды лояльности и оценки визитов.
- `tests/push-backup.test.mjs` — unit-тесты Web Push (VAPID, подписка, рассылка, очистка 410) и зашифрованных VK-бэкапов (gzip + AES-256-GCM, 4-шаговая отправка в VK).
- `tests/production-e2e.test.mjs` — сквозные тесты прода и безопасности: пустые мастера, dashboard, редактирование записей, защита уровней лояльности, изоляция admin-пушей, magic bytes загрузок, prod-защита API и многоблочный ГОСТ Кузнечик.
- `tests/security.test.mjs` — выделенные security-тесты: cross-origin/CSRF на клиентских мутациях, IDOR-изоляция клиентов и поддельные куки, path traversal на загрузках, защита от `javascript:` URL и CRUD описания услуг.
- `tests/passkeys.test.mjs` — unit-тесты и E2E-проверка WebAuthn/Passkeys админки, защиты от отката counter и шифрования ключей по ГОСТ «Кузнечик».

## Фронт (`src/`)

- `index.html` — корневой HTML для Lit + Vite SPA.
- `admin.html` — корневой HTML админ-панели (`/admin.html`) в стилистике Истины.
- `vite.config.js` — сборка Vite (клиент + админка) и dev-прокси `/api` на `127.0.0.1:8787` (`changeOrigin: false`).
- `src/main.js` — точка входа фронтенда: регистрирует `istina-app`.
- `src/admin-main.js` — точка входа админ-панели: регистрирует `istina-admin`.
- `src/admin-panel.js` — админ-панель на Lit (клиенты, намёки, лояльность, абонементы/сертификаты, мастера с предпросмотром видео, конструктор пушей, VK-бэкапы, настройки студии).
- `public/sw.js` — Service Worker для Web Push уведомлений клиента.
- `public/robots.txt` — правила индексации для поисковых систем (закрывает `/admin.html` и `/api/`, ведёт на `sitemap.xml`).
- `public/sitemap.xml` — карта сайта `istina.makark.ru` для Google и Яндекса.
- `public/manifest.webmanifest` — PWA-манифест приложения Истина.
- `src/admin-styles.css` — стили админ-панели в дизайн-системе клиентского приложения.
- `src/onboarding-flow.js` — экраны загрузки, входа (Яндекс ID), знакомства, роста (150 см), веса (50 кг), имени и финального приветствия на Lit.
- `src/home-screen.js` — Главная страница, Профиль (`78:236`), шторки деталей/мастера/абонемента/лояльности/истории, оценка визита (`42:902`) и флоу «Намекнуть».
- `src/rider-flow.js` — универсальный движок типовых экранов шаблона райдера (`82:281`).
- `src/studio-map-3d.js` — интерактивная 3D-карта студии (`ул. 40 лет Победы, 1, Волжский`) на MapLibre GL JS + локальный GeoJSON.
- `src/aura-wave-fx.js` — живой Canvas-эффект световой волны-искажения (1:1 по референсу DistortionWavesKit) с синхронизированной линзой размытия и искрами для уведомлений.
- `src/seasonal-fx.js` — лёгкий сезонный Canvas-эффект поверх клиентского интерфейса (`snow` — падающий снег, `petals` — розовые лепестки), управляемый из админки.
- `src/winter-frost-fx.js` — процедурный Canvas-эффект нарастающих дендритных кристаллов инея на фоне шторок в зимнем режиме (`snow`).
- `src/styles.css` — все стили SPA в светлом DOM: шрифты Martian Grotesk / Martian Mono, видео-фон с `#51332e` overlay, Apple spring-анимации и corner smoothing.
- `src/core/greeting.js` — чистые функции определения времени суток, границ роста/веса и форматирования приветствия.
- `src/core/home-state.js` — чистая логика Главной: правила кнопок карусели, окно 15 мин для кода лояльности, 8 штрихов абонемента, телефон и тексты намёка.
- `src/core/haptics.js` — тактильная отдача (Vibration API) для регулировки роста и веса.
- `src/core/mp4-demux.js` — минималистичный демультиплексор MP4 (ISO BMFF, H.264 `avc1`/`avcC`) для WebCodecs.
- `src/core/hero-video-decoder.js` — аппаратный WebCodecs-плеер (`VideoDecoder` → `<canvas>`) для фонового видео в iOS standalone PWA.
- `src/core/istina-glass.js` — интеграция `@edinstvo/glass` v1.2.5: фирменные темы студии (`istina-dock`, `istina-espresso`, `istina-loupe`, `istina-frost`), авто-качество, оптические `ripple`/`magnify`/`defrost` эффекты и безопасная очистка handles.
