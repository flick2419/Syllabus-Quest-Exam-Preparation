// Build only explicitly permitted browser files. Server code remains in Vercel functions.
import { copyFileSync, lstatSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = join(root, 'dist');
const files = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/styles.css',
  'assets/data.js',
  'assets/question-selection.js',
  'assets/learning.js',
  'assets/study-lab.js',
  'assets/app.js'
];
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'assets'), { recursive: true });
for (const file of files) {
  const source = join(root, file);
  if (!lstatSync(source).isFile() || lstatSync(source).isSymbolicLink()) throw new Error('Invalid public asset: '+file);
  copyFileSync(source, join(out, file));
}
console.log('Built curated public website.');
