# Запуск, Docker, БД и окружение

Документ описывает целевой контур запуска `Istina-Spa` и обновляется в том же
ходе при добавлении `Dockerfile`, `docker-compose.yml` и конфига Nginx.

## Целевой контур

- **Nginx:** точка входа, раздача собранного Lit SPA, проксирование `/api/*`
  на backend-сервис, заголовки безопасности и HTTPS в production.
- **Backend:** Node.js API-сервис внутри Docker-сети.
- **PostgreSQL:** отдельный контейнер с постоянным Docker volume для данных.
- **Сетевая изоляция:** внутренние порты контейнеров пробрасываются только на
  `127.0.0.1`, наружу смотрит только Nginx.

## Переменные окружения

- Все секреты, доступы к PostgreSQL, ключи Яндекс ID и токены хранятся только
  в локальном `.env` (в `.gitignore`).
- В репозитории хранится только `.env.example` с безопасными шаблонами.

## Текущие команды

- `npm run test:docs` — прогон сторожа документации (`tests/docs.test.mjs`).
- `npm run test:unit` — прогон всех unit-тестов (`node --test tests/*.test.mjs`).
- `docker compose up -d --build` — подъём PostgreSQL 16 + backend (`127.0.0.1:8787`)
  + Nginx (`127.0.0.1:8080`). Предварительно скопировать `.env.example` в `.env`
  и заполнить секреты.

## Production-домен и Яндекс ID

- Домен: `istina.nevarliki.ru`.
- Яндекс ID Redirect URI: `https://istina.nevarliki.ru/api/auth/yandex/callback`
  (локально через Nginx: `http://localhost:8080/api/auth/yandex/callback`).
- Suggest Hostname: `istina.nevarliki.ru` и `localhost`.
