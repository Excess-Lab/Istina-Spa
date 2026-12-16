# Запуск, Docker, БД, деплой и Яндекс ID

Документ описывает локальный запуск и production-деплой `Istina-Spa` на домен
`istina.nevarliki.ru`, а также подключение Яндекс ID, Web Push и VK-бэкапов.

## Целевой контур

- **Nginx:** точка входа, раздача собранного Lit SPA (`dist/index.html` и
  `dist/admin.html`), проксирование `/api/*` на backend-сервис, заголовки
  безопасности и HTTPS в production.
- **Backend:** Node.js API-сервис (`backend/server.mjs`) внутри Docker-сети.
- **PostgreSQL 16:** отдельный контейнер с постоянным Docker volume (`backend/db/schema.sql`).
- **Сетевая изоляция:** внутренние порты контейнеров пробрасываются только на
  `127.0.0.1` (`8080` для Nginx, `8787` для backend), наружу смотрит только
  хостовый HTTPS-прокси / Nginx.

## 1. Подключение Яндекс ID (OAuth 2.0)

1. Откройте [oauth.yandex.ru](https://oauth.yandex.ru/) и нажмите **«Создать приложение»**
   (для прода и локального dev создайте два отдельных приложения).
2. Выберите платформу **«Веб-сервисы»**.
3. Заполните адреса:
   - **Для production (`istina.nevarliki.ru`):**
     - **Redirect URI:** `https://istina.nevarliki.ru/api/auth/yandex/callback`
     - **Suggest Hostname:** `istina.nevarliki.ru`
   - **Для локального dev:**
     - **Redirect URI:** `http://localhost:8080/api/auth/yandex/callback`
     - **Suggest Hostname:** `localhost`
4. В разделе **«Доступ к данным»** выберите минимально необходимые права:
   - `login:info` — имя и фамилия (для приветствия и профиля);
   - `login:email` — email (для привязки аккаунта);
   - `login:default_phone` — номер телефона (для поиска клиента в студии, записей и лояльности).
5. После создания скопируйте **ClientID** и **Client secret** в `.env`:
   ```env
   ISTINA_YANDEX_CLIENT_ID=ваш_client_id
   ISTINA_YANDEX_CLIENT_SECRET=ваш_client_secret
   ISTINA_YANDEX_REDIRECT_URI=https://istina.nevarliki.ru/api/auth/yandex/callback
   ```

## 2. Генерация ключей для `.env`

Скопируйте `.env.example` в `.env` (файл `.env` в `.gitignore`, в git не попадает)
и сгенерируйте секреты:

1. **Мастер-ключ шифрования (`ISTINA_MASTER_KEY`):**
   ```bash
   node -e "import('./backend/crypto/index.mjs').then(m => console.log('v1:' + m.generateMasterKey()))"
   ```
2. **Учётная запись администратора (`ISTINA_ADMIN_USERS`) с scrypt + TOTP:**
   ```bash
   node -e "import('./backend/crypto/index.mjs').then(m => {
     const secret = m.generateTotpSecret();
     const hash = m.hashPassword('ВАШ_СИЛЬНЫЙ_ПАРОЛЬ');
     console.log('TOTP secret (в Google Authenticator / Apple Passwords):', secret);
     console.log('ISTINA_ADMIN_USERS=' + JSON.stringify([{ email: 'admin@istina.nevarliki.ru', role: 'admin', passwordHash: hash, totpSecret: secret }]));
   })"
   ```
   В production обязательно выставить `ISTINA_ADMIN_MFA_REQUIRED=true`.
3. **Ключи Web Push (`ISTINA_VAPID_PUBLIC_KEY` и `ISTINA_VAPID_PRIVATE_KEY`):**
   ```bash
   npx web-push generate-vapid-keys
   ```
4. **VK-бэкапы (`ISTINA_VK_BACKUP_TOKEN` и `ISTINA_VK_BACKUP_PEER_ID`):**
   - Получите токен сообщества или пользователя VK с правами `docs` и `messages`.
   - Укажите `peer_id` чата/диалога, куда будут улетать зашифрованные `.enc.json` архивы.

## 3. Деплой на сервер (`istina.nevarliki.ru`)

1. На сервере (Ubuntu/Debian с Docker + Docker Compose + Node.js 20+):
   ```bash
   git clone https://github.com/Excess-Lab/Istina-Spa.git
   cd Istina-Spa
   cp .env.example .env
   nano .env   # заполнить POSTGRES_PASSWORD, ISTINA_MASTER_KEY, ISTINA_ADMIN_USERS, YANDEX, VAPID, VK
   ```
2. Соберите фронтенд (клиент `/` + админка `/admin.html`) и поднимите контейнеры:
   ```bash
   npm ci
   npm run build
   docker compose up -d --build
   ```
3. Проверьте здоровье локально на сервере:
   ```bash
   curl -s http://127.0.0.1:8080/api/health
   # ожидаемый ответ: {"ok":true,"service":"istina-spa-backend","kid":"v1"}
   ```
4. Настройте HTTPS на хостовом Nginx (проксирование `443` → `127.0.0.1:8080`) и
   выпустите сертификат через Let's Encrypt:
   ```bash
   sudo certbot --nginx -d istina.nevarliki.ru
   ```
   В блоке `location /` хостового Nginx пропишите:
   ```nginx
   proxy_pass http://127.0.0.1:8080;
   proxy_set_header Host $host;
   proxy_set_header X-Real-IP $remote_addr;
   proxy_set_header X-Forwarded-Proto $scheme;
   ```
5. Откройте `https://istina.nevarliki.ru/` (клиент) и `https://istina.nevarliki.ru/admin.html` (админка).

## Локальные команды разработки и проверки

- `npm run dev` — локальный Vite dev-сервер (`http://127.0.0.1:5173/`).
- `npm run build` — production-сборка клиента и админки в `dist/`.
- `npm run test:docs` — прогон сторожа документации (`tests/docs.test.mjs`).
- `npm run test:unit` — прогон всех unit-тестов (`node --test tests/*.test.mjs`).
