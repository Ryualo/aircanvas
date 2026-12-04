// Copies the MediaPipe WASM runtime into /public so it is served from our own
// origin (works offline after first load and on Netlify with no CDN dependency).
import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const dest = resolve(root, 'public/mediapipe/wasm');
if (!existsSync(src)) {
  console.warn('[copy-mediapipe] tasks-vision not installed, skipping');
  process.exit(0);
}
mkdirSync(dest, { recursive: true });
cpSync(src, dest, { recursive: true });
console.log('[copy-mediapipe] wasm copied to public/mediapipe/wasm');
