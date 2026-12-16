// Screenshot every page, assignment, discussion, quiz and module item in one
// or more Canvas courses. Course IDs come from courses.txt or the web GUI.
const fs = require('fs');
const path = require('path');
const { loadConfig } = require('./lib/config');
const { getCourse, getCourseItems } = require('./lib/canvas');
const cap = require('./lib/capture');

async function main() {
  const config = loadConfig();
  cap.setGuiMode(config.guiMode);

  if (!config.canvasUrl || !config.apiToken) throw new Error('Set CANVAS_URL and CANVAS_API_TOKEN in .env (or in the web GUI).');
  if (!config.courseIds.length) throw new Error('No course IDs. Add them to courses.txt, one per line.');

  console.log('Checking course access...');
  const courses = [];
  for (const id of config.courseIds) {
    try {
      const info = await getCourse(config, id);
      console.log(`  ok   ${id}  ${info.name}`);
      courses.push(info);
    } catch (err) {
      console.log(`  skip ${id}  ${err.message}`);
    }
  }
  if (!courses.length) throw new Error('None of the course IDs could be read with this token.');

  // Collect every item first so progress has a real total.
  const plan = [];
  for (const course of courses) {
    console.log(`\nListing content for ${course.name}`);
    const items = await getCourseItems(config, course.id);
    const folder = `${course.id}_${cap.sanitizeFilename(course.name)}`;
    plan.push({ course, folder, items });
  }
  const total = plan.reduce((n, p) => n + p.items.length, 0);
  console.log(`\nTotal items to screenshot: ${total}`);
  cap.emit('total', { total });

  const browser = await cap.launchBrowser(config);
  const page = await browser.newPage();
  const summary = [];
  let done = 0;
  let ok = 0;

  try {
    await page.goto(config.canvasUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await cap.waitForUser('login', 'Log in to Canvas in the browser window. Continue once you can see your dashboard.');

    for (const { course, folder, items } of plan) {
      const dir = cap.ensureDir(path.join(config.screenshotDir, folder));
      console.log(`\n=== ${course.name} (${items.length} items) ===`);
      const manifest = [];
      let courseOk = 0;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const filename = `${String(i + 1).padStart(3, '0')}_${item.type}_${cap.sanitizeFilename(item.title)}.png`;
        console.log(`\n[${done + 1}/${total}] ${item.title}`);
        cap.emit('item', { current: done + 1, total, title: item.title });
        let status = 'ok';
        try {
          await cap.preparePage(page, item.url, config);
          const method = await cap.capture(page, path.join(dir, filename), config);
          console.log(`  saved ${filename} (${method})`);
          ok++; courseOk++;
        } catch (err) {
          status = `failed: ${err.message}`;
          console.log(`  FAILED ${err.message}`);
        }
        done++;
        manifest.push({ index: i + 1, file: filename, title: item.title, type: item.type, url: item.url, status });
        cap.emit('progress', { current: done, total, success: ok });
      }

      fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
      summary.push({ courseId: course.id, name: course.name, folder, items: items.length, captured: courseOk });
    }
  } finally {
    await browser.close();
  }

  fs.writeFileSync(path.join(config.screenshotDir, 'summary.json'), JSON.stringify({
    processedAt: new Date().toISOString(), total, captured: ok, courses: summary
  }, null, 2));

  console.log(`\nDone: ${ok} of ${total} captured. Files are in ${config.screenshotDir}`);
  cap.emit('complete', { total, success: ok, folder: config.screenshotDir });
}

main().then(() => process.stdout.write('', () => process.exit(0))).catch(err => {
  console.error(`Error: ${err.message}`);
  cap.emit('error', { message: err.message });
  process.exit(1);
});
