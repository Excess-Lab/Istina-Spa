/*
  PostgreSQL-хранилище (pg) с шифрованием всех ПДн в покое (AES-256-GCM + AAD)
  и точным поиском по слепым индексам HMAC-SHA256 (с поддержкой ротации kid).

  Реализует единый контракт с backend/store/memory-store.mjs.
*/
import pg from 'pg';
import {
  computeBlindIndex,
  computeBlindIndexCandidates,
  decryptField,
  decryptJson,
  encryptField,
  encryptJson,
  formatPhone,
  hashAuditValue,
  isEncryptedEnvelope,
  normalizeEmail,
  normalizePhone,
} from '../crypto/index.mjs';

const { Pool } = pg;

export function createPostgresStore({ keyRing, pool, connectionString }) {
  if (!keyRing) throw new Error('KeyRing is required for createPostgresStore.');
  const db = pool || new Pool({ connectionString });

  function decryptClientRow(row) {
    if (!row) return null;
    const phone = row.phone_enc ? decryptField(keyRing, row.phone_enc, { aad: `clients:phone:${row.id}` }) : null;
    const metadata = row.metadata_enc ? decryptJson(keyRing, row.metadata_enc, { aad: `clients:metadata:${row.id}` }) : null;
    return {
      id: Number(row.id),
      phone,
      phoneFormatted: phone ? formatPhone(phone) : null,
      fullName: decryptField(keyRing, row.full_name_enc, { aad: `clients:full_name:${row.id}` }),
      email: row.email_enc ? decryptField(keyRing, row.email_enc, { aad: `clients:email:${row.id}` }) : null,
      birthDate: row.birth_date_enc ? decryptField(keyRing, row.birth_date_enc, { aad: `clients:birth_date:${row.id}` }) : null,
      visitsCount: Number(row.visits_count || 0),
      heightCm: metadata?.heightCm ?? null,
      weightKg: metadata?.weightKg ?? null,
      onboardingCompleted: Boolean(metadata?.onboardingCompletedAt),
      metadata,
      anonymizedAt: row.anonymized_at ? new Date(row.anonymized_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }

  async function createClient({ phone, fullName, email = null, birthDate = null, metadata = null }) {
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      throw Object.assign(new Error('Invalid Russian phone number.'), { statusCode: 400 });
    }
    const candidates = computeBlindIndexCandidates(keyRing, normalizedPhone, { context: 'clients:phone' });
    const existing = await db.query('SELECT id FROM clients WHERE phone_bidx = ANY($1) LIMIT 1', [candidates]);
    if (existing.rows.length) {
      throw Object.assign(new Error('Client with this phone already exists.'), { statusCode: 409 });
    }

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const seq = await client.query("SELECT nextval(pg_get_serial_sequence('clients', 'id')) AS id");
      const id = Number(seq.rows[0].id);
      const normalizedEmail = normalizeEmail(email);

      const inserted = await client.query(
        `INSERT INTO clients (
          id, phone_bidx, phone_enc, full_name_enc, email_bidx, email_enc, birth_date_enc, metadata_enc
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *`,
        [
          id,
          computeBlindIndex(keyRing, normalizedPhone, { context: 'clients:phone' }),
          encryptField(keyRing, normalizedPhone, { aad: `clients:phone:${id}` }),
          encryptField(keyRing, String(fullName || '').trim(), { aad: `clients:full_name:${id}` }),
          normalizedEmail ? computeBlindIndex(keyRing, normalizedEmail, { context: 'clients:email' }) : null,
          normalizedEmail ? encryptField(keyRing, normalizedEmail, { aad: `clients:email:${id}` }) : null,
          birthDate ? encryptField(keyRing, String(birthDate), { aad: `clients:birth_date:${id}` }) : null,
          metadata ? encryptJson(keyRing, metadata, { aad: `clients:metadata:${id}` }) : null,
        ],
      );
      await client.query('COMMIT');
      return decryptClientRow(inserted.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async function upsertClientByYandexId({
    yandexId,
    fullName = '',
    email = null,
    phone = null,
    yandexLogin = null,
    yandexFirstName = null,
    yandexLastName = null,
    yandexDisplayName = null,
  }) {
    const cleanYandexId = String(yandexId || '').trim();
    if (!cleanYandexId) {
      throw Object.assign(new Error('Yandex ID is required.'), { statusCode: 400 });
    }
    const yandexProfile = {
      login: yandexLogin ? String(yandexLogin).trim() : null,
      firstName: yandexFirstName ? String(yandexFirstName).trim() : null,
      lastName: yandexLastName ? String(yandexLastName).trim() : null,
      displayName: yandexDisplayName ? String(yandexDisplayName).trim() : null,
    };
    const hasYandexMeta = Boolean(
      yandexProfile.login || yandexProfile.firstName || yandexProfile.lastName || yandexProfile.displayName,
    );
    const candidates = computeBlindIndexCandidates(keyRing, cleanYandexId, { context: 'clients:yandex_id' });
    const found = await db.query('SELECT * FROM clients WHERE yandex_id_bidx = ANY($1) LIMIT 1', [candidates]);
    if (found.rows.length) {
      const existingRow = found.rows[0];
      if (hasYandexMeta) {
        const prevMeta = existingRow.metadata_enc
          ? decryptJson(keyRing, existingRow.metadata_enc, { aad: `clients:metadata:${existingRow.id}` })
          : {};
        const nextMeta = {
          ...(prevMeta || {}),
          yandexProfile: { ...(prevMeta?.yandexProfile || {}), ...yandexProfile },
        };
        const updated = await db.query(
          'UPDATE clients SET metadata_enc = $2, updated_at = NOW() WHERE id = $1 RETURNING *',
          [existingRow.id, encryptJson(keyRing, nextMeta, { aad: `clients:metadata:${existingRow.id}` })],
        );
        return { client: decryptClientRow(updated.rows[0]), isNew: false };
      }
      return { client: decryptClientRow(existingRow), isNew: false };
    }

    const normalizedPhone = normalizePhone(phone);
    const normalizedEmail = normalizeEmail(email);

    // Если клиента ранее завели в CRM по телефону (без привязанного Yandex ID), привязываем Yandex ID к существующей записи.
    // Защита от Account Takeover (#75): никогда не перезаписываем уже привязанный yandex_id_bidx!
    if (normalizedPhone) {
      const phoneCandidates = computeBlindIndexCandidates(keyRing, normalizedPhone, { context: 'clients:phone' });
      const byPhone = await db.query(
        'SELECT * FROM clients WHERE phone_bidx = ANY($1) AND yandex_id_bidx IS NULL AND anonymized_at IS NULL LIMIT 1',
        [phoneCandidates],
      );
      if (byPhone.rows.length) {
        const existingRow = byPhone.rows[0];
        const prevMeta = existingRow.metadata_enc
          ? decryptJson(keyRing, existingRow.metadata_enc, { aad: `clients:metadata:${existingRow.id}` })
          : {};
        const nextMeta = hasYandexMeta
          ? { ...(prevMeta || {}), yandexProfile: { ...(prevMeta?.yandexProfile || {}), ...yandexProfile } }
          : prevMeta;
        const updated = await db.query(
          `UPDATE clients
           SET yandex_id_bidx = $2,
               yandex_id_enc = $3,
               email_bidx = COALESCE(email_bidx, $4),
               email_enc = COALESCE(email_enc, $5),
               metadata_enc = $6,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [
            existingRow.id,
            computeBlindIndex(keyRing, cleanYandexId, { context: 'clients:yandex_id' }),
            encryptField(keyRing, cleanYandexId, { aad: `clients:yandex_id:${existingRow.id}` }),
            normalizedEmail ? computeBlindIndex(keyRing, normalizedEmail, { context: 'clients:email' }) : null,
            normalizedEmail ? encryptField(keyRing, normalizedEmail, { aad: `clients:email:${existingRow.id}` }) : null,
            nextMeta && Object.keys(nextMeta).length
              ? encryptJson(keyRing, nextMeta, { aad: `clients:metadata:${existingRow.id}` })
              : existingRow.metadata_enc,
          ],
        );
        return { client: decryptClientRow(updated.rows[0]), isNew: false };
      }
    }

    const dbClient = await db.connect();
    try {
      await dbClient.query('BEGIN');
      const seq = await dbClient.query("SELECT nextval(pg_get_serial_sequence('clients', 'id')) AS id");
      const id = Number(seq.rows[0].id);
      const initMeta = hasYandexMeta ? { yandexProfile } : null;

      const inserted = await dbClient.query(
        `INSERT INTO clients (
          id, yandex_id_bidx, yandex_id_enc, phone_bidx, phone_enc, full_name_enc, email_bidx, email_enc, metadata_enc
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *`,
        [
          id,
          computeBlindIndex(keyRing, cleanYandexId, { context: 'clients:yandex_id' }),
          encryptField(keyRing, cleanYandexId, { aad: `clients:yandex_id:${id}` }),
          normalizedPhone ? computeBlindIndex(keyRing, normalizedPhone, { context: 'clients:phone' }) : null,
          normalizedPhone ? encryptField(keyRing, normalizedPhone, { aad: `clients:phone:${id}` }) : null,
          encryptField(keyRing, String(fullName || '').trim(), { aad: `clients:full_name:${id}` }),
          normalizedEmail ? computeBlindIndex(keyRing, normalizedEmail, { context: 'clients:email' }) : null,
          normalizedEmail ? encryptField(keyRing, normalizedEmail, { aad: `clients:email:${id}` }) : null,
          initMeta ? encryptJson(keyRing, initMeta, { aad: `clients:metadata:${id}` }) : null,
        ],
      );
      await dbClient.query('COMMIT');
      return { client: decryptClientRow(inserted.rows[0]), isNew: true };
    } catch (err) {
      await dbClient.query('ROLLBACK');
      throw err;
    } finally {
      dbClient.release();
    }
  }

  async function saveClientOnboarding(id, { name, birthDate = null, heightCm = null, weightKg = null }) {
    const existing = await getClientById(id);
    if (!existing) return null;
    const nextMeta = {
      ...(existing.metadata || {}),
      heightCm: heightCm !== null && heightCm !== undefined ? Number(heightCm) : existing.metadata?.heightCm ?? null,
      weightKg: weightKg !== null && weightKg !== undefined ? Number(weightKg) : existing.metadata?.weightKg ?? null,
      onboardingCompletedAt: new Date().toISOString(),
    };
    const nextName = String(name || '').trim() || existing.fullName;
    const nextBirthEnc = birthDate
      ? encryptField(keyRing, String(birthDate).trim(), { aad: `clients:birth_date:${id}` })
      : existing.birthDate
        ? encryptField(keyRing, existing.birthDate, { aad: `clients:birth_date:${id}` })
        : null;
    const updated = await db.query(
      `UPDATE clients
       SET full_name_enc = $2, birth_date_enc = $3, metadata_enc = $4, updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [
        Number(id),
        encryptField(keyRing, nextName, { aad: `clients:full_name:${id}` }),
        nextBirthEnc,
        encryptJson(keyRing, nextMeta, { aad: `clients:metadata:${id}` }),
      ],
    );
    return decryptClientRow(updated.rows[0]);
  }

  async function getClientById(id) {
    const res = await db.query('SELECT * FROM clients WHERE id = $1', [Number(id)]);
    return decryptClientRow(res.rows[0]);
  }

  async function findClientByPhone(rawPhone) {
    const normalizedPhone = normalizePhone(rawPhone);
    if (!normalizedPhone) return null;
    const candidates = computeBlindIndexCandidates(keyRing, normalizedPhone, { context: 'clients:phone' });
    const res = await db.query('SELECT * FROM clients WHERE phone_bidx = ANY($1) LIMIT 1', [candidates]);
    return decryptClientRow(res.rows[0]);
  }

  async function searchClients({ query = '' } = {}) {
    const clean = String(query || '').trim();
    if (!clean) {
      const res = await db.query('SELECT * FROM clients ORDER BY id DESC LIMIT 200');
      return res.rows.map(decryptClientRow);
    }
    const byPhone = await findClientByPhone(clean);
    if (byPhone) return [byPhone];

    const res = await db.query('SELECT * FROM clients ORDER BY id DESC LIMIT 500');
    const lower = clean.toLowerCase();
    return res.rows
      .map(decryptClientRow)
      .filter((c) => c.fullName.toLowerCase().includes(lower) || (c.email && c.email.toLowerCase().includes(lower)));
  }

  async function updateClient(id, patch = {}) {
    const existing = await getClientById(id);
    if (!existing) return null;
    const sets = ['updated_at = NOW()'];
    const params = [Number(id)];

    if (patch.fullName !== undefined) {
      params.push(encryptField(keyRing, String(patch.fullName).trim(), { aad: `clients:full_name:${id}` }));
      sets.push(`full_name_enc = $${params.length}`);
    }
    if (patch.email !== undefined) {
      const norm = normalizeEmail(patch.email);
      params.push(norm ? computeBlindIndex(keyRing, norm, { context: 'clients:email' }) : null);
      sets.push(`email_bidx = $${params.length}`);
      params.push(norm ? encryptField(keyRing, norm, { aad: `clients:email:${id}` }) : null);
      sets.push(`email_enc = $${params.length}`);
    }
    if (patch.birthDate !== undefined) {
      params.push(patch.birthDate ? encryptField(keyRing, String(patch.birthDate), { aad: `clients:birth_date:${id}` }) : null);
      sets.push(`birth_date_enc = $${params.length}`);
    }

    const res = await db.query(`UPDATE clients SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
    return decryptClientRow(res.rows[0]);
  }

  async function createMaster({ name, specialization = '' }) {
    const res = await db.query(
      'INSERT INTO masters (name, specialization) VALUES ($1, $2) RETURNING *',
      [String(name || '').trim(), String(specialization || '').trim()],
    );
    const r = res.rows[0];
    return { id: Number(r.id), name: r.name, specialization: r.specialization, isActive: r.is_active, createdAt: new Date(r.created_at).toISOString() };
  }

  async function listMasters() {
    const res = await db.query('SELECT * FROM masters WHERE is_active = TRUE ORDER BY id ASC');
    return res.rows.map((r) => ({ id: Number(r.id), name: r.name, specialization: r.specialization, isActive: r.is_active, createdAt: new Date(r.created_at).toISOString() }));
  }

  async function deleteMaster(id) {
    const res = await db.query('UPDATE masters SET is_active = FALSE WHERE id = $1 RETURNING id', [Number(id)]);
    return res.rowCount > 0;
  }

  let servicesSchemaReady = false;
  async function ensureServicesSchema() {
    if (servicesSchemaReady) return;
    await db.query("ALTER TABLE services ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''");
    servicesSchemaReady = true;
  }

  async function createService({ name, durationMinutes, priceRub, description = '' }) {
    await ensureServicesSchema();
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      throw Object.assign(new Error('Service name is required.'), { statusCode: 400 });
    }
    const res = await db.query(
      'INSERT INTO services (name, description, duration_minutes, price_rub) VALUES ($1, $2, $3, $4) RETURNING *',
      [cleanName, String(description || '').trim(), Math.max(1, Number(durationMinutes) || 60), Math.max(0, Number(priceRub) || 0)],
    );
    const r = res.rows[0];
    return {
      id: Number(r.id),
      name: r.name,
      description: r.description || '',
      durationMinutes: r.duration_minutes,
      priceRub: r.price_rub,
      isActive: r.is_active,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async function updateService(id, { name, durationMinutes, priceRub, description } = {}) {
    await ensureServicesSchema();
    const existingRes = await db.query('SELECT * FROM services WHERE id = $1 AND is_active = TRUE', [Number(id)]);
    if (!existingRes.rows.length) return null;
    const prev = existingRes.rows[0];
    const nextName = name !== undefined ? String(name || '').trim() : prev.name;
    if (!nextName) {
      throw Object.assign(new Error('Service name is required.'), { statusCode: 400 });
    }
    const nextDesc = description !== undefined ? String(description || '').trim() : (prev.description || '');
    const nextDur = durationMinutes !== undefined ? Math.max(1, Number(durationMinutes) || prev.duration_minutes) : prev.duration_minutes;
    const nextPrice = priceRub !== undefined ? Math.max(0, Number(priceRub) || 0) : prev.price_rub;
    const res = await db.query(
      'UPDATE services SET name = $1, description = $2, duration_minutes = $3, price_rub = $4 WHERE id = $5 RETURNING *',
      [nextName, nextDesc, nextDur, nextPrice, Number(id)],
    );
    const r = res.rows[0];
    return {
      id: Number(r.id),
      name: r.name,
      description: r.description || '',
      durationMinutes: r.duration_minutes,
      priceRub: r.price_rub,
      isActive: r.is_active,
      createdAt: new Date(r.created_at).toISOString(),
    };
  }

  async function listServices() {
    await ensureServicesSchema();
    const res = await db.query('SELECT * FROM services WHERE is_active = TRUE ORDER BY id ASC');
    return res.rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      description: r.description || '',
      durationMinutes: r.duration_minutes,
      priceRub: r.price_rub,
      isActive: r.is_active,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async function deleteService(id) {
    const res = await db.query('UPDATE services SET is_active = FALSE WHERE id = $1 RETURNING id', [Number(id)]);
    return res.rowCount > 0;
  }

  async function createAppointment({ clientId, masterId = null, serviceId = null, startAt, endAt, notes = null }) {
    const startMs = Date.parse(String(startAt || ''));
    const endMs = Date.parse(String(endAt || ''));
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw Object.assign(
        new Error('Некорректное время записи: время окончания должно быть позже начала.'),
        { statusCode: 400 },
      );
    }
    const exists = await db.query('SELECT id FROM clients WHERE id = $1', [Number(clientId)]);
    if (!exists.rows.length) {
      throw Object.assign(new Error('Client not found.'), { statusCode: 404 });
    }
    let safeMasterId = masterId ? Number(masterId) : null;
    if (safeMasterId) {
      const mExists = await db.query('SELECT id FROM masters WHERE id = $1', [safeMasterId]);
      if (!mExists.rows.length) safeMasterId = null;
    }
    let safeServiceId = serviceId ? Number(serviceId) : null;
    if (safeServiceId) {
      const sExists = await db.query('SELECT id FROM services WHERE id = $1', [safeServiceId]);
      if (!sExists.rows.length) safeServiceId = null;
    }
    const dbClient = await db.connect();
    try {
      await dbClient.query('BEGIN');
      const seq = await dbClient.query("SELECT nextval(pg_get_serial_sequence('appointments', 'id')) AS id");
      const id = Number(seq.rows[0].id);
      const res = await dbClient.query(
        `INSERT INTO appointments (id, client_id, master_id, service_id, start_at, end_at, notes_enc)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [
          id,
          Number(clientId),
          safeMasterId,
          safeServiceId,
          String(startAt),
          String(endAt),
          notes ? encryptField(keyRing, String(notes), { aad: `appointments:notes:${id}` }) : null,
        ],
      );
      await dbClient.query('COMMIT');
      const r = res.rows[0];
      return {
        id: Number(r.id),
        clientId: Number(r.client_id),
        masterId: r.master_id ? Number(r.master_id) : null,
        serviceId: r.service_id ? Number(r.service_id) : null,
        startAt: new Date(r.start_at).toISOString(),
        endAt: new Date(r.end_at).toISOString(),
        status: r.status,
        notes: notes ? String(notes) : null,
        createdAt: new Date(r.created_at).toISOString(),
      };
    } catch (err) {
      await dbClient.query('ROLLBACK');
      throw err;
    } finally {
      dbClient.release();
    }
  }

  async function listAppointments() {
    const res = await db.query('SELECT * FROM appointments ORDER BY start_at DESC LIMIT 500');
    return res.rows.reverse().map((r) => ({
      id: Number(r.id),
      clientId: Number(r.client_id),
      masterId: r.master_id ? Number(r.master_id) : null,
      serviceId: r.service_id ? Number(r.service_id) : null,
      startAt: new Date(r.start_at).toISOString(),
      endAt: new Date(r.end_at).toISOString(),
      status: r.status,
      notes: r.notes_enc ? decryptField(keyRing, r.notes_enc, { aad: `appointments:notes:${r.id}` }) : null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async function updateAppointment(id, patch = {}) {
    if (patch.startAt !== undefined || patch.endAt !== undefined) {
      const existing = await db.query('SELECT start_at, end_at FROM appointments WHERE id = $1', [Number(id)]);
      if (!existing.rows.length) return null;
      const nextStartMs = Date.parse(String(patch.startAt ?? existing.rows[0].start_at));
      const nextEndMs = Date.parse(String(patch.endAt ?? existing.rows[0].end_at));
      if (!Number.isFinite(nextStartMs) || !Number.isFinite(nextEndMs) || nextEndMs <= nextStartMs) {
        throw Object.assign(
          new Error('Некорректное время записи: время окончания должно быть позже начала.'),
          { statusCode: 400 },
        );
      }
    }
    const ALLOWED_APPT_STATUSES = new Set(['scheduled', 'confirmed', 'completed', 'cancelled', 'no_show']);
    if (patch.status !== undefined && !ALLOWED_APPT_STATUSES.has(String(patch.status))) {
      throw Object.assign(new Error('Некорректный статус записи.'), { statusCode: 400 });
    }
    const sets = ['updated_at = NOW()'];
    const params = [Number(id)];
    if (patch.status) {
      params.push(String(patch.status));
      sets.push(`status = $${params.length}`);
    }
    if (patch.startAt) {
      params.push(String(patch.startAt));
      sets.push(`start_at = $${params.length}`);
    }
    if (patch.endAt) {
      params.push(String(patch.endAt));
      sets.push(`end_at = $${params.length}`);
    }
    if (patch.masterId !== undefined) {
      let safeMasterId = patch.masterId ? Number(patch.masterId) : null;
      if (safeMasterId) {
        const mExists = await db.query('SELECT id FROM masters WHERE id = $1', [safeMasterId]);
        if (!mExists.rows.length) safeMasterId = null;
      }
      params.push(safeMasterId);
      sets.push(`master_id = $${params.length}`);
    }
    if (patch.serviceId !== undefined) {
      let safeServiceId = patch.serviceId ? Number(patch.serviceId) : null;
      if (safeServiceId) {
        const sExists = await db.query('SELECT id FROM services WHERE id = $1', [safeServiceId]);
        if (!sExists.rows.length) safeServiceId = null;
      }
      params.push(safeServiceId);
      sets.push(`service_id = $${params.length}`);
    }
    if (patch.notes !== undefined) {
      params.push(patch.notes ? encryptField(keyRing, String(patch.notes), { aad: `appointments:notes:${id}` }) : null);
      sets.push(`notes_enc = $${params.length}`);
    }
    const res = await db.query(`UPDATE appointments SET ${sets.join(', ')} WHERE id = $1 RETURNING *`, params);
    if (!res.rows.length) return null;
    const r = res.rows[0];
    return {
      id: Number(r.id),
      clientId: Number(r.client_id),
      masterId: r.master_id ? Number(r.master_id) : null,
      serviceId: r.service_id ? Number(r.service_id) : null,
      startAt: new Date(r.start_at).toISOString(),
      endAt: new Date(r.end_at).toISOString(),
      status: r.status,
      notes: r.notes_enc ? decryptField(keyRing, r.notes_enc, { aad: `appointments:notes:${r.id}` }) : null,
    };
  }

  async function listSubmissionsByClient(clientId) {
    const subs = await db.query('SELECT * FROM submissions WHERE client_id = $1 ORDER BY created_at DESC', [Number(clientId)]);
    const out = [];
    for (const s of subs.rows) {
      const ans = await db.query('SELECT question_key, answer_enc FROM submission_answers WHERE submission_id = $1', [s.id]);
      const answers = {};
      for (const a of ans.rows) {
        answers[a.question_key] = decryptJson(keyRing, a.answer_enc, { aad: `submission_answers:${s.id}:${a.question_key}` });
      }
      out.push({
        id: Number(s.id),
        clientId: Number(s.client_id),
        formVersion: Number(s.form_version_id),
        consentAcceptedAt: new Date(s.consent_accepted_at).toISOString(),
        consentRevokedAt: s.consent_revoked_at ? new Date(s.consent_revoked_at).toISOString() : null,
        answers,
      });
    }
    return out;
  }

  async function exportSubjectByPhone(rawPhone) {
    const client = await findClientByPhone(rawPhone);
    if (!client) return null;
    const appointments = (await listAppointments()).filter((a) => a.clientId === client.id);
    const submissions = await listSubmissionsByClient(client.id);
    return { client, appointments, submissions };
  }

  async function revokeConsentByPhone(rawPhone) {
    const client = await findClientByPhone(rawPhone);
    if (!client) return { found: false, revokedCount: 0 };
    const res = await db.query(
      'UPDATE submissions SET consent_revoked_at = NOW() WHERE client_id = $1 AND consent_revoked_at IS NULL',
      [client.id],
    );
    return { found: true, clientId: client.id, revokedCount: res.rowCount };
  }

  async function anonymizeClientById(id) {
    const client = await getClientById(id);
    if (!client) return { found: false };
    const anonTag = `deleted-${client.id}`;
    const res = await db.query(
      `UPDATE clients
       SET yandex_id_bidx = NULL, yandex_id_enc = NULL,
           phone_bidx = $2, phone_enc = $3, full_name_enc = $4,
           email_bidx = NULL, email_enc = NULL, birth_date_enc = NULL,
           metadata_enc = NULL, anonymized_at = NOW(), updated_at = NOW()
       WHERE id = $1
       RETURNING anonymized_at`,
      [
        client.id,
        computeBlindIndex(keyRing, anonTag, { context: 'clients:phone' }),
        encryptField(keyRing, anonTag, { aad: `clients:phone:${client.id}` }),
        encryptField(keyRing, 'Удалённый профиль', { aad: `clients:full_name:${client.id}` }),
      ],
    );
    await db.query('UPDATE submissions SET consent_revoked_at = NOW() WHERE client_id = $1 AND consent_revoked_at IS NULL', [client.id]);
    await db.query('DELETE FROM submission_answers WHERE submission_id IN (SELECT id FROM submissions WHERE client_id = $1)', [client.id]).catch(() => {});
    await db.query('UPDATE appointments SET notes_enc = NULL WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('DELETE FROM visit_ratings WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('UPDATE gift_hints SET sender_client_id = NULL, sender_name_enc = NULL WHERE sender_client_id = $1', [client.id]).catch(() => {});
    await db.query('DELETE FROM ai_recommendations WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('DELETE FROM ai_conversations WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('DELETE FROM client_riders WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('DELETE FROM client_notifications WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('DELETE FROM push_subscriptions WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('DELETE FROM loyalty_accounts WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('UPDATE subscriptions SET client_id = NULL WHERE client_id = $1', [client.id]).catch(() => {});
    await db.query('UPDATE certificates SET client_id = NULL WHERE client_id = $1', [client.id]).catch(() => {});
    return { found: true, clientId: client.id, anonymizedAt: new Date(res.rows[0].anonymized_at).toISOString() };
  }

  async function anonymizeSubjectByPhone(rawPhone) {
    const client = await findClientByPhone(rawPhone);
    if (!client) return { found: false };
    return anonymizeClientById(client.id);
  }

  async function writeAuditLog({ actorEmail, sessionId, ip, userAgent, requestId, action, entityType, entityId = null, fieldNames = [], status = 'ok' }) {
    const res = await db.query(
      `INSERT INTO admin_audit_logs (
        actor_email_hash, session_id_hash, ip_hash, user_agent_hash,
        request_id, action, entity_type, entity_id, field_names, status
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        hashAuditValue(keyRing, normalizeEmail(actorEmail) || 'anonymous', { context: 'audit:email' }),
        sessionId ? hashAuditValue(keyRing, sessionId, { context: 'audit:session' }) : null,
        ip ? hashAuditValue(keyRing, ip, { context: 'audit:ip' }) : null,
        userAgent ? hashAuditValue(keyRing, userAgent, { context: 'audit:ua' }) : null,
        String(requestId || ''),
        String(action),
        String(entityType),
        entityId !== null && entityId !== undefined ? String(entityId) : null,
        Array.isArray(fieldNames) ? fieldNames : [],
        String(status),
      ],
    );
    return res.rows[0];
  }

  async function listAuditLogs({ limit = 100 } = {}) {
    const safeLimit = Math.min(Math.max(1, Number(limit) || 100), 500);
    const res = await db.query('SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT $1', [safeLimit]);
    return res.rows;
  }

  async function getStats() {
    const res = await db.query(`
      SELECT
        (SELECT COUNT(*)::int FROM clients) AS clients,
        (SELECT COUNT(*)::int FROM appointments) AS appointments,
        (SELECT COUNT(*)::int FROM masters WHERE is_active = TRUE) AS masters,
        (SELECT COUNT(*)::int FROM services WHERE is_active = TRUE) AS services,
        (SELECT COUNT(*)::int FROM submissions) AS submissions,
        (SELECT COUNT(*)::int FROM admin_audit_logs) AS audit_logs
    `);
    const r = res.rows[0];
    return {
      clients: r.clients,
      appointments: r.appointments,
      masters: r.masters,
      services: r.services,
      submissions: r.submissions,
      auditLogs: r.audit_logs,
    };
  }

  async function ensureAdminUserId(email, role = 'admin') {
    const norm = normalizeEmail(email);
    const candidates = computeBlindIndexCandidates(keyRing, norm, { context: 'admin_users:email' });
    const existing = await db.query('SELECT id FROM admin_users WHERE email_bidx = ANY($1) LIMIT 1', [candidates]);
    if (existing.rows.length) {
      return Number(existing.rows[0].id);
    }
    const emailBidx = computeBlindIndex(keyRing, norm, { context: 'admin_users:email' });
    const emailEnc = encryptField(keyRing, norm, {
      aad: `admin_users:email:${emailBidx}`,
      cipherSuite: 'kuznyechik',
    });
    const safeRole = ['admin', 'operator', 'viewer'].includes(role) ? role : 'admin';
    const inserted = await db.query(
      `INSERT INTO admin_users (email_bidx, email_enc, password_hash, role, is_active)
       VALUES ($1, $2, 'passkey-managed', $3, TRUE)
       ON CONFLICT (email_bidx) DO UPDATE SET updated_at = NOW()
       RETURNING id`,
      [emailBidx, emailEnc, safeRole],
    );
    return Number(inserted.rows[0].id);
  }

  async function createPasskey({
    email,
    role = 'admin',
    credentialId,
    publicKeyJwk,
    counter = 0,
    transports = [],
    label = '',
  }) {
    const adminUserId = await ensureAdminUserId(email, role);
    const credId = String(credentialId);
    const publicKeyEnc = encryptField(keyRing, JSON.stringify(publicKeyJwk), {
      aad: `admin_passkeys:public_key:${credId}`,
      cipherSuite: 'kuznyechik',
    });
    const cleanLabel = String(label || '').trim().slice(0, 80);
    const labelEnc = cleanLabel
      ? encryptField(keyRing, cleanLabel, {
          aad: `admin_passkeys:label:${credId}`,
          cipherSuite: 'kuznyechik',
        })
      : '';
    const res = await db.query(
      `INSERT INTO admin_passkeys (admin_user_id, credential_id, public_key, counter, transports, label)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, credential_id, counter, transports, created_at, last_used_at`,
      [adminUserId, credId, publicKeyEnc, Number(counter || 0), Array.isArray(transports) ? transports : [], labelEnc],
    );
    const row = res.rows[0];
    return {
      id: Number(row.id),
      credential_id: row.credential_id,
      counter: Number(row.counter || 0),
      transports: row.transports || [],
      label: cleanLabel,
      created_at: row.created_at,
      last_used_at: row.last_used_at,
    };
  }

  async function findPasskeyByCredentialId(credentialId) {
    const credId = String(credentialId || '');
    const res = await db.query(
      `SELECT p.id, p.credential_id, p.public_key, p.counter, p.transports, p.label, p.created_at, p.last_used_at,
              u.email_bidx, u.email_enc
       FROM admin_passkeys p
       JOIN admin_users u ON u.id = p.admin_user_id
       WHERE p.credential_id = $1 AND u.is_active = TRUE
       LIMIT 1`,
      [credId],
    );
    if (!res.rows.length) return null;
    const row = res.rows[0];
    const email = isEncryptedEnvelope(row.email_enc)
      ? decryptField(keyRing, row.email_enc, { aad: `admin_users:email:${row.email_bidx}` })
      : row.email_enc;
    const publicKeyJson = isEncryptedEnvelope(row.public_key)
      ? decryptField(keyRing, row.public_key, { aad: `admin_passkeys:public_key:${credId}` })
      : row.public_key;
    const label = row.label && isEncryptedEnvelope(row.label)
      ? decryptField(keyRing, row.label, { aad: `admin_passkeys:label:${credId}` })
      : String(row.label || '');
    return {
      id: Number(row.id),
      email: normalizeEmail(email),
      credentialId: row.credential_id,
      publicKeyJwk: JSON.parse(publicKeyJson),
      counter: Number(row.counter || 0),
      transports: row.transports || [],
      label,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
    };
  }

  async function updatePasskeyCounter(id, counter) {
    const res = await db.query(
      `UPDATE admin_passkeys SET counter = $2, last_used_at = NOW() WHERE id = $1`,
      [Number(id), Number(counter || 0)],
    );
    return res.rowCount > 0;
  }

  async function listPasskeys(email) {
    const candidates = computeBlindIndexCandidates(keyRing, normalizeEmail(email), { context: 'admin_users:email' });
    const res = await db.query(
      `SELECT p.id, p.credential_id, p.counter, p.transports, p.label, p.created_at, p.last_used_at
       FROM admin_passkeys p
       JOIN admin_users u ON u.id = p.admin_user_id
       WHERE u.email_bidx = ANY($1)
       ORDER BY p.created_at DESC`,
      [candidates],
    );
    return res.rows.map((row) => ({
      id: Number(row.id),
      credential_id: row.credential_id,
      counter: Number(row.counter || 0),
      transports: row.transports || [],
      label: row.label && isEncryptedEnvelope(row.label)
        ? decryptField(keyRing, row.label, { aad: `admin_passkeys:label:${row.credential_id}` })
        : String(row.label || ''),
      created_at: row.created_at,
      last_used_at: row.last_used_at,
    }));
  }

  async function deletePasskey(id, email) {
    const candidates = computeBlindIndexCandidates(keyRing, normalizeEmail(email), { context: 'admin_users:email' });
    const res = await db.query(
      `DELETE FROM admin_passkeys p
       USING admin_users u
       WHERE p.admin_user_id = u.id AND p.id = $1 AND u.email_bidx = ANY($2)`,
      [Number(id), candidates],
    );
    return res.rowCount > 0;
  }

  return Object.freeze({
    close: () => db.end(),
    getPool: () => db,
    createClient,
    upsertClientByYandexId,
    saveClientOnboarding,
    getClientById,
    findClientByPhone,
    searchClients,
    updateClient,
    createMaster,
    listMasters,
    deleteMaster,
    createService,
    updateService,
    listServices,
    deleteService,
    createAppointment,
    listAppointments,
    updateAppointment,
    listSubmissionsByClient,
    exportSubjectByPhone,
    revokeConsentByPhone,
    anonymizeSubjectByPhone,
    anonymizeClientById,
    writeAuditLog,
    listAuditLogs,
    getStats,
    createPasskey,
    findPasskeyByCredentialId,
    updatePasskeyCounter,
    listPasskeys,
    deletePasskey,
  });
}
