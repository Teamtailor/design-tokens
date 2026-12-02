// Local preview of tokens.json. Run with `npm run preview`.
// Reloads the page whenever tokens.json is saved and marks what changed
// since a git revision (HEAD by default: `npm run preview -- --base origin/main`).
// Writes nothing; src/output and dist/output are left alone.
import { createServer } from 'node:http';
import { readFileSync, watch } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadSet, tailwindClasses } from '../resolve-tokens.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const base = option('base', 'HEAD');
const port = Number(option('port', process.env.PORT || 4400));

const withClasses = (list) => list.map((t) => ({ ...t, classes: tailwindClasses(t) }));

const resolveAll = (json) => {
  const tokens = JSON.parse(json);
  return {
    spectrum: loadSet(tokens, 'Spectrum'),
    light: withClasses(loadSet(tokens, 'Light')),
    dark: withClasses(loadSet(tokens, 'Dark')),
  };
};

const readBase = () => {
  try {
    const json = execFileSync('git', ['show', `${base}:tokens.json`], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return { label: base, sets: resolveAll(json) };
  } catch {
    return { label: base, sets: null };
  }
};

// The last good tokens stay on screen while the file is broken.
let current = null;
let error = null;
let baseline = readBase();

const load = () => {
  try {
    current = resolveAll(readFileSync(`${root}tokens.json`, 'utf8'));
    error = null;
  } catch (e) {
    error = e.message;
  }
};
load();

const clients = new Set();
let timer;
watch(root, (_, file) => {
  if (file !== 'tokens.json') return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    load();
    baseline = readBase();
    for (const res of clients) res.write(`data: ${Date.now()}\n\n`);
    console.log(error ? `tokens.json: ${error}` : 'tokens.json reloaded');
  }, 60);
});

// Tailwind's default colours, as { red: { 50: 'oklch(…)', … }, … }.
const tailwind = { version: '', ramps: {} };
try {
  const css = readFileSync(`${root}preview/tailwind-colors.css`, 'utf8');
  tailwind.version = css.match(/Tailwind CSS ([\d.]+)/)?.[1] ?? '';
  for (const [, ramp, step, value] of css.matchAll(/--color-([a-z]+)-(\d+):\s*([^;]+);/g)) {
    (tailwind.ramps[ramp] ??= {})[step] = value.trim();
  }
} catch {}

const files = {
  '/': ['preview/index.html', 'text/html'],
  '/app.js': ['preview/app.js', 'text/javascript'],
  '/style.css': ['preview/style.css', 'text/css'],
  '/color.js': ['node_modules/colorjs.io/dist/color.js', 'text/javascript'],
};

createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname === '/data') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ current, error, base: baseline, tailwind }));
  }
  if (pathname === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
    res.write(': connected\n\n');
    clients.add(res);
    return req.on('close', () => clients.delete(res));
  }
  const file = files[pathname];
  if (!file) {
    res.writeHead(404);
    return res.end('Not found');
  }
  try {
    res.writeHead(200, { 'content-type': file[1], 'cache-control': 'no-store' });
    res.end(readFileSync(`${root}${file[0]}`));
  } catch {
    res.writeHead(500);
    res.end(`Missing ${file[0]}. Run npm install first.`);
  }
}).listen(port, () => {
  console.log(`Token preview on http://localhost:${port} (changes compared with ${base})`);
  if (error) console.log(`tokens.json: ${error}`);
});
