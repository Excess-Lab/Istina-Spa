-- Схема PostgreSQL для Istina-Spa (чистая БД без миграции из Strapi/ISTINA).
-- Все персональные данные хранятся зашифрованными (AES-256-GCM с AAD, колонки *_enc),
-- точный поиск работает по слепым индексам HMAC-SHA256 (колонки *_bidx).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS admin_users (
  id BIGSERIAL PRIMARY KEY,
  email_bidx TEXT NOT NULL UNIQUE,
  email_enc TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
  totp_secret_enc TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_passkeys (
  id BIGSERIAL PRIMARY KEY,
  admin_user_id BIGINT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports TEXT[] NOT NULL DEFAULT '{}',
  label TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_email_hash TEXT NOT NULL,
  session_id_hash TEXT,
  ip_hash TEXT,
  user_agent_hash TEXT,
  request_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  field_names TEXT[] NOT NULL DEFAULT '{}',
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created_at ON admin_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_action ON admin_audit_logs (action);

CREATE TABLE IF NOT EXISTS clients (
  id BIGSERIAL PRIMARY KEY,
  yandex_id_bidx TEXT UNIQUE,
  yandex_id_enc TEXT,
  phone_bidx TEXT UNIQUE,
  phone_enc TEXT,
  full_name_enc TEXT NOT NULL,
  email_bidx TEXT,
  email_enc TEXT,
  birth_date_enc TEXT,
  visits_count INTEGER NOT NULL DEFAULT 0,
  metadata_enc TEXT,
  anonymized_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_clients_email_bidx ON clients (email_bidx) WHERE email_bidx IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_clients_yandex_id_bidx ON clients (yandex_id_bidx) WHERE yandex_id_bidx IS NOT NULL;

CREATE TABLE IF NOT EXISTS masters (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  specialization TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS services (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes > 0),
  price_rub INTEGER NOT NULL CHECK (price_rub >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appointments (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  master_id BIGINT REFERENCES masters(id) ON DELETE SET NULL,
  service_id BIGINT REFERENCES services(id) ON DELETE SET NULL,
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'confirmed', 'completed', 'cancelled', 'no_show')),
  notes_enc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_appointments_start_at ON appointments (start_at);
CREATE INDEX IF NOT EXISTS idx_appointments_client_id ON appointments (client_id);

CREATE TABLE IF NOT EXISTS consent_documents (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL,
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  body_text TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (slug, version)
);

CREATE TABLE IF NOT EXISTS forms (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  active_version_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS form_versions (
  id BIGSERIAL PRIMARY KEY,
  form_id BIGINT NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  schema_json JSONB NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (form_id, version)
);

CREATE TABLE IF NOT EXISTS submissions (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES clients(id) ON DELETE RESTRICT,
  form_version_id BIGINT NOT NULL REFERENCES form_versions(id) ON DELETE RESTRICT,
  consent_document_id BIGINT NOT NULL REFERENCES consent_documents(id) ON DELETE RESTRICT,
  consent_accepted_at TIMESTAMPTZ NOT NULL,
  consent_source TEXT NOT NULL,
  consent_ip_hash TEXT,
  consent_user_agent_hash TEXT,
  consent_revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS submission_answers (
  id BIGSERIAL PRIMARY KEY,
  submission_id BIGINT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
  question_key TEXT NOT NULL,
  answer_enc TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_submission_answers_submission_id ON submission_answers (submission_id);

-- ИИ-раздел: диалоги ассистента (зашифрованы AES-256-GCM с AAD),
-- рекомендации по раздельным профилям (wellness / spa) и добровольные оценки визитов.
CREATE TABLE IF NOT EXISTS ai_conversations (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  section TEXT NOT NULL DEFAULT 'assistant' CHECK (section IN ('assistant', 'wellness', 'spa')),
  title_enc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id BIGINT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content_enc TEXT NOT NULL,
  metadata_enc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation_id ON ai_messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS ai_recommendations (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  profile_type TEXT NOT NULL CHECK (profile_type IN ('wellness', 'spa')),
  item_ref TEXT NOT NULL,
  score DOUBLE PRECISION NOT NULL,
  rationale_enc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_recommendations_client_profile ON ai_recommendations (client_id, profile_type, score DESC);

-- Настройки студии (DIKIDI URL, адрес, уровни лояльности, шаблон райдера).
CREATE TABLE IF NOT EXISTS studio_settings (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Расширение мастеров под видеовизитки и предпросмотр.
ALTER TABLE masters ADD COLUMN IF NOT EXISTS experience_years INTEGER NOT NULL DEFAULT 0;
ALTER TABLE masters ADD COLUMN IF NOT EXISTS bio TEXT NOT NULL DEFAULT '';
ALTER TABLE masters ADD COLUMN IF NOT EXISTS video_url TEXT NOT NULL DEFAULT '';

-- Входящие намёки на подарки (ПДн получателя зашифрованы).
CREATE TABLE IF NOT EXISTS gift_hints (
  id BIGSERIAL PRIMARY KEY,
  sender_client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL,
  service_title TEXT NOT NULL,
  recipient_name_enc TEXT,
  recipient_phone_enc TEXT NOT NULL,
  recipient_phone_bidx TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'contacted', 'completed', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Абонементы и сертификаты двух видов (deposit / service) с одноразовой claim-ссылкой.
CREATE TABLE IF NOT EXISTS subscriptions (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  total_visits INTEGER NOT NULL CHECK (total_visits > 0),
  used_visits INTEGER NOT NULL DEFAULT 0 CHECK (used_visits >= 0),
  claim_token_hash TEXT UNIQUE,
  claimed_at TIMESTAMPTZ,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE certificates ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS certificates (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('deposit', 'service')),
  amount_rub INTEGER NOT NULL DEFAULT 0,
  balance_rub INTEGER NOT NULL DEFAULT 0,
  service_title TEXT NOT NULL DEFAULT '',
  claim_token_hash TEXT UNIQUE,
  claimed_at TIMESTAMPTZ,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE certificates ADD COLUMN IF NOT EXISTS used_at TIMESTAMPTZ;

-- Карта лояльности и оценки визитов («как вам визит?»).
CREATE TABLE IF NOT EXISTS loyalty_accounts (
  client_id BIGINT PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  points INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  visits_count INTEGER NOT NULL DEFAULT 0 CHECK (visits_count >= 0),
  card_number TEXT NOT NULL UNIQUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE loyalty_accounts ADD COLUMN IF NOT EXISTS visits_count INTEGER NOT NULL DEFAULT 0;

-- Зашифрованные ответы райдера гостя.
CREATE TABLE IF NOT EXISTS client_riders (
  client_id BIGINT PRIMARY KEY,
  data_enc TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS visit_ratings (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL,
  appointment_id BIGINT REFERENCES appointments(id) ON DELETE SET NULL,
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
  comment_enc TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Web Push подписки (endpoint и ключи шифруются) и журнал рассылок.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT REFERENCES clients(id) ON DELETE SET NULL,
  audience TEXT NOT NULL DEFAULT 'client' CHECK (audience IN ('client', 'admin')),
  endpoint_hash TEXT NOT NULL UNIQUE,
  subscription_enc TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'client';

CREATE TABLE IF NOT EXISTS push_campaigns (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_url TEXT NOT NULL DEFAULT '/',
  tag TEXT NOT NULL DEFAULT 'istina-news',
  targeted_count INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  removed_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Журнал зашифрованных бэкапов (VK / локальное скачивание).
CREATE TABLE IF NOT EXISTS backup_runs (
  id BIGSERIAL PRIMARY KEY,
  target TEXT NOT NULL CHECK (target IN ('vk', 'download')),
  status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
  filename TEXT NOT NULL,
  bytes INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT NOT NULL,
  vk_attachment TEXT NOT NULL DEFAULT '',
  actor_email TEXT NOT NULL DEFAULT '',
  error_text TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Клиентские уведомления (сохраняем статус прочитано / не прочитано).
CREATE TABLE IF NOT EXISTS client_notifications (
  id BIGSERIAL PRIMARY KEY,
  client_id BIGINT REFERENCES clients(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_notifications_client_read
  ON client_notifications (client_id, is_read, created_at DESC);
