# Задачи

Журнал на случай, если чат оборвётся. Любая сессия, взявшая, закончившая
или упёршаяся в задачу, правит этот файл **в том же ходе**.

## Статусы

Каждая задача — пункт списка, который начинается со статуса в квадратных
скобках. `tests/docs.test.mjs` падает на пункте без статуса или с чужим словом.

| Статус | Значит |
|---|---|
| `[в работе]` | делается сейчас; одна-две задачи, не больше |
| `[следующая]` | берётся, как только освободятся руки; порядок — сверху вниз |
| `[ждёт Макара]` | дальше решение Макара; в строке — вопрос и рекомендация |
| `[пауза]` | начато и отложено; в строке — где лежит и почему стоит |
| `[потом]` | записано по просьбе Макара, делать не сейчас |
| `[готово]` | сделано и проверено; в строке — коммит. Убирается после релиза |

Формат строки: статус, **что**, где лежит (ветка, файл, узел Figma), состояние,
следующий шаг. Закрытое переносится в `[готово]` с хэшем коммита, а не стирается.

Обновлено: 25.12.2026.

## Задачи

- [готово] **Починка автоплея фонового видео и белой полосы внизу экрана в iOS Web App (standalone PWA)**
  (26.12.2026, `228dc28`, `ecc27b2`, `2b5713a`). В `src/styles.css` на мобильных `.istina-viewport` переведён с `100dvh` на `position: fixed; inset: 0` (плюс `@media (display-mode: standalone)` с `100vh` и тёмный `#171210` фон `html, body` вне админки), чтобы убрать нижний зазор WebKit под `viewport-fit=cover`. По логам `MediaToolbox` с iPhone 15 Pro выяснено, что `SafariViewService` в `Web.app` декодирует 1-й кадр `hero-flower.mp4`, но держит `FigFilePlayer` в `Paused (playerRate: 0.000)`; реализован аппаратный WebCodecs-плеер `src/core/mp4-demux.js` + `src/core/hero-video-decoder.js` (`VideoDecoder` `prefer-hardware` / Apple VideoToolbox → `<canvas>`), который в iOS standalone PWA играет оригинальный `hero-flower.mp4` (813 КБ, 24 fps, качество 1:1 как в Safari) с откатом на `hero-flower.webp` только без `VideoDecoder`. `npm run test:unit` (54/54) и `vite build` зелёные.

- [готово] **Выдача сертификатов/абонементов существующему клиенту, починка claim-ссылок и конструктор онбординга сертификата в админке**
  (25.12.2026, `851359b`). В `src/admin-panel.js` добавлен выбор клиента для прямой выдачи абонемента и сертификата, список выпущенных сертификатов, кнопки копирования/открытия ссылки и конструктор онбординга сертификата (приветствие, произвольные экраны текста, текст кнопки + предпросмотр). В `backend/store/mvp-extension.mjs` и `backend/server.mjs` добавлены `certificateOnboarding` в `studio_settings`, `GET /api/public/claim-preview`, безопасный клиентский домен для `claimUrl` (без попадания на админский поддомен) и сохранение `/claim` через Яндекс ID OAuth (`returnTo` + `next`). В `src/onboarding-flow.js`, `src/home-screen.js` и `src/styles.css` реализован пошаговый экран онбординга подарочного сертификата с активацией через `POST /api/client/claim`. `npm run test:unit` (53/53) и `vite build` зелёные.

- [готово] **Аудит (раунд 2): видеовизитка мастера в «Программах», сброс ответов Райдера при ререндере, журнал аудита админки и таймауты внешних API**
  (25.12.2026, `94517a1`). В `src/home-screen.js` добавлен рендер видеовизитки мастера вне шторки визита (вкладка «Программы»), фиксация начальных `.answers` при открытии Райдера без сброса на ререндере, корректная работа кнопки «Записаться» с внутренними разделами, передача `appointmentId` в оценку визита, остановка таймера практики и закрытие шторки по кнопке Профиля; в `src/admin-panel.js` исправлен `undefined` в журнале аудита, подсветка single/multi в конструкторе Райдера и выбор «мастер не выбран» в быстрой записи; в `src/studio-map-3d.js` добавлен сброс кэша при сбое предзагрузки; в `backend/auth/yandex-oauth.mjs` и `backend/services/vk-backup-service.mjs` добавлены `AbortSignal.timeout`. `npm run test:unit` (52/52) и `vite build` зелёные.

