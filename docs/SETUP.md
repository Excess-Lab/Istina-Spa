# Запуск, Docker, БД, деплой и Яндекс ID

Пошаговая инструкция, как поднять `Istina-Spa` на сервере (`istina.makark.ru`) с нуля,
откуда брать каждую переменную `.env` и как потом обновлять прод.

## Почему `.env` пустой или его нет

Файл `.env` хранит пароли и ключи шифрования, поэтому он **намеренно исключён из git** (`.gitignore`).
В репозитории лежит только шаблон [.env.example](../.env.example).
На сервере ты копируешь его в `.env` и заполняешь значения по шпаргалке ниже.

## Целевой контур

- **Хостовый Nginx (порт 443 HTTPS):** принимает трафик `https://istina.makark.ru` и `https://isadmin.makark.ru`, держит SSL-сертификат Let's Encrypt и проксирует всё на `127.0.0.1:8080`.
- **Docker Nginx (`127.0.0.1:8080`):** отдаёт собранный фронт (`dist/index.html` и `dist/admin.html`) и проксирует `/api/*` на backend.
- **Docker Backend (`127.0.0.1:8787`):** Node.js сервер (`backend/server.mjs`), шифрование ГОСТ Р 34.12-2015 «Кузнечик», сессии, пуши, загрузки.
- **Docker PostgreSQL 16:** база данных в постоянном volume `istina-pgdata` (данные не теряются при перезапуске контейнеров).

---

## Шаг 1. Подготовка сервера (делается 1 раз)

Нужен любой российский VPS на Ubuntu 22.04 / 24.04 (или Debian 12) с привязанными A-записями доменов `istina.makark.ru` и `isadmin.makark.ru` на IP сервера.

```bash
# 1. Обновить пакеты и поставить git, nginx, certbot
sudo apt update && sudo apt install -y git nginx certbot python3-certbot-nginx curl

# 2. Поставить Docker + Docker Compose
curl -fsSL https://get.docker.com | sudo sh

# 3. Поставить Node.js 22 (нужен для сборки фронта и генерации ключей)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# 4. Скачать production-ветку репозитория
git clone -b prod https://github.com/Excess-Lab/Istina-Spa.git /opt/istina-spa
cd /opt/istina-spa
npm ci
cp .env.example .env
```

---

## Шаг 2. Генерация `.env` (1 команда)

Самый простой способ — запустить встроенный интерактивный генератор прямо в папке проекта:

```bash
cd /opt/istina-spa
npm run setup:env
```

Скрипт задаст 4 коротких вопроса (домен, email админа, пароль админа, ключи Яндекс ID) и **сам** сгенерирует и запишет готовый `.env` с правами `0600` (пароль Postgres, мастер-ключ ГОСТ «Кузнечик», scrypt + 2FA TOTP и VAPID-ключи для пушей), а в конце выведет `2FA ключ` (для Google Authenticator / Apple Passwords) и `Мастер-ключ БД` (сохрани в менеджер паролей).

### Если нужно заполнить или поправить `.env` вручную

Открой `.env` (`nano /opt/istina-spa/.env`). Ниже — разбор **каждой** переменной: что обязательно сразу, а что можно оставить пустым и подключить потом.

### Блок А. Обязательно для запуска (без этого не стартанёт)

#### 1. Режим и домен
Просто впиши как есть:
```env
NODE_ENV=production
HOST=0.0.0.0
PORT=8787
APP_DOMAIN=istina.makark.ru
ISTINA_ADMIN_RP_ID=isadmin.makark.ru
ISTINA_ADMIN_ORIGIN=https://isadmin.makark.ru
```

#### 2. Пароль PostgreSQL (`POSTGRES_PASSWORD`)
Придумывать руками не надо — сгенерируй прямо на сервере:
```bash
openssl rand -hex 24
```
Выдаст длинную строку вроде `9f4a...c2e1` — вставь её в `.env`:
```env
POSTGRES_DB=istina_spa
POSTGRES_USER=istina
POSTGRES_PASSWORD=СЮДА_ВЫВОД_КОМАНДЫ
```
> **Важно:** `POSTGRES_PASSWORD` используется при первом создании БД. Если потом решишь его поменять, придётся менять пароль и внутри Postgres.

