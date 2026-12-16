// Local web GUI. Runs the screenshot scripts as child processes and relays
// their progress to the browser. Listens on localhost only.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn, exec } = require('child_process');
const express = require('express');
const WebSocket = require('ws');
const { loadConfig, ROOT } = require('./lib/config');

const PORT = parseInt(process.env.PORT, 10) || 3000;
const SCRIPTS = {
  course: 'course-screenshots.js',
  pages: 'page-screenshots.js',
  local: 'local-screenshots.js'
};

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(ROOT, 'public')));

const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Current job state, replayed to any browser tab that connects mid-run.
let job = null; // { child, type, configPath, waiting, total, current, success, folder, log: [] }

function broadcast(msg) {
  const data = JSON.stringify(msg);
  wss.clients.forEach(c => c.readyState === WebSocket.OPEN && c.send(data));
}

function log(message, level = 'info') {
  if (job) {
    job.log.push({ message, level });
    if (job.log.length > 2000) job.log.shift();
  }
  broadcast({ type: 'log', message, level });
}

wss.on('connection', ws => {
  ws.send(JSON.stringify({
    type: 'state',
    running: !!job,
    job: job && {
      type: job.type, waiting: job.waiting, total: job.total,
      current: job.current, success: job.success, title: job.title, log: job.log
    }
  }));
});

function handleLine(line) {
  if (!line.trim()) return;
  if (!line.startsWith('@@EVENT ')) {
    const level = /FAILED|Error/.test(line) ? 'error' : /^\s*(saved|replaced)/.test(line) ? 'success' : 'info';
    return log(line, level);
  }
  let evt;
  try { evt = JSON.parse(line.slice(8)); } catch (_) { return; }
  switch (evt.type) {
    case 'total': job.total = evt.total; break;
    case 'item': job.current = evt.current; job.title = evt.title; break;
    case 'progress': job.current = evt.current; job.success = evt.success; break;
    case 'wait': job.waiting = { kind: evt.kind, message: evt.message }; break;
    case 'resume': job.waiting = null; break;
    case 'complete': job.folder = evt.folder; break;
  }
  broadcast(evt);
}

// Defaults for the form, read from .env and the list files. Never sends the token.
app.get('/api/defaults', (req, res) => {
  const c = loadConfig();
  res.json({
    canvasUrl: c.canvasUrl,
    hasToken: !!c.apiToken,
    courseIds: c.courseIds,
    urls: c.urls,
    indexFilePath: c.indexFilePath,
    elementSelector: c.elementSelector || '',
    viewport: `${c.viewportWidth}x${c.viewportHeight}`,
    waitTime: c.waitTime,
    additionalMediaWait: c.additionalMediaWait,
    slowIframeExtraWait: c.slowIframeExtraWait,
    screenshotDir: c.screenshotDir
  });
});

app.post('/api/start', (req, res) => {
  if (job) return res.status(409).json({ error: 'A job is already running.' });
  const { type, ...settings } = req.body || {};
  if (!SCRIPTS[type]) return res.status(400).json({ error: 'Unknown job type.' });

  // The job file can hold the API token, so keep it private and delete it after.
  const configPath = path.join(os.tmpdir(), `canvas-shots-${Date.now()}.json`);
  fs.writeFileSync(configPath, JSON.stringify(settings), { mode: 0o600 });

  const child = spawn(process.execPath, [path.join(ROOT, SCRIPTS[type])], {
    cwd: ROOT,
    env: { ...process.env, WEB_GUI_MODE: 'true', CONFIG_PATH: configPath },
    stdio: ['pipe', 'pipe', 'pipe']
  });
  job = { child, type, configPath, waiting: null, total: 0, current: 0, success: 0, title: '', folder: null, log: [] };
  broadcast({ type: 'started', job: type });

  let buffer = '';
  const onData = chunk => {
    buffer += chunk.toString();
    const lines = buffer.split('\n');
    buffer = lines.pop();
    lines.forEach(handleLine);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', chunk => chunk.toString().split('\n').forEach(l => l.trim() && log(l, 'error')));

  child.on('close', code => {
    if (buffer) handleLine(buffer);
    try { fs.unlinkSync(configPath); } catch (_) {}
    const finished = job;
    job = null;
    lastFolder = (finished && finished.folder) || lastFolder;
    broadcast({ type: 'exit', code, cancelled: finished && finished.cancelled, total: finished.total, success: finished.success });
  });

  res.json({ ok: true });
});

// Continue button: login done, or page checked in manual mode.
app.post('/api/continue', (req, res) => {
  if (!job || !job.waiting) return res.status(409).json({ error: 'Nothing is waiting.' });
  job.child.stdin.write('\n');
  res.json({ ok: true });
});

app.post('/api/cancel', (req, res) => {
  if (job) {
    job.cancelled = true;
    job.child.kill('SIGTERM');
    log('Cancelled. The browser window will close.', 'warning');
  }
  res.json({ ok: true });
});

let lastFolder = null;
app.post('/api/open-folder', (req, res) => {
  const folder = lastFolder || loadConfig().screenshotDir;
  fs.mkdirSync(folder, { recursive: true });
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  exec(`${cmd} "${folder}"`);
  res.json({ ok: true, folder });
});

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`;
  console.log(`\nCanvas Screenshot Tools running at ${url}\nPress Ctrl+C to stop.\n`);
  if (process.env.NO_OPEN !== 'true') {
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start ""' : 'xdg-open';
    exec(`${cmd} ${url}`);
  }
});

function shutdown() {
  if (job) job.child.kill('SIGTERM');
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
