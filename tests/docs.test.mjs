/*
  Документация не расходится с кодом.

  Сессии и агенты читают не весь репозиторий, а AGENTS.md и файл своей области
  в docs/. Этот сторож проверяет механически:
  - карта docs/MAP.md перечисляет каждый файл кода;
  - пути и markdown-ссылки в документации ведут в существующие файлы;
  - AGENTS.md ссылается на каждый документ в docs/, а CLAUDE.md ведёт на AGENTS.md;
  - журнал docs/TASKS.md имеет дату обновления и валидные статусы задач.
*/
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

function walk(dir, re) {
  const full = join(root, dir);
  if (!existsSync(full)) return [];
  const out = [];
  for (const name of readdirSync(full)) {
    const rel = `${dir}/${name}`;
    const st = statSync(join(root, rel));
    if (st.isDirectory()) {
      out.push(...walk(rel, re));
    } else if (re.test(name)) {
      out.push(rel);
    }
  }
  return out;
}

const docsFiles = walk('docs', /\.md$/);
const allDocs = ['AGENTS.md', 'CLAUDE.md', 'PRODUCT.md', ...docsFiles];
const map = read('docs/MAP.md');

const codeFiles = [
  'package.json',
  ...walk('src', /\.(js|mjs)$/),
  ...walk('backend', /\.(js|mjs|sql)$/),
  ...walk('scripts', /\.(js|mjs|sh|py)$/),
  ...walk('tests', /\.(js|mjs)$/),
];

test('в карте есть каждый файл кода', () => {
  const missing = codeFiles.filter((p) => !map.includes('`' + p + '`'));
  assert.deepEqual(missing, [], 'добавь в docs/MAP.md строку на каждый новый файл');
});

const PATH_RE = /`((?:src|backend|scripts|tests|docs)\/[\w./-]+\.[a-z]+)`/g;

test('пути к файлам в документации живые', () => {
  const dead = [];
  for (const doc of allDocs) {
    for (const [, p] of read(doc).matchAll(PATH_RE)) {
      if (p.endsWith('.local')) continue;
      if (!existsSync(join(root, p))) dead.push(`${doc}: ${p}`);
    }
  }
  assert.deepEqual(dead, [], 'путь в документации ведёт в несуществующий файл');
});

test('ссылки в документации ведут в существующее', () => {
  const dead = [];
  for (const doc of allDocs) {
    for (const [, href] of read(doc).matchAll(/\]\(([^)\s#]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(href)) continue;
      if (!existsSync(resolve(join(root, dirname(doc)), href))) dead.push(`${doc}: ${href}`);
    }
  }
  assert.deepEqual(dead, [], 'ссылка в документации никуда не ведёт');
});

test('AGENTS.md ведёт к каждому документу в docs/', () => {
  const router = read('AGENTS.md');
  const missing = docsFiles.filter((p) => !router.includes(`(${p})`));
  assert.deepEqual(missing, [], 'новый документ должен быть в таблице маршрутов AGENTS.md');
});

test('CLAUDE.md ведёт на AGENTS.md', () => {
  const claude = read('CLAUDE.md');
  assert.ok(claude.includes('(AGENTS.md)'), 'CLAUDE.md должен ссылаться на AGENTS.md');
});

test('журнал задач на месте и с датой', () => {
  assert.match(read('docs/TASKS.md'), /^Обновлено: \d{2}\.\d{2}\.\d{4}\.$/m);
});

const STATUSES = ['в работе', 'следующая', 'ждёт Макара', 'пауза', 'потом', 'готово'];

test('у каждой задачи статус из набора, у готовой — коммит', () => {
  const text = read('docs/TASKS.md');
  const start = text.indexOf('## Задачи');
  const end = text.indexOf('## Отложено');
  assert.ok(start !== -1 && end !== -1 && end > start, 'в docs/TASKS.md нужны разделы «## Задачи» и «## Отложено»');
  const tasks = text
    .slice(start, end)
    .split(/\n(?=- )/)
    .filter((l) => l.startsWith('- '))
    .map((l) => l.split(/\n(?!\s)/)[0]);
  assert.ok(tasks.length > 0, 'в журнале нет ни одной задачи');
  const bad = tasks.filter((l) => {
    const m = /^- \[([^\]]+)\] /.exec(l);
    if (!m || !STATUSES.includes(m[1])) return true;
    return m[1] === 'готово' && !/`[0-9a-f]{7,}`/.test(l);
  });
  assert.deepEqual(bad, [], `статус задачи — одно из: ${STATUSES.join(', ')}; у «готово» — коммит в обратных кавычках`);
});