#### 3. Мастер-ключ шифрования БД (`ISTINA_MASTER_KEY`)
Им шифруются все персональные данные клиентов (ГОСТ «Кузнечик») и подписываются сессии. Сгенерируй командой внутри `/opt/istina-spa`:
```bash
node -e "import('./backend/crypto/index.mjs').then(m => console.log('ISTINA_MASTER_KEY=' + m.generateMasterKey('v1')))"
```
Скопируй готовую строку `ISTINA_MASTER_KEY=v1:...` целиком в `.env`.
> **Критично:** сохрани этот ключ в менеджер паролей (Apple Passwords / 1Password / Bitwarden). Если сервер сгорит, без `ISTINA_MASTER_KEY` бэкап базы расшифровать будет невозможно.

#### 4. Логин, пароль и 2FA для админки (`ISTINA_ADMIN_USERS`)
В production вход в админку защищён scrypt-хешем пароля + одноразовым кодом 2FA (TOTP, как Google Authenticator или Apple Passwords).
Замени `ТВОЙ_ПОЧТОВЫЙ_ЛОГИН` и `ПРИДУМАЙ_СЛОЖНЫЙ_ПАРОЛЬ` и выполни на сервере:
```bash
node -e "import('./backend/crypto/index.mjs').then(m => {
  const email = 'admin@istina.makark.ru';
  const password = 'ПРИДУМАЙ_СЛОЖНЫЙ_ПАРОЛЬ';
  const secret = m.generateTotpSecret();
  const hash = m.hashPassword(password);
  console.log('\n=== ДОБАВЬ ЭТОТ КЛЮЧ В GOOGLE AUTHENTICATOR / APPLE PASSWORDS ===');
  console.log('Секретный ключ (Base32):', secret);
  console.log('\n=== СКОПИРУЙ ЭТУ СТРОКУ В .env ===');
  console.log('ISTINA_ADMIN_USERS=' + JSON.stringify([{ email, role: 'admin', passwordHash: hash, totpSecret: secret }]));
})"
```
Что сделать с выводом:
1. **Секретный ключ (Base32)** добавь в Google Authenticator / Яндекс Ключ / Apple Passwords («Добавить код проверки» → «Ввести ключ настройки», тип по времени).
2. Строку `ISTINA_ADMIN_USERS=[{"email":...}]` скопируй **целиком в одну строку без кавычек снаружи** в `.env`.
3. Выстави:
   ```env
   ISTINA_ADMIN_MFA_REQUIRED=true
   ISTINA_ADMIN_SESSION_TTL_HOURS=12
   ```
4. Старые dev-поля `ISTINA_ADMIN_EMAIL`, `ISTINA_ADMIN_PASSWORD`, `ISTINA_ADMIN_TOTP_SECRET` в production не используются — можешь оставить пустыми.

