// Builds the submission zip (R-13): source, tests, docs, plan, README and the AI interaction log,
// without node_modules, build output, local databases or secrets.
import { ZipArchive } from 'archiver';
import { createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const LOG = '.chat-history/log.md';
if (!existsSync(resolve(root, LOG))) {
  console.error(`Packaging failed: ${LOG} (the AI interaction log) is missing.`);
  process.exit(1);
}

const outDir = resolve(root, 'dist-package');
mkdirSync(outDir, { recursive: true });
const outFile = resolve(outDir, 'quiz-api.zip');
const output = createWriteStream(outFile);
const zip = new ZipArchive({ zlib: { level: 9 } });

const INCLUDE = ['src/**', 'test/**', 'prisma/**', 'docs/**', 'planning/**', 'scripts/**', '.chat-history/**',
  'README.md', 'CLAUDE.md', 'package.json', 'package-lock.json', 'tsconfig.json', 'tsconfig.build.json',
  'nest-cli.json', '.env.example', '.gitignore'];
const IGNORE = ['**/node_modules/**', 'dist/**', 'coverage/**', 'dist-package/**', '**/*.db', '**/*.db-journal',
  '**/*.db-wal', '**/*.db-shm', 'test/tmp/**', '.env', '**/.git/**', 'planning/.coordinator.lock'];

const entries = [];
zip.on('entry', (e) => entries.push(e.name));
zip.on('warning', (e) => console.warn(e.message));
zip.on('error', (e) => { throw e; });
output.on('close', () => {
  const forbidden = entries.filter((n) => /(^|\/)(node_modules|dist|coverage|\.git)\/|\.db$|(^|\/)\.env$/.test(n));
  if (forbidden.length) {
    console.error(`Packaging failed: forbidden entries ${forbidden.join(', ')}`);
    process.exit(1);
  }
  console.log(`Created ${outFile} (${entries.length} files, ${(zip.pointer() / 1024).toFixed(1)} KiB), including ${LOG}.`);
});

zip.pipe(output);
for (const pattern of INCLUDE) zip.glob(pattern, { cwd: root, ignore: IGNORE, dot: true });
await zip.finalize();
