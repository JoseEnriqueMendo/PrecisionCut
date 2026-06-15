/**
 * UI smoke test — starts a static file server on 5173, launches Electron via Playwright, takes screenshots.
 * Run: node scripts/test-ui.mjs
 */
import { _electron as electron } from 'playwright-core';
import * as http from 'node:http';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const RENDERER_DIR = path.join(ROOT, 'out', 'renderer');
const SHOTS = path.join(ROOT, 'test-screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

// --- Static file server on port 5173 ---
const MIME = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  let filePath = path.join(RENDERER_DIR, req.url === '/' ? 'index.html' : req.url);
  // SPA fallback
  if (!fs.existsSync(filePath)) filePath = path.join(RENDERER_DIR, 'index.html');
  const ext = path.extname(filePath);
  const mime = MIME[ext] || 'application/octet-stream';
  try {
    const data = fs.readFileSync(filePath);
    res.writeHead(200, { 'Content-Type': mime });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
});

await new Promise(r => server.listen(5173, 'localhost', r));
console.log('Static server running on http://localhost:5173');

// --- Launch Electron ---
const electronBin = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

console.log('Launching PrecisionCut Studio...');
const app = await electron.launch({
  executablePath: electronBin,
  args: [ROOT],
  env,
  timeout: 60_000,
});

console.log('App launched — waiting for window...');
// Wait for the first BrowserWindow (not DevTools)
const page = await app.firstWindow({ timeout: 30_000 });
console.log('First window:', page.url());

await page.waitForLoadState('domcontentloaded', { timeout: 20_000 }).catch(() => console.log('load state timeout'));

// Wait for React to fully hydrate
await new Promise(r => setTimeout(r, 3000));

const windows = app.windows();
console.log(`Total windows: ${windows.length}`);
for (const w of windows) console.log(' -', w.url());

async function shot(name) {
  const file = path.join(SHOTS, name + '.png');
  await page.screenshot({ path: file });
  console.log('Screenshot:', file);
}

// 1. Landing screen
await shot('01-welcome');

// Page content
const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 800)).catch(() => '(error)');
console.log('\n--- Page text ---\n' + bodyText);

// Header stats
const header = await page.evaluate(() => document.querySelector('header')?.innerText ?? '(no header)').catch(() => '(error)');
console.log('\n--- Header ---\n' + header);

// Check for any error overlays
const errors = await page.evaluate(() => {
  return [...document.querySelectorAll('[class*="error"], [class*="Error"]')]
    .map(e => e.innerText.trim()).filter(Boolean).join('\n');
}).catch(() => '');
if (errors) console.log('\n--- Errors found ---\n' + errors);

// Check backend status
const backendEl = await page.evaluate(() => {
  const els = [...document.querySelectorAll('*')];
  const hit = els.find(e => !e.childElementCount && /backend|Backend|Connected|Disconnected/i.test(e.textContent));
  return hit?.textContent?.trim() ?? '(not found)';
}).catch(() => '(error)');
console.log('\n--- Backend status ---\n' + backendEl);

await app.close();
server.close();
console.log('\nDone. Screenshots in:', SHOTS);
