// Shared browser, loading and capture logic used by every script.
const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');

// Chrome cannot paint a single surface much taller than ~16k px.
const MAX_CAPTURE_HEIGHT = 16000;

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

function sanitizeFilename(name) {
  return String(name)
    .replace(/[^a-z0-9]/gi, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .toLowerCase()
    .substring(0, 100) || 'untitled';
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// ---------------------------------------------------------------------------
// Talking to the terminal or the web GUI
// ---------------------------------------------------------------------------
let guiMode = false;
function setGuiMode(on) { guiMode = on; }

// Structured events the web GUI listens for. Ignored in the terminal.
function emit(type, data = {}) {
  if (guiMode) process.stdout.write(`@@EVENT ${JSON.stringify({ type, ...data })}\n`);
}

// Pause until the person confirms: ENTER in the terminal, or the
// Continue button in the GUI (the server writes a newline to stdin).
function waitForUser(kind, message) {
  if (guiMode) {
    emit('wait', { kind, message });
  } else {
    console.log(`\n${'='.repeat(60)}\n${message}\nPress ENTER to continue...\n${'='.repeat(60)}`);
  }
  return new Promise(resolve => {
    process.stdin.resume();
    process.stdin.once('data', () => {
      process.stdin.pause(); // let the process exit cleanly afterwards
      emit('resume', { kind });
      resolve();
    });
  });
}

// ---------------------------------------------------------------------------
// Browser
// ---------------------------------------------------------------------------
async function launchBrowser(config, extraArgs = []) {
  return puppeteer.launch({
    headless: config.headless ? 'new' : false,
    defaultViewport: { width: config.viewportWidth, height: config.viewportHeight },
    args: [
      '--disable-features=IsolateOrigins,site-per-process',
      '--autoplay-policy=user-gesture-required',
      ...extraArgs
    ]
  });
}

// ---------------------------------------------------------------------------
// Getting a page fully loaded
// ---------------------------------------------------------------------------
async function gotoAndSettle(page, url) {
  // Video embeds keep the network busy forever, so do not wait for idle in goto.
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  try { await page.waitForNetworkIdle({ idleTime: 750, timeout: 15000 }); } catch (_) { /* busy page */ }
}

async function scrollThrough(page) {
  await page.evaluate(async () => {
    const pause = ms => new Promise(r => setTimeout(r, ms));
    let last = -1;
    for (let guard = 0; guard < 5 && document.documentElement.scrollHeight !== last; guard++) {
      last = document.documentElement.scrollHeight;
      for (let y = 0; y < last; y += 400) {
        window.scrollTo(0, y);
        await pause(120);
      }
      window.scrollTo(0, last);
      await pause(600);
    }
    window.scrollTo(0, 0);
  });
}

async function pageHeight(page) {
  return page.evaluate(() => Math.max(
    document.documentElement.scrollHeight,
    document.body ? document.body.scrollHeight : 0
  ));
}

// Make the viewport as tall as the page. Every iframe is then "on screen",
// so lazy embeds load and Chrome paints all of them in the capture.
async function expandViewport(page, config) {
  const height = Math.min(await pageHeight(page), MAX_CAPTURE_HEIGHT);
  const current = page.viewport();
  if (!current || current.height !== height) {
    await page.setViewport({ width: config.viewportWidth, height: Math.max(height, config.viewportHeight) });
    await delay(500);
  }
  return height;
}

async function waitForFrames(page, timeout = 20000) {
  const deadline = Date.now() + timeout;
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    try {
      await frame.waitForFunction(() => document.readyState === 'complete', { timeout: remaining });
    } catch (_) { /* cross-origin hiccup or slow frame: carry on */ }
  }
}

async function waitForImages(page) {
  await page.evaluate(() => Promise.all(
    Array.from(document.images)
      .filter(img => !img.complete)
      .map(img => new Promise(resolve => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
        setTimeout(resolve, 8000);
      }))
  ));
}

async function countSlowEmbeds(page, config) {
  return page.evaluate(selectors => {
    const found = new Set();
    for (const sel of selectors) document.querySelectorAll(sel).forEach(el => found.add(el));
    return found.size;
  }, config.slowLoadingIframeIndicators);
}

// Full load sequence. Leaves the page scrolled to the top with a tall viewport.
async function preparePage(page, url, config, log = console.log) {
  await page.setViewport({ width: config.viewportWidth, height: config.viewportHeight });
  await gotoAndSettle(page, url);
  await delay(config.waitTime);

  log('  scrolling to trigger lazy content');
  await scrollThrough(page);

  log('  expanding viewport to full page height');
  await expandViewport(page, config);

  const slow = await countSlowEmbeds(page, config);
  if (slow > 0) {
    log(`  ${slow} embed(s) found, waiting ${config.slowIframeExtraWait}ms`);
    await delay(config.slowIframeExtraWait);
  }

  await waitForFrames(page);
  await waitForImages(page);
  await delay(config.additionalMediaWait);

  // Embeds can change the page height once loaded, so measure again.
  await page.evaluate(() => window.scrollTo(0, 0));
  await expandViewport(page, config);
  await delay(500);
}

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------
async function capture(page, outPath, config) {
  ensureDir(path.dirname(outPath));
  await page.evaluate(() => window.scrollTo(0, 0));

  let method = 'full page';
  let clip = null;

  if (config.elementSelector) {
    const box = await page.evaluate(sel => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      // Page coordinates, so the clip is right whatever the scroll position.
      return { x: r.left + window.scrollX, y: r.top + window.scrollY, width: r.width, height: r.height };
    }, config.elementSelector);

    if (box && box.width > 0 && box.height > 0) {
      clip = {
        x: Math.max(0, Math.floor(box.x)),
        y: Math.max(0, Math.floor(box.y)),
        width: Math.ceil(box.width),
        height: Math.ceil(box.height)
      };
      method = `element ${config.elementSelector}`;
    } else {
      method = `full page (${config.elementSelector} not found)`;
    }
  }

  const tall = (await pageHeight(page)) > MAX_CAPTURE_HEIGHT;
  await page.screenshot({
    path: outPath,
    ...(clip ? { clip } : { fullPage: true }),
    captureBeyondViewport: tall
  });

  // Put the viewport back for the next page.
  await page.setViewport({ width: config.viewportWidth, height: config.viewportHeight });
  return method;
}

module.exports = {
  delay,
  sanitizeFilename,
  ensureDir,
  setGuiMode,
  emit,
  waitForUser,
  launchBrowser,
  preparePage,
  capture
};
