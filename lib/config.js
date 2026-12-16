// Shared configuration loader.
// Order of precedence: GUI job file (CONFIG_PATH) > .env > defaults.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
require('dotenv').config({ path: path.join(ROOT, '.env') });

const env = process.env;

function int(value, fallback) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

function selector(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return value === 'null' ? null : value;
}

// Reads a list file (one item per line, # for comments).
function readList(fileName) {
  const file = path.isAbsolute(fileName) ? fileName : path.join(ROOT, fileName);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
}

function loadConfig() {
  const base = {
    canvasUrl: (env.CANVAS_URL || '').replace(/\/+$/, ''),
    apiToken: env.CANVAS_API_TOKEN || '',
    screenshotDir: path.resolve(ROOT, env.SCREENSHOT_DIR || './screenshots'),
    viewportWidth: int(env.VIEWPORT_WIDTH, 1920),
    viewportHeight: int(env.VIEWPORT_HEIGHT, 1080),
    waitTime: int(env.WAIT_TIME, 2000),
    additionalMediaWait: int(env.ADDITIONAL_MEDIA_WAIT, 3000),
    slowIframeExtraWait: int(env.SLOW_IFRAME_EXTRA_WAIT, 5000),
    elementSelector: selector(env.ELEMENT_SELECTOR, '#content-wrapper'),
    headless: env.HEADLESS === 'true',
    slowLoadingIframeIndicators: [
      '.h5p-iframe',
      '.lti-embed',
      'iframe[src*="h5p"]',
      'iframe[src*="kaltura"]',
      'iframe[src*="youtube"]',
      'iframe[src*="panopto"]',
      'iframe[src*="vimeo"]',
      'iframe[loading="lazy"]'
    ],
    // Course script
    courseIds: readList('courses.txt'),
    include: { pages: true, modules: true, assignments: true, discussions: true, quizzes: true },
    // Page scripts
    urls: readList('pages.txt'),
    manual: false,
    // Local script
    indexFilePath: env.LOCAL_INDEX_FILE || './example/index.html',
    navigationSelectors: ['nav a', '.menu a', '.navigation a', '#nav a', '.sidebar a', 'a[href]'],
    excludeExternalLinks: true,
    excludeAnchors: true,
    maxPages: int(env.LOCAL_MAX_PAGES, 50)
  };

  // GUI job file overrides everything it sets. A blank token keeps the .env one.
  if (env.CONFIG_PATH && fs.existsSync(env.CONFIG_PATH)) {
    const job = JSON.parse(fs.readFileSync(env.CONFIG_PATH, 'utf8'));
    for (const [key, value] of Object.entries(job)) {
      if (value === undefined || value === '') continue;
      base[key] = value;
    }
    if (job.canvasUrl) base.canvasUrl = job.canvasUrl.replace(/\/+$/, '');
    if ('elementSelector' in job) base.elementSelector = job.elementSelector || null;
  }

  base.guiMode = env.WEB_GUI_MODE === 'true';
  return base;
}

module.exports = { loadConfig, readList, ROOT };