#### 5. Яндекс ID — чтобы клиенты могли входить (`ISTINA_YANDEX_*`)
1. Зайди на [oauth.yandex.ru](https://oauth.yandex.ru/) под своим Яндекс-аккаунтом.
2. Нажми **«Создать приложение»** → выбери **«Для авторизации пользователей»** (или платформу **«Веб-сервисы»**).
3. Название: `Истина Spa`.
4. В разделе **«Платформы» → «Веб-сервисы»**:
   - **Redirect URI:** `https://istina.makark.ru/api/auth/yandex/callback`
   - **Suggest Hostname:** `istina.makark.ru`
5. В разделе **«Доступ к данным»** поставь галочки:
   - `login:info` — имя и фамилия
   - `login:email` — почта
   - `login:default_phone` — телефон
6. Нажми **«Создать приложение»**. На открывшейся странице скопируй **ClientID** и **Client secret** в `.env`:
   ```env
   ISTINA_YANDEX_CLIENT_ID=твой_client_id
   ISTINA_YANDEX_CLIENT_SECRET=твой_client_secret
   ISTINA_YANDEX_REDIRECT_URI=https://istina.makark.ru/api/auth/yandex/callback
   ```

---

### Блок Б. Опционально (можно оставить пустым при первом запуске)

#### 6. Web Push — уведомления клиентам и админу о намёках (`ISTINA_VAPID_*`)
Генерируется за 1 секунду прямо на сервере (никуда регистрироваться не надо):
```bash
npx web-push generate-vapid-keys
```
Выдаст `Public Key` и `Private Key` — вставь их в `.env`:
```env
ISTINA_VAPID_PUBLIC_KEY=СЮДА_PUBLIC_KEY
ISTINA_VAPID_PRIVATE_KEY=СЮДА_PRIVATE_KEY
ISTINA_VAPID_SUBJECT=mailto:admin@istina.makark.ru
```

#### 7. Автобэкапы базы в чат ВК (`ISTINA_VK_BACKUP_*`)
Если пока не нужно — оставь пустыми. Когда захочешь включить:
1. Создай закрытую группу ВК (только ты в ней) или диалог, куда будут падать зашифрованные файлы `.enc.json`.
2. В настройках группы: **Работа с API → Ключи доступа → Создать ключ** с правами `Документы` (`docs`) и `Сообщения сообщества` (`messages`). Это `ISTINA_VK_BACKUP_TOKEN`.
3. `ISTINA_VK_BACKUP_PEER_ID` — ID чата или твоего пользователя (число, например `123456789` для лички или `2000000001` для беседы).

---

## Шаг 3. Сборка и запуск контейнеров

После того как сохранил `.env` (`Ctrl+O`, `Enter`, `Ctrl+X` в `nano`):

```bash
cd /opt/istina-spa
npm run build
docker compose up -d --build
```

Проверь, что всё поднялось и отвечает:
```bash
docker compose ps
curl -s http://127.0.0.1:8080/api/health
```
Ожидаемый ответ:
```json
{"ok":true,"service":"istina-spa-backend","kid":"v1"}
```
Если не ответило — посмотри логи: `docker compose logs -n 50 backend`.

---

## Шаг 4. Подключить домен и HTTPS (Let's Encrypt)

Создай конфиг хостового Nginx `/etc/nginx/sites-available/istina.makark.ru`:
```bash
sudo tee /etc/nginx/sites-available/istina.makark.ru > /dev/null <<'EOF'
server {
    listen 80;
    server_name istina.makark.ru isadmin.makark.ru;

    client_max_body_size 40m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/istina.makark.ru /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# Выпустить бесплатный SSL-сертификат и включить редирект на HTTPS
sudo certbot --nginx -d istina.makark.ru -d isadmin.makark.ru --redirect --hsts
```

Готово! Открывай:
- **Клиент:** `https://istina.makark.ru/` (здесь `/admin.html` и `/api/istina/*` возвращают `404`).
- **Админка:** `https://isadmin.makark.ru/` (вход: твой email, пароль и 6-значный код из Authenticator).

---

## Шаг 5. Что настроить в админке сразу после запуска

База стартует чистой (без выдуманных мастеров и демо-данных), поэтому сразу зайди в `/admin.html`:
1. **Настройки** — пропиши ссылку на DIKIDI, адрес студии, загрузи иконку сайта и нажми «Включить пуши на этом устройстве» (чтобы получать уведомления о намёках).
2. **Мастера** — добавь реальных мастеров и загрузи их видео.
3. **Лояльность** — проверь/подправь пороги и скидки базового, среднего и высокого уровней.

---

## Как обновлять сайт потом

Когда в ветку `prod` вливаются новые изменения:
```bash
cd /opt/istina-spa
git pull origin prod
npm ci
npm run build
docker compose up -d --build
```
База данных (`istina-pgdata`) и загруженные видео/иконки (`istina-uploads`) при этом не стираются.

---

## Локальные команды разработки и проверки

- `npm run dev` — локальный Vite dev-сервер (`http://127.0.0.1:5173/`).
- `npm run build` — production-сборка клиента и админки в `dist/`.
- `npm run test:docs` — прогон сторожа документации (`tests/docs.test.mjs`).
- `npm run test:unit` — прогон всех unit-тестов (`node --test tests/*.test.mjs`).
