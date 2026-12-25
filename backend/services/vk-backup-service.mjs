/*
  Сервис зашифрованных VK-бэкапов Istina-Spa.
  - Собирает полный снимок рабочих данных студии, сжимает gzip и шифрует
    AES-256-GCM через keyRing (domain: 'backup', AAD: 'istina:backup:v1').
  - Даже при утечке файла из VK расшифровать его без ISTINA_MASTER_KEY невозможно.
  - Отправляет зашифрованный архив в VK (docs.getMessagesUploadServer -> upload ->
    docs.save -> messages.send) или отдаёт на локальное скачивание.
*/
import { createHash, randomInt } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { encryptField } from '../crypto/index.mjs';

const VK_API_VERSION = '5.199';

function buildBackupFilename(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}_${pad(date.getUTCHours())}-${pad(date.getUTCMinutes())}`;
  return `istina-backup-${stamp}.enc.json`;
}

export function createVkBackupService({
  keyRing,
  collectSnapshot,
  env = process.env,
  fetchFn = null,
  pool = null,
} = {}) {
  const vkToken = String(env.ISTINA_VK_BACKUP_TOKEN || '').trim();
  const vkPeerId = String(env.ISTINA_VK_BACKUP_PEER_ID || '').trim();
  const rawIntervalHours = env.ISTINA_VK_BACKUP_INTERVAL_HOURS;
  const intervalHours =
    rawIntervalHours === undefined || rawIntervalHours === ''
      ? 24
      : Math.max(0, Math.min(168, Number(rawIntervalHours) || 0));
  const history = [];
  let seqRun = 1;
  let schedulerTimer = null;
  let initialTimer = null;
  let schedulerBusy = false;

  function getLastSuccessfulVkRunMs() {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      const r = history[i];
      if (r.target === 'vk' && r.status === 'ok' && r.createdAt) {
        const ms = Date.parse(r.createdAt);
        if (Number.isFinite(ms)) return ms;
      }
    }
    return 0;
  }

  function persistRun(record) {
    if (!pool) return;
    pool
      .query(
        `INSERT INTO backup_runs (target, status, filename, bytes, sha256, vk_attachment, actor_email, error_text, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          record.target,
          record.status,
          record.filename,
          Number(record.bytes) || 0,
          record.sha256 || '',
          record.vkAttachment || '',
          record.actorEmail || '',
          record.error || '',
          record.createdAt || new Date().toISOString(),
        ],
      )
      .catch((err) => {
        console.error('[vk-backup-pg] persist error:', err?.message || err);
      });
  }

  async function hydrateFromPostgres() {
    if (!pool) return;
    try {
      const { rows } = await pool.query(
        `SELECT id, target, status, filename, bytes, sha256, vk_attachment, actor_email, error_text, created_at
         FROM backup_runs
         ORDER BY created_at ASC, id ASC
         LIMIT 200`,
      );
      history.length = 0;
      for (const r of rows) {
        const id = Number(r.id);
        if (Number.isFinite(id) && id >= seqRun) seqRun = id + 1;
        history.push({
          id,
          target: r.target,
          status: r.status,
          filename: r.filename,
          bytes: Number(r.bytes) || 0,
          sha256: r.sha256 || '',
          vkAttachment: r.vk_attachment || '',
          actorEmail: r.actor_email || '',
          createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
          error: r.error_text || '',
        });
      }
    } catch (err) {
      console.error('[vk-backup-pg] hydrate error:', err?.message || err);
    }
  }

  function getStatus() {
    const vkConfigured = Boolean(vkToken && vkPeerId);
    const autoEnabled = vkConfigured && intervalHours > 0;
    const lastOkMs = getLastSuccessfulVkRunMs();
    const nextRunAt = autoEnabled
      ? new Date(lastOkMs > 0 ? lastOkMs + intervalHours * 3600 * 1000 : Date.now() + 60 * 1000).toISOString()
      : null;
    return {
      vkConfigured,
      peerIdMasked: vkPeerId ? `***${vkPeerId.slice(-4)}` : '',
      lastRun: history.length ? history[history.length - 1] : null,
      runsCount: history.length,
      autoEnabled,
      intervalHours,
      nextRunAt,
    };
  }

  function listRuns() {
    return [...history].reverse();
  }

  async function buildEncryptedArchive() {
    const rawSnapshot = typeof collectSnapshot === 'function' ? await collectSnapshot() : {};
    const snapshotJson = JSON.stringify({
      schema: 'istina-spa-backup-v1',
      createdAt: new Date().toISOString(),
      data: rawSnapshot,
    });
    const compressed = gzipSync(Buffer.from(snapshotJson, 'utf8'));
    const compressedB64 = compressed.toString('base64');
    const encrypted = keyRing
      ? encryptField(keyRing, compressedB64, { aad: 'istina:backup:v1' })
      : compressedB64;

    const envelope = {
      version: 'v1',
      algorithm: keyRing ? 'aes-256-gcm+gzip' : 'gzip',
      createdAt: new Date().toISOString(),
      uncompressedBytes: Buffer.byteLength(snapshotJson, 'utf8'),
      compressedBytes: compressed.length,
      payload: encrypted,
    };
    const fileContent = JSON.stringify(envelope);
    const fileBuffer = Buffer.from(fileContent, 'utf8');
    const sha256 = createHash('sha256').update(fileBuffer).digest('hex');
    const filename = buildBackupFilename();

    return {
      filename,
      fileBuffer,
      bytes: fileBuffer.length,
      uncompressedBytes: envelope.uncompressedBytes,
      sha256,
      createdAt: envelope.createdAt,
    };
  }

  async function vkCall(method, params) {
    const httpFetch = fetchFn || globalThis.fetch;
    const body = new URLSearchParams({
      ...params,
      access_token: vkToken,
      v: VK_API_VERSION,
    });
    const res = await httpFetch(`https://api.vk.com/method/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(20_000),
      body,
    });
    if (!res.ok) {
      throw new Error(`VK API ${method} HTTP ${res.status}`);
    }
    const json = await res.json();
    if (json.error) {
      throw new Error(`VK API ${method}: ${json.error.error_msg || json.error.error_code}`);
    }
    return json.response;
  }

  async function runLocalDownload({ actorEmail = 'admin' } = {}) {
    const archive = await buildEncryptedArchive();
    const record = {
      id: seqRun++,
      target: 'download',
      status: 'ok',
      filename: archive.filename,
      bytes: archive.bytes,
      sha256: archive.sha256,
      actorEmail,
      createdAt: archive.createdAt,
      error: '',
    };
    history.push(record);
    persistRun(record);
    return { record, archive };
  }

  async function runVkUpload({ actorEmail = 'admin' } = {}) {
    if (!vkToken || !vkPeerId) {
      const err = new Error(
        'VK-бэкап не настроен: задайте ISTINA_VK_BACKUP_TOKEN и ISTINA_VK_BACKUP_PEER_ID в .env.',
      );
      err.statusCode = 400;
      throw err;
    }

    const archive = await buildEncryptedArchive();
    const httpFetch = fetchFn || globalThis.fetch;

    try {
      // 1. Получаем URL для загрузки документа в сообщения VK
      const uploadServer = await vkCall('docs.getMessagesUploadServer', {
        type: 'doc',
        peer_id: vkPeerId,
      });
      if (!uploadServer?.upload_url) {
        throw new Error('VK не вернул upload_url для загрузки документа.');
      }

      // 2. Загружаем зашифрованный архив multipart/form-data
      const form = new FormData();
      form.append(
        'file',
        new Blob([archive.fileBuffer], { type: 'application/json' }),
        archive.filename,
      );
      const uploadRes = await httpFetch(uploadServer.upload_url, {
        method: 'POST',
        signal: AbortSignal.timeout(30_000),
        body: form,
      });
      if (!uploadRes.ok) {
        throw new Error(`VK upload HTTP ${uploadRes.status}`);
      }
      const uploadJson = await uploadRes.json();
      if (!uploadJson?.file) {
        throw new Error('VK upload не вернул поле file.');
      }

      // 3. Сохраняем документ в VK
      const saved = await vkCall('docs.save', {
        file: uploadJson.file,
        title: archive.filename,
      });
      const doc = saved?.doc || saved;
      if (!doc?.owner_id || !doc?.id) {
        throw new Error('VK docs.save не вернул owner_id/id документа.');
      }
      const attachment = `doc${doc.owner_id}_${doc.id}`;

      // 4. Отправляем сообщение в диалог/беседу бэкапов
      const messageText = [
        `Истина: зашифрованный бэкап`,
        `файл: ${archive.filename}`,
        `размер: ${(archive.bytes / 1024).toFixed(1)} КБ`,
        `sha256: ${archive.sha256.slice(0, 16)}`,
      ].join('\n');

      await vkCall('messages.send', {
        peer_id: vkPeerId,
        random_id: String(randomInt(1, 2_000_000_000)),
        message: messageText,
        attachment,
      });

      const record = {
        id: seqRun++,
        target: 'vk',
        status: 'ok',
        filename: archive.filename,
        bytes: archive.bytes,
        sha256: archive.sha256,
        vkAttachment: attachment,
        actorEmail,
        createdAt: archive.createdAt,
        error: '',
      };
      history.push(record);
      persistRun(record);
      return { record };
    } catch (err) {
      const record = {
        id: seqRun++,
        target: 'vk',
        status: 'error',
        filename: archive.filename,
        bytes: archive.bytes,
        sha256: archive.sha256,
        actorEmail,
        createdAt: archive.createdAt,
        error: String(err?.message || 'VK backup failed'),
      };
      history.push(record);
      persistRun(record);
      const outErr = new Error(record.error);
      outErr.statusCode = 502;
      throw outErr;
    }
  }

  async function runScheduledCheckIfDue(nowMs = Date.now()) {
    if (!vkToken || !vkPeerId || intervalHours <= 0 || schedulerBusy) {
      return { triggered: false, reason: 'disabled_or_busy' };
    }
    const lastOkMs = getLastSuccessfulVkRunMs();
    const intervalMs = intervalHours * 3600 * 1000;
    if (lastOkMs > 0 && nowMs - lastOkMs < intervalMs) {
      return { triggered: false, reason: 'not_due' };
    }
    schedulerBusy = true;
    try {
      const result = await runVkUpload({ actorEmail: 'scheduler@auto' });
      console.log(`[vk-backup] автоматический бэкап отправлен в VK: ${result.record.filename}`);
      return { triggered: true, record: result.record };
    } catch (err) {
      console.error('[vk-backup] ошибка автоматического бэкапа:', err?.message || err);
      return { triggered: true, error: String(err?.message || err) };
    } finally {
      schedulerBusy = false;
    }
  }

  function stopScheduler() {
    if (initialTimer) {
      clearTimeout(initialTimer);
      initialTimer = null;
    }
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
  }

  function startScheduler({ checkIntervalMs = 15 * 60 * 1000, initialDelayMs = 60 * 1000 } = {}) {
    stopScheduler();
    if (!vkToken || !vkPeerId || intervalHours <= 0) return false;
    initialTimer = setTimeout(() => {
      initialTimer = null;
      runScheduledCheckIfDue().catch(() => {});
    }, initialDelayMs);
    initialTimer.unref?.();

    schedulerTimer = setInterval(() => {
      runScheduledCheckIfDue().catch(() => {});
    }, checkIntervalMs);
    schedulerTimer.unref?.();
    console.log(`[vk-backup] планировщик автобэкапов запущен (каждые ${intervalHours} ч)`);
    return true;
  }

  return Object.freeze({
    getStatus,
    listRuns,
    buildEncryptedArchive,
    runLocalDownload,
    runVkUpload,
    hydrateFromPostgres,
    runScheduledCheckIfDue,
    startScheduler,
    stopScheduler,
  });
}