- [готово] **Аудит и исправление критичных багов бэкенда, фронта и админки (модерация отзывов 500, затирание райдера/заметок, онбординг `nameError`, локальное время календаря, 152-ФЗ кэш, UI-тире)**
  (25.12.2026, `0e3afca`). Исправлено падение `POST /api/istina/review-bonus/:id/resolve` (`ReferenceError: adminSession` -> `session`) и добавлена проверка `reviewBonusEnabled`; `saveClientRider` теперь сливает `answers` и `masseurNotes` без затирания, а `masseurNotes` восстанавливаются в Профиле; `nameError` объявлен и рендерится в `src/onboarding-flow.js` с полной очисткой таймеров; календарь админки показывает локальное время вместо UTC-среза; добавлена валидация статуса записи (`400`), очистка кэша `mvp` и `push_subscriptions` в `POST /api/istina/privacy/delete`, персистентность `broadcast_read_by`, `safeWriteAuditLog`; убран плейсхолдер-видео при создании мастера, 7 запрещённых длинных тире в `src/admin-panel.js` и исправлен приоритет `selectionMode` в `src/rider-flow.js`. `npm run test:unit` (52/52) и `vite build` зелёные.

- [готово] **Бонус за отзыв на Яндекс Картах (3D shimmer-шторка по референсу Spielwerk 1198365467 + модерация в админке) и настройки списания/срока жизни баллов**
  (23.12.2026, `08200ea`, `75723f3`). В `backend/store/mvp-extension.mjs`, `backend/server.mjs` и `src/admin-panel.js` добавлены настройка максимального процента списания баллов, срока жизни баллов, полная настройка шторки отзыва и очередь модерации заявок (`approve`/`reject` с автоначислением баллов и уведомлением). В `src/home-screen.js`, `src/core/home-state.js` и `src/styles.css` реализована одна белая шторка со стикером Яндекс Карт, плавным 3D-поворотом и диагональным shimmer-бликом при появлении, пружинным наклоном от касания/гироскопа/клавиатуры, отменой по `Escape` с возвратом фокуса и поддержкой `prefers-reduced-motion`. `npm run test:unit` (51/51), `vite build` и Playwright QA зелёные.

- [готово] **Закрыть аудит-баги #21, #22, #25, #26, #27, #28**
  (23.12.2026, `f33fc96`). Реализованы: клиентский `claimUrl` на `APP_DOMAIN` + `POST /api/client/claim` + `/claim` в SPA (`#21`); per-client прочтение общих уведомлений и очистка `push_subscriptions` + RAM-кэшей при удалении профиля по 152-ФЗ (`#22`); `Promise.all` на сплеше без гонки с `/api/client/me`, восстановление `birthDate` и проверка `res.ok` в онбординге (`#25`); ISO UTC-даты, локальная группировка календаря и 400-валидация `endAt > startAt` (`#26`); потоковый `createReadStream` + `416` для видеовизиток и удаление дубликатов `safeWriteAuditLog` (`#27`); персистентность `backup_runs` в PostgreSQL (`#28`). `npm run test:unit` (50/50) и `vite build` зелёные.

- [готово] **Закрыть GitHub issues #36–#45 (Райдер, PWA по платформам, Push opt-in, viewport без зума, профиль, настройка кнопки «Записаться»)**
  (23.12.2026, `690f24f`). В `src/rider-flow.js` убраны захардкоженные ответы (`#38`), сделан плавный pointer-слайдер без обрезки тени и рассинхрона (`#37`, `#43`), добавлены режимы single/multi выбора и необязательность по умолчанию (`#40`). В `src/home-screen.js` и `src/core/home-state.js` состояние PWA изолировано по платформе (`#36`), переработана кнопка «добавить на главный экран» (`#41`), добавлен мягкий opt-in для push (`#42`), «История посещений» и «Настройки и приватность» разделены на отдельные плитки (`#44`), отключён зум/прокрутка в `index.html` и `src/styles.css` (`#39`), добавлена настройка и валидация цели кнопки «Записаться» в `backend/store/mvp-extension.mjs` и `src/admin-panel.js` (`#45`). `npm run test:unit` (50/50) и `vite build` зелёные.

