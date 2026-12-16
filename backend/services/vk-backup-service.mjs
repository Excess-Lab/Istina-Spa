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
} = {}) {
  const vkToken = String(env.ISTINA_VK_BACKUP_TOKEN || '').trim();
  const vkPeerId = String(env.ISTINA_VK_BACKUP_PEER_ID || '').trim();
  const history = [];
  let seqRun = 1;

  function getStatus() {
    return {
      vkConfigured: Boolean(vkToken && vkPeerId),
      peerIdMasked: vkPeerId ? `***${vkPeerId.slice(-4)}` : '',
      lastRun: history.length ? history[history.length - 1] : null,
      runsCount: history.length,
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
      const outErr = new Error(record.error);
      outErr.statusCode = 502;
      throw outErr;
    }
  }

  return Object.freeze({
    getStatus,
    listRuns,
    buildEncryptedArchive,
    runLocalDownload,
    runVkUpload,
  });
}
