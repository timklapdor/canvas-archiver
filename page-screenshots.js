// Screenshot a list of Canvas URLs (pages.txt or the web GUI).
// If a URL was already captured by course-screenshots.js, its existing file
// is overwritten in place, so you can re-shoot problem pages one by one.
// Run with --manual (or use page-manual-screenshots.js) to confirm each page
// yourself before it is captured.
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./lib/config');
const cap = require('./lib/capture');

function normalise(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch (_) {
    return url;
  }
}

// url -> { dir, file } from every course manifest in the screenshots folder
function indexExistingCaptures(root) {
  const map = new Map();
  if (!fs.existsSync(root)) return map;
  for (const folder of fs.readdirSync(root)) {
    const file = path.join(root, folder, 'manifest.json');
    if (!fs.existsSync(file)) continue;
    try {
      for (const row of JSON.parse(fs.readFileSync(file, 'utf8'))) {
        if (row.url && row.file) map.set(normalise(row.url), { dir: path.join(root, folder), file: row.file });
      }
    } catch (_) { /* ignore unreadable manifest */ }
  }
  return map;
}

function targetFor(url, config, existing) {
  const hit = existing.get(normalise(url));
  if (hit) return { ...hit, replacing: true };

  const parts = new URL(url).pathname.split('/').filter(Boolean);
  const ci = parts.indexOf('courses');
  const courseId = ci >= 0 ? parts[ci + 1] : null;
  const type = ci >= 0 && parts[ci + 2] ? parts[ci + 2].replace(/s$/, '') : 'page';
  const name = ci >= 0 && parts[ci + 3] ? parts[ci + 3] : (parts[parts.length - 1] || 'home');

  let folder = 'pages';
  if (courseId) {
    const match = fs.existsSync(config.screenshotDir)
      && fs.readdirSync(config.screenshotDir).find(d => d.startsWith(`${courseId}_`));
    folder = match || `${courseId}_pages`;
  }
  return {
    dir: path.join(config.screenshotDir, folder),
    file: `${type}_${cap.sanitizeFilename(name)}.png`,
    replacing: false
  };
}

async function main() {
  const config = loadConfig();
  cap.setGuiMode(config.guiMode);
  const manual = config.manual || process.argv.includes('--manual');

  if (!config.urls.length) throw new Error('No URLs. Add them to pages.txt, one per line.');
  const loginUrl = config.canvasUrl || config.urls[0];

  const existing = indexExistingCaptures(config.screenshotDir);
  const total = config.urls.length;
  console.log(`Total items to screenshot: ${total}${manual ? ' (manual mode)' : ''}`);
  cap.emit('total', { total });

  const browser = await cap.launchBrowser(config);
  const page = await browser.newPage();
  const results = [];
  let ok = 0;

  try {
    await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await cap.waitForUser('login', 'Log in to Canvas in the browser window. Continue once you can see your dashboard.');

    for (let i = 0; i < total; i++) {
      const url = config.urls[i];
      console.log(`\n[${i + 1}/${total}] ${url}`);
      cap.emit('item', { current: i + 1, total, title: url });
      try {
        const target = targetFor(url, config, existing);
        await cap.preparePage(page, url, config);
        if (manual) {
          await cap.waitForUser('capture', `Check page ${i + 1} of ${total} in the browser. Scroll or click play if needed, then continue to capture it.`);
        }
        const method = await cap.capture(page, path.join(target.dir, target.file), config);
        console.log(`  ${target.replacing ? 'replaced' : 'saved'} ${path.basename(target.dir)}/${target.file} (${method})`);
        results.push({ url, file: path.join(path.basename(target.dir), target.file), replaced: target.replacing, status: 'ok' });
        ok++;
      } catch (err) {
        console.log(`  FAILED ${err.message}`);
        results.push({ url, status: `failed: ${err.message}` });
      }
      cap.emit('progress', { current: i + 1, total, success: ok });
    }
  } finally {
    await browser.close();
  }

  cap.ensureDir(config.screenshotDir);
  fs.writeFileSync(path.join(config.screenshotDir, 'pages-results.json'), JSON.stringify(results, null, 2));
  console.log(`\nDone: ${ok} of ${total} captured.`);
  cap.emit('complete', { total, success: ok, folder: config.screenshotDir });
}

main().then(() => process.stdout.write('', () => process.exit(0))).catch(err => {
  console.error(`Error: ${err.message}`);
  cap.emit('error', { message: err.message });
  process.exit(1);
});
