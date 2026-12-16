// Screenshot a local HTML site (for example an exported course): opens the
// index file, collects its navigation links and captures each page.
// Set LOCAL_INDEX_FILE in .env or use the web GUI. Add --manual to confirm
// each page before capture.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { loadConfig, ROOT } = require('./lib/config');
const cap = require('./lib/capture');

async function collectLinks(page, config, indexUrl) {
  return page.evaluate((selectors, excludeExternal, excludeAnchors, base) => {
    const baseUrl = new URL(base);
    for (const sel of selectors) {
      const found = [];
      const seen = new Set();
      document.querySelectorAll(sel).forEach(a => {
        const href = a.getAttribute('href');
        if (!href || href.startsWith('mailto:') || href.startsWith('javascript:')) return;
        if (excludeAnchors && href.startsWith('#')) return;
        let url;
        try { url = new URL(href, base); } catch (_) { return; }
        if (excludeExternal && url.protocol !== baseUrl.protocol) return;
        if (excludeExternal && url.protocol !== 'file:' && url.host !== baseUrl.host) return;
        url.hash = '';
        if (seen.has(url.href)) return;
        seen.add(url.href);
        found.push({ url: url.href, title: (a.textContent || '').trim() || a.title || href });
      });
      if (found.length) return found;
    }
    return [];
  }, config.navigationSelectors, config.excludeExternalLinks, config.excludeAnchors, indexUrl);
}

async function main() {
  const config = loadConfig();
  cap.setGuiMode(config.guiMode);
  const manual = config.manual || process.argv.includes('--manual');

  const indexPath = path.resolve(ROOT, config.indexFilePath);
  if (!fs.existsSync(indexPath)) throw new Error(`Index file not found: ${indexPath}`);
  const indexUrl = pathToFileURL(indexPath).href;
  const outDir = path.join(config.screenshotDir, `local_${cap.sanitizeFilename(path.basename(path.dirname(indexPath)))}`);

  const browser = await cap.launchBrowser(config, ['--allow-file-access-from-files']);
  const page = await browser.newPage();
  const manifest = [];
  let ok = 0;
  let total = 0;

  try {
    await page.goto(indexUrl, { waitUntil: 'domcontentloaded' });
    const links = await collectLinks(page, config, indexUrl);
    // Always start with the index page itself.
    const pages = [{ url: indexUrl, title: (await page.title()) || 'Index' }, ...links.filter(l => l.url !== indexUrl)]
      .slice(0, config.maxPages);
    total = pages.length;
    console.log(`Found ${links.length} links. Total items to screenshot: ${total}`);
    cap.emit('total', { total });

    for (let i = 0; i < total; i++) {
      const item = pages[i];
      const file = `${String(i + 1).padStart(3, '0')}_${cap.sanitizeFilename(item.title)}.png`;
      console.log(`\n[${i + 1}/${total}] ${item.title}`);
      cap.emit('item', { current: i + 1, total, title: item.title });
      let status = 'ok';
      try {
        await cap.preparePage(page, item.url, config);
        if (manual) await cap.waitForUser('capture', `Check "${item.title}" in the browser, then continue to capture it.`);
        const method = await cap.capture(page, path.join(outDir, file), config);
        console.log(`  saved ${file} (${method})`);
        ok++;
      } catch (err) {
        status = `failed: ${err.message}`;
        console.log(`  FAILED ${err.message}`);
      }
      manifest.push({ index: i + 1, file, title: item.title, url: item.url, status });
      cap.emit('progress', { current: i + 1, total, success: ok });
    }
  } finally {
    await browser.close();
  }

  cap.ensureDir(outDir);
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log(`\nDone: ${ok} of ${total} captured. Files are in ${outDir}`);
  cap.emit('complete', { total, success: ok, folder: outDir });
}

main().then(() => process.stdout.write('', () => process.exit(0))).catch(err => {
  console.error(`Error: ${err.message}`);
  cap.emit('error', { message: err.message });
  process.exit(1);
});
