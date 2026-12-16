// Canvas API helpers. Read-only: course structure, titles and URLs only.
const fetch = require('node-fetch');

async function getAll(config, endpoint) {
  let url = `${config.canvasUrl}/api/v1${endpoint}`;
  url += (url.includes('?') ? '&' : '?') + 'per_page=100';
  let results = [];

  while (url) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${config.apiToken}` } });
    if (!res.ok) throw new Error(`Canvas API ${res.status} ${res.statusText} for ${endpoint}`);
    const data = await res.json();
    results = results.concat(data);
    const link = res.headers.get('link');
    const next = link && link.match(/<([^>]+)>;\s*rel="next"/);
    url = next ? next[1] : null;
  }
  return results;
}

async function getCourse(config, courseId) {
  const res = await fetch(`${config.canvasUrl}/api/v1/courses/${courseId}`, {
    headers: { Authorization: `Bearer ${config.apiToken}` }
  });
  if (!res.ok) throw new Error(`Canvas API ${res.status} ${res.statusText}`);
  const c = await res.json();
  return { id: c.id, name: c.name, code: c.course_code };
}

// Everything worth capturing in a course, in a stable order.
async function getCourseItems(config, courseId, log = console.log) {
  const base = `${config.canvasUrl}/courses/${courseId}`;
  const items = [
    { title: 'Course Home', url: base, type: 'home' },
    { title: 'Syllabus', url: `${base}/assignments/syllabus`, type: 'syllabus' },
    { title: 'Modules Overview', url: `${base}/modules`, type: 'modules' },
    { title: 'Assignments Overview', url: `${base}/assignments`, type: 'assignments' }
  ];
  const inc = config.include || {};

  const sections = [
    ['pages', `/courses/${courseId}/pages`, p => ({ title: p.title, url: p.html_url, type: 'page' })],
    ['assignments', `/courses/${courseId}/assignments`, a => ({ title: `Assignment ${a.name}`, url: a.html_url, type: 'assignment' })],
    ['discussions', `/courses/${courseId}/discussion_topics`, d => ({ title: `Discussion ${d.title}`, url: d.html_url, type: 'discussion' })],
    ['quizzes', `/courses/${courseId}/quizzes`, q => ({ title: `Quiz ${q.title}`, url: q.html_url, type: 'quiz' })]
  ];

  for (const [key, endpoint, map] of sections) {
    if (inc[key] === false) continue;
    try {
      const rows = await getAll(config, endpoint);
      log(`  ${rows.length} ${key}`);
      items.push(...rows.filter(r => r.html_url).map(map));
    } catch (err) {
      log(`  ${key} skipped: ${err.message}`);
    }
  }

  if (inc.modules !== false) {
    try {
      const modules = await getAll(config, `/courses/${courseId}/modules?include[]=items`);
      log(`  ${modules.length} modules`);
      for (const m of modules) {
        for (const it of m.items || []) {
          // Pages, assignments etc. are already listed; keep external tools and files.
          if (!it.html_url || ['Page', 'Assignment', 'Discussion', 'Quiz', 'SubHeader'].includes(it.type)) continue;
          items.push({ title: `${m.name} ${it.title}`, url: it.html_url, type: `module_${it.type.toLowerCase()}` });
        }
      }
    } catch (err) {
      log(`  modules skipped: ${err.message}`);
    }
  }

  // Drop duplicate URLs.
  const seen = new Set();
  return items.filter(i => !seen.has(i.url) && seen.add(i.url));
}

module.exports = { getCourse, getCourseItems };
