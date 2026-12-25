/*
  Зашифрованное хранилище в памяти (контракт для PostgreSQL-адаптера и unit-тестов).

  Хранит все ПДн строго в зашифрованном виде (AES-256-GCM с AAD вида
  "table:column:<id>") и слепых индексах (HMAC-SHA256), повторяя структуру
  backend/db/schema.sql. Позволяет прогонять весь API и криптографию без
  поднятой внешней БД.
*/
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

export function createMemoryStore({ keyRing }) {
  if (!keyRing) throw new Error('KeyRing is required for createMemoryStore.');

  let nextId = 1;
  const genId = () => nextId++;

  const rawClients = new Map();
  const rawMasters = new Map();
  const rawServices = new Map();
  const rawAppointments = new Map();
  const rawSubmissions = new Map();
  const rawPasskeys = new Map();
  const rawAuditLogs = [];

  function decryptClientRow(row) {
    if (!row) return null;
    const phone = row.phone_enc ? decryptField(keyRing, row.phone_enc, { aad: `clients:phone:${row.id}` }) : null;
    const metadata = row.metadata_enc ? decryptJson(keyRing, row.metadata_enc, { aad: `clients:metadata:${row.id}` }) : null;
    return {
      id: row.id,
      phone,
      phoneFormatted: phone ? formatPhone(phone) : null,
      fullName: decryptField(keyRing, row.full_name_enc, { aad: `clients:full_name:${row.id}` }),
      email: row.email_enc ? decryptField(keyRing, row.email_enc, { aad: `clients:email:${row.id}` }) : null,
      birthDate: row.birth_date_enc ? decryptField(keyRing, row.birth_date_enc, { aad: `clients:birth_date:${row.id}` }) : null,
      visitsCount: row.visits_count,
      heightCm: metadata?.heightCm ?? null,
      weightKg: metadata?.weightKg ?? null,
      onboardingCompleted: Boolean(metadata?.onboardingCompletedAt),
      metadata,
      anonymizedAt: row.anonymized_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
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
    for (const row of rawClients.values()) {
      if (row.yandex_id_bidx && candidates.includes(row.yandex_id_bidx)) {
        if (hasYandexMeta) {
          const prevMeta = row.metadata_enc
            ? decryptJson(keyRing, row.metadata_enc, { aad: `clients:metadata:${row.id}` })
            : {};
          const nextMeta = {
            ...(prevMeta || {}),
            yandexProfile: { ...(prevMeta?.yandexProfile || {}), ...yandexProfile },
          };
          row.metadata_enc = encryptJson(keyRing, nextMeta, { aad: `clients:metadata:${row.id}` });
          row.updated_at = new Date().toISOString();
        }
        return { client: decryptClientRow(row), isNew: false };
      }
    }

    const id = genId();
    const now = new Date().toISOString();
    const normalizedEmail = normalizeEmail(email);
    const normalizedPhone = normalizePhone(phone);
    const initMeta = hasYandexMeta ? { yandexProfile } : null;
    const row = {
      id,
      yandex_id_bidx: computeBlindIndex(keyRing, cleanYandexId, { context: 'clients:yandex_id' }),
      yandex_id_enc: encryptField(keyRing, cleanYandexId, { aad: `clients:yandex_id:${id}` }),
      phone_bidx: normalizedPhone ? computeBlindIndex(keyRing, normalizedPhone, { context: 'clients:phone' }) : null,
      phone_enc: normalizedPhone ? encryptField(keyRing, normalizedPhone, { aad: `clients:phone:${id}` }) : null,
      full_name_enc: encryptField(keyRing, String(fullName || '').trim(), { aad: `clients:full_name:${id}` }),
      email_bidx: normalizedEmail ? computeBlindIndex(keyRing, normalizedEmail, { context: 'clients:email' }) : null,
      email_enc: normalizedEmail ? encryptField(keyRing, normalizedEmail, { aad: `clients:email:${id}` }) : null,
      birth_date_enc: null,
      visits_count: 0,
      metadata_enc: initMeta ? encryptJson(keyRing, initMeta, { aad: `clients:metadata:${id}` }) : null,
      anonymized_at: null,
      created_at: now,
      updated_at: now,
    };
    rawClients.set(id, row);
    return { client: decryptClientRow(row), isNew: true };
  }

  async function saveClientOnboarding(id, { name, birthDate = null, heightCm = null, weightKg = null }) {
    const row = rawClients.get(Number(id));
    if (!row) return null;
    const current = decryptClientRow(row);
    const nextMeta = {
      ...(current.metadata || {}),
      heightCm: heightCm !== null && heightCm !== undefined ? Number(heightCm) : current.metadata?.heightCm ?? null,
      weightKg: weightKg !== null && weightKg !== undefined ? Number(weightKg) : current.metadata?.weightKg ?? null,
      onboardingCompletedAt: new Date().toISOString(),
    };
    const nextName = String(name || '').trim() || current.fullName;
    row.full_name_enc = encryptField(keyRing, nextName, { aad: `clients:full_name:${row.id}` });
    if (birthDate) {
      row.birth_date_enc = encryptField(keyRing, String(birthDate).trim(), { aad: `clients:birth_date:${row.id}` });
    }
    row.metadata_enc = encryptJson(keyRing, nextMeta, { aad: `clients:metadata:${row.id}` });
    row.updated_at = new Date().toISOString();
    return decryptClientRow(row);
  }

  async function createClient({ phone, fullName, email = null, birthDate = null, metadata = null }) {
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) {
      throw Object.assign(new Error('Invalid Russian phone number.'), { statusCode: 400 });
    }
    const candidates = computeBlindIndexCandidates(keyRing, normalizedPhone, { context: 'clients:phone' });
    for (const existing of rawClients.values()) {
      if (candidates.includes(existing.phone_bidx)) {
        throw Object.assign(new Error('Client with this phone already exists.'), { statusCode: 409 });
      }
    }

    const id = genId();
    const now = new Date().toISOString();
    const normalizedEmail = normalizeEmail(email);

    const row = {
      id,
      phone_bidx: computeBlindIndex(keyRing, normalizedPhone, { context: 'clients:phone' }),
      phone_enc: encryptField(keyRing, normalizedPhone, { aad: `clients:phone:${id}` }),
      full_name_enc: encryptField(keyRing, String(fullName || '').trim(), { aad: `clients:full_name:${id}` }),
      email_bidx: normalizedEmail ? computeBlindIndex(keyRing, normalizedEmail, { context: 'clients:email' }) : null,
      email_enc: normalizedEmail ? encryptField(keyRing, normalizedEmail, { aad: `clients:email:${id}` }) : null,
      birth_date_enc: birthDate ? encryptField(keyRing, String(birthDate), { aad: `clients:birth_date:${id}` }) : null,
      visits_count: 0,
      metadata_enc: metadata ? encryptJson(keyRing, metadata, { aad: `clients:metadata:${id}` }) : null,
      anonymized_at: null,
      created_at: now,
      updated_at: now,
    };
    rawClients.set(id, row);
    return decryptClientRow(row);
  }

  async function getClientById(id) {
    return decryptClientRow(rawClients.get(Number(id)));
  }

  async function findClientByPhone(rawPhone) {
    const normalizedPhone = normalizePhone(rawPhone);
    if (!normalizedPhone) return null;
    const candidates = computeBlindIndexCandidates(keyRing, normalizedPhone, { context: 'clients:phone' });
    for (const row of rawClients.values()) {
      if (candidates.includes(row.phone_bidx)) {
        return decryptClientRow(row);
      }
    }
    return null;
  }

  async function searchClients({ query = '' } = {}) {
    const clean = String(query || '').trim();
    if (!clean) {
      return [...rawClients.values()].map(decryptClientRow);
    }
    const byPhone = await findClientByPhone(clean);
    if (byPhone) return [byPhone];

    const lower = clean.toLowerCase();
    return [...rawClients.values()]
      .map(decryptClientRow)
      .filter((c) => c.fullName.toLowerCase().includes(lower) || (c.email && c.email.toLowerCase().includes(lower)));
  }

  async function updateClient(id, patch = {}) {
    const row = rawClients.get(Number(id));
    if (!row) return null;
    const now = new Date().toISOString();

    if (patch.fullName !== undefined) {
      row.full_name_enc = encryptField(keyRing, String(patch.fullName).trim(), { aad: `clients:full_name:${row.id}` });
    }
    if (patch.email !== undefined) {
      const norm = normalizeEmail(patch.email);
      row.email_bidx = norm ? computeBlindIndex(keyRing, norm, { context: 'clients:email' }) : null;
      row.email_enc = norm ? encryptField(keyRing, norm, { aad: `clients:email:${row.id}` }) : null;
    }
    if (patch.birthDate !== undefined) {
      row.birth_date_enc = patch.birthDate ? encryptField(keyRing, String(patch.birthDate), { aad: `clients:birth_date:${row.id}` }) : null;
    }
    row.updated_at = now;
    return decryptClientRow(row);
  }

  async function createMaster({ name, specialization = '' }) {
    const id = genId();
    const row = { id, name: String(name || '').trim(), specialization: String(specialization || '').trim(), isActive: true, createdAt: new Date().toISOString() };
    rawMasters.set(id, row);
    return { ...row };
  }

  async function listMasters() {
    return [...rawMasters.values()].filter((m) => m.isActive);
  }

  async function deleteMaster(id) {
    const row = rawMasters.get(Number(id));
    if (!row) return false;
    row.isActive = false;
    return true;
  }

  async function createService({ name, durationMinutes, priceRub, description = '' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      throw Object.assign(new Error('Service name is required.'), { statusCode: 400 });
    }
    const id = genId();
    const row = {
      id,
      name: cleanName,
      description: String(description || '').trim(),
      durationMinutes: Math.max(1, Number(durationMinutes) || 60),
      priceRub: Math.max(0, Number(priceRub) || 0),
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    rawServices.set(id, row);
    return { ...row };
  }

  async function updateService(id, { name, durationMinutes, priceRub, description } = {}) {
    const row = rawServices.get(Number(id));
    if (!row || !row.isActive) return null;
    if (name !== undefined) {
      const cleanName = String(name || '').trim();
      if (!cleanName) {
        throw Object.assign(new Error('Service name is required.'), { statusCode: 400 });
      }
      row.name = cleanName;
    }
    if (description !== undefined) {
      row.description = String(description || '').trim();
    }
    if (durationMinutes !== undefined) {
      row.durationMinutes = Math.max(1, Number(durationMinutes) || row.durationMinutes);
    }
    if (priceRub !== undefined) {
      row.priceRub = Math.max(0, Number(priceRub) || 0);
    }
    return { ...row };
  }

  async function listServices() {
    return [...rawServices.values()].filter((s) => s.isActive);
  }

  async function deleteService(id) {
    const row = rawServices.get(Number(id));
    if (!row) return false;
    row.isActive = false;
    return true;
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
    if (!rawClients.has(Number(clientId))) {
      throw Object.assign(new Error('Client not found.'), { statusCode: 404 });
    }
    const id = genId();
    const now = new Date().toISOString();
    const row = {
      id,
      client_id: Number(clientId),
      master_id: masterId ? Number(masterId) : null,
      service_id: serviceId ? Number(serviceId) : null,
      start_at: String(startAt),
      end_at: String(endAt),
      status: 'scheduled',
      notes_enc: notes ? encryptField(keyRing, String(notes), { aad: `appointments:notes:${id}` }) : null,
      created_at: now,
      updated_at: now,
    };
    rawAppointments.set(id, row);
    return {
      id: row.id,
      clientId: row.client_id,
      masterId: row.master_id,
      serviceId: row.service_id,
      startAt: row.start_at,
      endAt: row.end_at,
      status: row.status,
      notes: notes ? String(notes) : null,
      createdAt: row.created_at,
    };
  }

  async function listAppointments() {
    return [...rawAppointments.values()].map((row) => ({
      id: row.id,
      clientId: row.client_id,
      masterId: row.master_id,
      serviceId: row.service_id,
      startAt: row.start_at,
      endAt: row.end_at,
      status: row.status,
      notes: row.notes_enc ? decryptField(keyRing, row.notes_enc, { aad: `appointments:notes:${row.id}` }) : null,
      createdAt: row.created_at,
    }));
  }

  async function updateAppointment(id, patch = {}) {
    const row = rawAppointments.get(Number(id));
    if (!row) return null;
    if (patch.startAt !== undefined || patch.endAt !== undefined) {
      const nextStartMs = Date.parse(String(patch.startAt ?? row.start_at));
      const nextEndMs = Date.parse(String(patch.endAt ?? row.end_at));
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
    if (patch.status) row.status = String(patch.status);
    if (patch.startAt) row.start_at = String(patch.startAt);
    if (patch.endAt) row.end_at = String(patch.endAt);
    if (patch.masterId !== undefined) row.master_id = patch.masterId ? Number(patch.masterId) : null;
    if (patch.notes !== undefined) {
      row.notes_enc = patch.notes ? encryptField(keyRing, String(patch.notes), { aad: `appointments:notes:${row.id}` }) : null;
    }
    row.updated_at = new Date().toISOString();
    return {
      id: row.id,
      clientId: row.client_id,
      masterId: row.master_id,
      serviceId: row.service_id,
      startAt: row.start_at,
      endAt: row.end_at,
      status: row.status,
      notes: row.notes_enc ? decryptField(keyRing, row.notes_enc, { aad: `appointments:notes:${row.id}` }) : null,
    };
  }

  async function createSubmission({ clientId, formVersion = 1, consentSource = 'app', answers = {} }) {
    const id = genId();
    const now = new Date().toISOString();
    const encryptedAnswers = {};
    for (const [key, val] of Object.entries(answers)) {
      encryptedAnswers[key] = encryptJson(keyRing, val, { aad: `submission_answers:${id}:${key}` });
    }
    const row = {
      id,
      client_id: Number(clientId),
      form_version: formVersion,
      consent_accepted_at: now,
      consent_source: consentSource,
      consent_revoked_at: null,
      answers_enc: encryptedAnswers,
      created_at: now,
    };
    rawSubmissions.set(id, row);
    return { id, clientId: row.client_id, consentAcceptedAt: now, consentRevokedAt: null, answers };
  }

  async function listSubmissionsByClient(clientId) {
    return [...rawSubmissions.values()]
      .filter((s) => s.client_id === Number(clientId))
      .map((s) => {
        const answers = {};
        for (const [k, enc] of Object.entries(s.answers_enc)) {
          answers[k] = decryptJson(keyRing, enc, { aad: `submission_answers:${s.id}:${k}` });
        }
        return {
          id: s.id,
          clientId: s.client_id,
          formVersion: s.form_version,
          consentAcceptedAt: s.consent_accepted_at,
          consentRevokedAt: s.consent_revoked_at,
          answers,
        };
      });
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
    const now = new Date().toISOString();
    let count = 0;
    for (const sub of rawSubmissions.values()) {
      if (sub.client_id === client.id && !sub.consent_revoked_at) {
        sub.consent_revoked_at = now;
        count += 1;
      }
    }
    return { found: true, clientId: client.id, revokedCount: count };
  }

  async function anonymizeClientById(id) {
    const row = rawClients.get(Number(id));
    if (!row) return { found: false };
    const now = new Date().toISOString();
    const anonTag = `deleted-${row.id}`;
    row.yandex_id_bidx = null;
    row.yandex_id_enc = null;
    row.phone_bidx = computeBlindIndex(keyRing, anonTag, { context: 'clients:phone' });
    row.phone_enc = encryptField(keyRing, anonTag, { aad: `clients:phone:${row.id}` });
    row.full_name_enc = encryptField(keyRing, 'Удалённый профиль', { aad: `clients:full_name:${row.id}` });
    row.email_bidx = null;
    row.email_enc = null;
    row.birth_date_enc = null;
    row.metadata_enc = null;
    row.anonymized_at = now;
    row.updated_at = now;
    for (const sub of rawSubmissions.values()) {
      if (sub.client_id === row.id && !sub.consent_revoked_at) {
        sub.consent_revoked_at = now;
      }
    }
    return { found: true, clientId: row.id, anonymizedAt: now };
  }

  async function anonymizeSubjectByPhone(rawPhone) {
    const client = await findClientByPhone(rawPhone);
    if (!client) return { found: false };
    return anonymizeClientById(client.id);
  }

  async function writeAuditLog({ actorEmail, sessionId, ip, userAgent, requestId, action, entityType, entityId = null, fieldNames = [], status = 'ok' }) {
    const entry = {
      id: genId(),
      actorEmailHash: hashAuditValue(keyRing, normalizeEmail(actorEmail) || 'anonymous', { context: 'audit:email' }),
      sessionIdHash: sessionId ? hashAuditValue(keyRing, sessionId, { context: 'audit:session' }) : null,
      ipHash: ip ? hashAuditValue(keyRing, ip, { context: 'audit:ip' }) : null,
      userAgentHash: userAgent ? hashAuditValue(keyRing, userAgent, { context: 'audit:ua' }) : null,
      requestId: String(requestId || ''),
      action: String(action),
      entityType: String(entityType),
      entityId: entityId !== null && entityId !== undefined ? String(entityId) : null,
      fieldNames: Array.isArray(fieldNames) ? fieldNames : [],
      status: String(status),
      createdAt: new Date().toISOString(),
    };
    rawAuditLogs.push(entry);
    return entry;
  }

  async function listAuditLogs({ limit = 100 } = {}) {
    return rawAuditLogs.slice(-Math.min(Math.max(1, Number(limit) || 100), 500)).reverse();
  }

  async function getStats() {
    return {
      clients: rawClients.size,
      appointments: rawAppointments.size,
      masters: [...rawMasters.values()].filter((m) => m.isActive).length,
      services: [...rawServices.values()].filter((s) => s.isActive).length,
      submissions: rawSubmissions.size,
      auditLogs: rawAuditLogs.length,
    };
  }

  async function createPasskey({
    email,
    credentialId,
    publicKeyJwk,
    counter = 0,
    transports = [],
    label = '',
  }) {
    const norm = normalizeEmail(email);
    const id = genId();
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
    const now = new Date().toISOString();
    const row = {
      id,
      email: norm,
      credential_id: credId,
      public_key: publicKeyEnc,
      counter: Number(counter || 0),
      transports: Array.isArray(transports) ? transports : [],
      label: labelEnc,
      created_at: now,
      last_used_at: null,
    };
    rawPasskeys.set(id, row);
    return {
      id,
      credential_id: credId,
      counter: row.counter,
      transports: row.transports,
      label: cleanLabel,
      created_at: now,
      last_used_at: null,
    };
  }

  async function findPasskeyByCredentialId(credentialId) {
    const credId = String(credentialId || '');
    for (const row of rawPasskeys.values()) {
      if (row.credential_id === credId) {
        const publicKeyJson = isEncryptedEnvelope(row.public_key)
          ? decryptField(keyRing, row.public_key, { aad: `admin_passkeys:public_key:${credId}` })
          : row.public_key;
        const label = row.label && isEncryptedEnvelope(row.label)
          ? decryptField(keyRing, row.label, { aad: `admin_passkeys:label:${credId}` })
          : String(row.label || '');
        return {
          id: row.id,
          email: row.email,
          credentialId: row.credential_id,
          publicKeyJwk: JSON.parse(publicKeyJson),
          counter: Number(row.counter || 0),
          transports: row.transports || [],
          label,
          createdAt: row.created_at,
          lastUsedAt: row.last_used_at,
        };
      }
    }
    return null;
  }

  async function updatePasskeyCounter(id, counter) {
    const row = rawPasskeys.get(Number(id));
    if (!row) return false;
    row.counter = Number(counter || 0);
    row.last_used_at = new Date().toISOString();
    return true;
  }

  async function listPasskeys(email) {
    const norm = normalizeEmail(email);
    return [...rawPasskeys.values()]
      .filter((p) => p.email === norm)
      .map((p) => ({
        id: p.id,
        credential_id: p.credential_id,
        counter: p.counter,
        transports: p.transports,
        label: p.label && isEncryptedEnvelope(p.label)
          ? decryptField(keyRing, p.label, { aad: `admin_passkeys:label:${p.credential_id}` })
          : String(p.label || ''),
        created_at: p.created_at,
        last_used_at: p.last_used_at || null,
      }));
  }

  async function deletePasskey(id, email) {
    const norm = normalizeEmail(email);
    const row = rawPasskeys.get(Number(id));
    if (!row || row.email !== norm) return false;
    rawPasskeys.delete(Number(id));
    return true;
  }

  return Object.freeze({
    _raw: { clients: rawClients, auditLogs: rawAuditLogs, submissions: rawSubmissions },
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
    createSubmission,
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