- [готово] **Адаптивный размер заголовков вопросов Райдера под длинные слова**
  (22.12.2026, `62e9b91`, PR #35 влит в `prod`). Размер шрифта `.rider-question-title` адаптируется через `data-size` и `clamp()`.

- [готово] **Баннер райдера при наличии записи на Главной и шторка-инструкция «На экран Домой» при первом входе**
  (22.12.2026, `6c07b98`). Добавлены `shouldShowRiderBanner`, `detectPwaPlatform`,
  `getPwaInstallGuide` в `src/core/home-state.js`, баннер райдера и PWA-шторка
  с поддержкой `beforeinstallprompt` и повторным открытием из настроек Профиля
  в `src/home-screen.js`. `npm run test:unit` (48/48) и `vite build` зелёные.

- [готово] **Исправления по ревью: честный Web Push, серверный код лояльности и обработка ошибок клиента**
  (22.12.2026, `e33d14a`). Тумблер Web Push в Профиле синхронизируется с реальной
  подпиской (`Notification.permission` + `PushManager.getSubscription`) вместо
  дефолтного `true`, в админке добавлен base64url padding для VAPID, добавлен
  `POST /api/client/loyalty/code` (сквозное погашение в админке), убрано тихое
  проглатывание ошибок в намёках/оценке/заметке массажисту и в `push-service.mjs`.
  `npm run test:unit` (47/47) и `vite build` зелёные.

- [готово] **Починить прокрутку админки** (19.12.2026, `b13431e`, ветка `fix/admin-scroll`). Корневой документ `/admin.html` теперь прокручивается поверх глобального `overflow: hidden` клиентского SPA. Проверено в браузере на 390×844 и 1280×1080; `npm run test:unit` (47/47) и `npm run build` зелёные.

- [готово] **Базовая система памяти агента, `AGENTS.md` и `docs/`**
  (09.12.2026, `bf11461`). Созданы маршрутизатор `AGENTS.md`, редирект
  `CLAUDE.md`, `PRODUCT.md`, 13 документов `docs/` по методике Единства с
  контекстом `ISTINA` и Figma (`gvjsIjDGC1p43PxlMiMYVB`), а также сторож
  `tests/docs.test.mjs` (`npm run test:unit` 7/7).

- [готово] **Полноценная система криптографии (`backend/crypto/`) и базовый backend + PostgreSQL + Docker + Nginx**
  (09.12.2026, `3a3a439`). Реализованы `backend/crypto/` (HKDF-SHA256 + ротация
  `kid`, AES-256-GCM с AAD, слепые индексы, scrypt, TOTP с anti-replay, токены),
  перенесены механизмы входа и API админки из `ISTINA` (`backend/auth/`,
  `backend/server.mjs`), чистая схема PostgreSQL с ИИ-разделом
  (`backend/db/schema.sql`), Яндекс ID OAuth (`istina.nevarliki.ru`), Docker +
  Nginx и 16/16 зелёных unit-тестов (`tests/crypto.test.mjs`,
  `tests/backend.test.mjs`, `tests/docs.test.mjs`).

- [готово] **Вёрстка первых экранов: загрузка, вход (Яндекс ID) и онбординг знакомства на Lit + JS**
  (09.12.2026, `0c45c43`). Свёрстаны 6 экранов секции Figma `33:462` (`22:40`,
  `33:375`, `29:48`, `30:173`, `33:397`, `30:229`) и загрузка с вращающимся
  логотипом `33:470` поверх `hero-flower.mp4` с `#51332e` overlay. Подключены
  шрифты `Martian Grotesk uWd Bd` и `Martian Mono`, кнопка Яндекс ID 48px,
  Apple spring-анимации, corner smoothing, тактильная отдача и мягкое моргание
  «далее» через 6 с. `vite build` (166 ms) и `npm run test:unit` (19/19) зелёные.

- [готово] **Подключить PostgreSQL-адаптер (`pg`) и полный callback Яндекс ID + сохранение онбординга**
  (09.12.2026, `101a7ca`). Реализовано зашифрованное PostgreSQL-хранилище
  `backend/store/postgres-store.mjs` (`pg`, AES-256-GCM + AAD, слепые индексы),
  полный OAuth callback Яндекс ID (`/api/auth/yandex/callback`), клиентская
  httpOnly-сессия (`/api/client/me`) и сохранение роста/веса/имени из онбординга
  (`/api/client/onboarding`). `vite build` (160 ms) и `npm run test:unit` (20/20)
  зелёные.

- [готово] **Закрыть 4 находки аудита безопасности (GitHub Issue №1)**
  (09.12.2026, `9341a98`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/1 —
  доверенный `X-Real-IP` только от loopback/Docker + перезапись заголовков и CSP в
  `nginx/default.conf`, привязка OAuth `state` к httpOnly-cookie `istina_oauth_state`
  (Login CSRF) и блок `//evil.com` (Open Redirect), same-origin проверка и валидация
  полей `/api/client/onboarding`, rate-limit OAuth callback и passkey, HTTP-таймауты.
  Регрессионные unit-тесты в `tests/backend.test.mjs`, `npm run test:unit` (23/23)
  и `vite build` зелёные.

- [готово] **Черновая вёрстка Главной страницы: карусель, шторки деталей/мастера/абонемента, карта лояльности и флоу «Намекнуть»**
  (10.12.2026, `9f4e112`, фиксы `82fa350`). Свёрстан каркас экранов Figma
  `43:83`, `42:819`, `44:1382`, `42:1269`, `44:1646`, `44:1497`–`44:1612`
  (`src/home-screen.js`, `src/core/home-state.js`, `src/styles.css`,
  `tests/home.test.mjs`). **Нестабильная версия** — полная полировка анимаций,
  свайпов на телефоне и Lottie вынесена в Issue №8.

- [готово] **MVP: расширение backend/БД, новая админка на Lit, Профиль (`78:236`), движок Райдера (`82:281`), «как вам визит?» (`42:902`) и 3D-карта студии (`ул. 40 лет Победы, 1, Волжский`)**
  (15.12.2026, `73fe577`). Issues №2, №4, №6, №7 — реализован полный контур:
  `backend/store/mvp-extension.mjs`, `backend/server.mjs`, `backend/db/schema.sql`,
  админка `admin.html` / `src/admin-panel.js` в стиле Истины (клиенты, намёки,
  лояльность + редактирование уровней, быстрое списание абонементов, сертификаты
  2 видов + claim-ссылка, мастера с загрузкой видео и предпросмотром, настройки
  DIKIDI URL и адреса), клиентский Профиль, универсальный движок шаблонов
  райдера `src/rider-flow.js`, шторка «как вам визит?» и 3D-карта на MapLibre GL
  `src/studio-map-3d.js`. Закрытые разделы скрыты в навигации. `vite build` и
  `npm run test:unit` (29/29) зелёные.

- [готово] **Web Push (VAPID + Service Worker + конструктор в админке) и зашифрованные VK-бэкапы (Issue №4)**
  (16.12.2026, `c68336a`). Реализованы `backend/services/push-service.mjs`,
  `backend/services/vk-backup-service.mjs`, таблицы `push_subscriptions` /
  `push_campaigns` / `backup_runs`, Service Worker `public/sw.js`, живой тумблер
  пушей в Профиле, вкладки `пуши` и `бэкапы` в админке и тесты
  `tests/push-backup.test.mjs`. Закрыты GitHub Issues №2, №4, №6, №7.

- [готово] **Убрать хардкод демо-услуг в «Намекнуть» и починить отображение реальных СПА-программ из БД**
  (17.12.2026, `7730f9a`). Удалены `HINT_SERVICES` и `RECOMMENDED_PROGRAMS` из
  `src/home-screen.js`, добавлены реальные `services` в `/api/public/config`,
  починено чтение `name -> title` для программ, записей и истории, добавлено
  честное пустое состояние в колоде «Намекнуть» и регрессионные тесты
  (`npm run test:unit` 38/38 и `vite build` зелёные).

- [готово] **Реализовать Passkeys (WebAuthn) для админки с шифрованием по ГОСТ «Кузнечик»**
  (17.12.2026, `c3ec2e7`). Добавлена серверная верификация WebAuthn в
  `backend/auth/webauthn.mjs` (CBOR, COSE ES256/EdDSA/RS256, обязательные
  флаги UP/UV и защита от отката `signCount`), шифрование `public_key` и `label`
  по ГОСТ Р 34.12-2015 «Кузнечик» + AAD в `backend/store/postgres-store.mjs` и
  `backend/store/memory-store.mjs`, мультидоменный `resolveRelyingParty` в
  `backend/auth/passkeys.mjs`, маршруты `/api/auth/passkey/register` и
  `/api/auth/passkey/login` в `backend/server.mjs`, кнопки входа и добавления
  ключа в `src/admin-panel.js` и тесты `tests/passkeys.test.mjs`.

- [готово] **Подключить домен админки `isadmin.makark.ru` в Nginx**
  (17.12.2026, `fee4cc4`). Добавлен `isadmin.makark.ru` в `server_name`
  админского блока `nginx/default.conf`, чтобы запросы на него отдавали
  `admin.html`, а не уходили в `default_server` с `index.html`. На сервере
  остаётся прописать домен в хостовом Nginx/certbot (и при необходимости
  Passkeys обновить `ISTINA_ADMIN_RP_ID` / `ISTINA_ADMIN_ORIGIN` в `.env`).

- [готово] **Редактор СПА-программ с описаниями в админке и выделенный пакет security-тестов (`tests/security.test.mjs`)**
  (17.12.2026, `e29ddf9`). Добавлено поле `description` и `PUT /api/istina/services/:id`
  в БД/API/админке, убрана шаблонная заглушка описания программ в клиенте, закрыты
  IDOR в `/api/client/push/subscribe` и валидация `videoUrl` мастера от `javascript:`/`data:`,
  добавлен `tests/security.test.mjs` (`npm run test:unit` 41/41 и `vite build` зелёные).

- [готово] **Починить вход в админку, маршруты админки и добавить GitHub Actions CI** (19.12.2026, `1c58333`, ветка `fix/admin-login-errors`, `faeb6c0`, `14850e5`, `1159ec4`). Добавлены валидация JSON-тела и типов полей на `/api/auth/login`, защита от сбоя `writeAuditLog`, логирование 500-ошибок, поддержка `scrypt:v1:...` для Docker Compose v2, исправления маршрутов `/api/auth/session` и `/api/istina/clients/create` и CSRF-куки `istina_admin_csrf`, регрессионные тесты и CI workflow. `npm run test:unit` (43/43) и `vite build` (7.25s) зелёные. Грабли записаны в `docs/PITFALLS.md`; проверка на реальном сервере `isadmin.makark.ru` ждёт Макара (поправить `.env`).

- [готово] **Перенос доменов на `istina.makark.ru` и `isadmin.makark.ru` + стирание шторки уведомлений за обратной волной**
  (17.12.2026, `07945d6`, `4f8996e`). Шторка уведомлений при «прочитать всё»
  стирается радиальной маской строго за гребнем обратной волны (`aura-wave-fx.js`);
  домены обновлены в `nginx/default.conf`, `index.html`, `public/sitemap.xml`,
  `public/robots.txt`, `.env.example`, `scripts/setup-env.mjs`, `backend/` и `docs/`.

- [готово] **Аудит: мастера в PostgreSQL (`specialty` -> `specialization`) и логи гидрации (Issue №20)**
  (22.12.2026, `d0e86f7`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/20 —
  исправлено имя колонки `masters.specialization` в `backend/store/mvp-extension.mjs`
  и добавлено логирование сбоев `hydrateFromPostgres()` при старте.

- [готово] **Аудит: защита от двойного начисления визита лояльности при правке завершённой записи (Issue №23)**
  (22.12.2026, `d0e86f7`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/23 —
  начисляется `+1` визит только при переходе `prevStatus !== 'completed'`, покрыто тестом.

- [готово] **Аудит: обработка ошибок сохранения райдера и утечки ObjectURL/таймеров на фронте (Issue №24)**
  (22.12.2026, `d0e86f7`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/24 —
  добавлена проверка `res.ok` в `src/rider-flow.js`, `URL.revokeObjectURL` и
  очистка всех таймеров в `src/home-screen.js`.

- [готово] **QA браузерный: горизонтальный overflow вёрстки админки на 1280×900 и 390×844 + пустой select мастера (Issue №29)**
  (22.12.2026, `d0e86f7`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/29 —
  исправлена сетка `.admin-shell`/`.admin-sidebar`/`.admin-nav` и добавлена опция
  «мастер не выбран» в быстрой записи.

- [готово] **QA браузерный: Профиль клиента — мёртвая плитка абонементов/сертификатов, overflow настроек, обрезанная история и обновление Райдера (Issue №30)**
  (22.12.2026, `d0e86f7`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/30 —
  добавлено пустое состояние шторки абонементов/сертификатов, исправлена ширина
  плитки приватности, заголовок истории и синхронизация ответов Райдера.

- [готово] **QA браузерный: тексты клиента — «0 балла», админский текст на вкладке «Программы» и длинное тире (Issue №31)**
  (22.12.2026, `d0e86f7`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/31 —
  добавлено склонение `formatPointsRu`, гостевой текст пустого состояния программ и
  убрано длинное тире `—` из `siteTitle`/`siteDescription`.

- [готово] **QA браузерный: пустой экран приветствия (`farewell`) и перекрытие нижней навигации dev-тулбаром (Issue №32)**
  (22.12.2026, `d0e86f7`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/32 —
  dev-тулбар скрыт по умолчанию (включается по `?dev=1`) и не перекрывает таббар на 390px.

- [готово] **Полировка Главной: плавность анимаций, нативные свайпы на телефоне, шторки и Lottie в «Намекнуть» (Issue №8)**
  (23.12.2026, `690f24f`, `a886676`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/8 (закрыт) —
  доведены 120Hz прямые DOM-свайпы и слайдер, viewport без зума, PWA-шторка и шторка бонуса за отзыв.

- [потом] **Синхронизация записей DIKIDI -> Istina-Spa (Issue №3)**
  (16.12.2026). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/3 —
  отложено по решению Макара («синхронизация мимо пока что»).

- [готово] **Пересобрать макеты Figma «Здоровье» (`83:281`), «Программы» (`85:281`) и «Профиль» (`86:281`) без ИИ-слопа (Issue №9)**
  (15.12.2026, `74108f2`). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/9
  (закрыт) — все 3 секции пересобраны в чистой воздушной эстетике `43:83` и
  `82:281` без вложенных карточек и SaaS-бейджей.

- [потом] **Экран оценки визита «как вам визит?» (Figma `42:902`, Issue №7)**
  (10.12.2026). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/7 —
  шторка оценки после визита с ползунком `не понравилось` / `понравилось`,
  кнопкой `оценить` и ссылкой `не оценивать` (отложено по решению Макара).

- [потом] **3D-карта адреса студии в деталях записи (MapLibre GL + локальный OSM + 3D-модели, Issue №6)**
  (09.12.2026). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/6 —
  адрес `ул. 40 лет Победы, 1, Волжский`: выгрузка локального 3D-квартала из
  OpenStreetMap, палитра Истины, объёмные здания + `.glb` модели поверх карты,
  контекстный режим за час до визита и бесплатные deep-link переходы в Яндекс
  Карты / 2ГИС.

- [потом] **Клиентский вход через Яндекс ID и разделы супер-аппа (Главная, Wellness, Программы)**
  (09.12.2026). После базового бэкенда, админки и первых экранов вёрстки.

## Отложено

- [потом] **Гибридное постквантовое шифрование (ML-KEM FIPS 203 + ML-DSA FIPS 204, конверт `v2-pq`, Issue №5)**
  (09.12.2026). Issue: https://github.com/Excess-Lab/Istina-Spa/issues/5 —
  реализовать отдельным этапом поверх текущей версионированной схемы и ротации
  `kid`.

- [потом] **Гипотезы рекомендаций и дополнительные концепции Immersive Engine**
  (09.12.2026). Неутверждённые пункты из Figma `11:11`, `12:11` и `14:11`
  (шкалы, веса сигналов, персональный визуальный артефакт после медитации) —
  после утверждения базового flow.
