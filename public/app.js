const $ = id => document.getElementById(id);
const lines = id => $(id).value.split('\n').map(s => s.trim()).filter(Boolean);
let lastFolder = null;

// ---------- Tabs ----------
document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${tab.dataset.tab}`));
}));

// ---------- Defaults from .env and list files ----------
fetch('/api/defaults').then(r => r.json()).then(d => {
  $('canvasUrl').value = d.canvasUrl || '';
  if (d.hasToken) {
    $('apiToken').placeholder = 'Using the token saved in .env';
    $('tokenHint').textContent = 'Leave blank to use the token in .env, or paste a different one.';
  }
  $('courseIds').value = (d.courseIds || []).join('\n');
  $('urls').value = (d.urls || []).join('\n');
  $('indexFilePath').value = d.indexFilePath || '';
  $('elementSelector').value = d.elementSelector;
  $('viewport').value = d.viewport;
  $('waitTime').value = d.waitTime;
  $('additionalMediaWait').value = d.additionalMediaWait;
  $('slowIframeExtraWait').value = d.slowIframeExtraWait;
});

function captureSettings() {
  const [w, h] = $('viewport').value.split('x').map(Number);
  return {
    viewportWidth: w,
    viewportHeight: h,
    elementSelector: $('elementSelector').value.trim() || null,
    waitTime: Number($('waitTime').value),
    additionalMediaWait: Number($('additionalMediaWait').value),
    slowIframeExtraWait: Number($('slowIframeExtraWait').value)
  };
}

function buildJob(type) {
  const settings = captureSettings();
  if (type === 'course') {
    const job = {
      type,
      canvasUrl: $('canvasUrl').value.trim(),
      apiToken: $('apiToken').value.trim(),
      courseIds: lines('courseIds'),
      include: {
        pages: $('incPages').checked, modules: $('incModules').checked,
        assignments: $('incAssignments').checked, discussions: $('incDiscussions').checked,
        quizzes: $('incQuizzes').checked
      },
      ...settings
    };
    if (!job.canvasUrl) return alert('Add your Canvas URL.');
    if (!job.courseIds.length) return alert('Add at least one course ID.');
    return job;
  }
  if (type === 'pages') {
    const job = { type, canvasUrl: $('canvasUrl').value.trim(), urls: lines('urls'), manual: $('manual').checked, ...settings };
    if (!job.urls.length) return alert('Add at least one page URL.');
    return job;
  }
  const job = {
    type,
    indexFilePath: $('indexFilePath').value.trim(),
    navigationSelectors: lines('navSelectors'),
    manual: $('localManual').checked,
    maxPages: Number($('maxPages').value) || 50,
    ...settings
  };
  if (!job.indexFilePath) return alert('Add the path to index.html.');
  return job;
}

document.querySelectorAll('[data-start]').forEach(btn => btn.addEventListener('click', async () => {
  const job = buildJob(btn.dataset.start);
  if (!job) return;
  const res = await fetch('/api/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(job) });
  if (!res.ok) alert((await res.json()).error || 'Could not start.');
}));

// ---------- Run view ----------
function resetRun(title) {
  $('setup').hidden = true;
  $('run').hidden = false;
  $('runTitle').textContent = title;
  $('log').innerHTML = '';
  $('doneBox').hidden = true;
  $('cancelBtn').hidden = false;
  $('waitBanner').hidden = true;
  setProgress(0, 0, 0);
  $('currentItem').textContent = 'Opening Chrome...';
}

function setProgress(current, total, success) {
  $('barFill').style.width = total ? `${Math.round((current / total) * 100)}%` : '0';
  $('countText').textContent = `${current} of ${total}`;
  $('okText').textContent = `${success} captured`;
}

function addLog(message, level = 'info') {
  const span = document.createElement('span');
  span.className = level;
  span.textContent = message + '\n';
  const log = $('log');
  const atBottom = log.scrollTop + log.clientHeight >= log.scrollHeight - 20;
  log.appendChild(span);
  if (atBottom) log.scrollTop = log.scrollHeight;
}

function showWait(kind, message) {
  $('waitMessage').textContent = kind === 'login'
    ? 'Log in to Canvas in the Chrome window that just opened. Click Continue once you can see your dashboard.'
    : message;
  $('continueBtn').textContent = kind === 'login' ? 'Continue' : 'Capture this page';
  $('continueBtn').disabled = false;
  $('waitBanner').hidden = false;
}

const titles = { course: 'Capturing courses', pages: 'Capturing pages', local: 'Capturing local site' };
let state = { total: 0, current: 0, success: 0 };

function handle(msg) {
  switch (msg.type) {
    case 'state':
      if (msg.running && msg.job) {
        resetRun(titles[msg.job.type]);
        state = { total: msg.job.total, current: msg.job.current, success: msg.job.success };
        setProgress(state.current, state.total, state.success);
        $('currentItem').textContent = msg.job.title || '';
        msg.job.log.forEach(l => addLog(l.message, l.level));
        if (msg.job.waiting) showWait(msg.job.waiting.kind, msg.job.waiting.message);
      }
      break;
    case 'started': resetRun(titles[msg.job]); state = { total: 0, current: 0, success: 0 }; break;
    case 'log': addLog(msg.message, msg.level); break;
    case 'total': state.total = msg.total; setProgress(0, msg.total, 0); break;
    case 'item': $('currentItem').textContent = `Loading ${msg.title}`; break;
    case 'progress': state = { ...state, current: msg.current, success: msg.success }; setProgress(msg.current, msg.total, msg.success); break;
    case 'wait': showWait(msg.kind, msg.message); break;
    case 'resume': $('waitBanner').hidden = true; break;
    case 'complete': lastFolder = msg.folder; break;
    case 'error': addLog(msg.message, 'error'); break;
    case 'exit': {
      $('waitBanner').hidden = true;
      $('cancelBtn').hidden = true;
      $('currentItem').textContent = '';
      $('doneBox').hidden = false;
      $('runTitle').textContent = msg.cancelled ? 'Cancelled' : msg.code === 0 ? 'Finished' : 'Stopped with an error';
      $('doneText').textContent = msg.code === 0
        ? `${msg.success} of ${msg.total} pages captured.${msg.success < msg.total ? ' Check the log for the ones that failed, then re-run them from the Page list tab.' : ''}`
        : msg.cancelled ? `${msg.success} pages were captured before you cancelled.` : 'Check the log for the reason.';
      break;
    }
  }
}

function connect() {
  const ws = new WebSocket(`ws://${location.host}`);
  ws.onmessage = e => handle(JSON.parse(e.data));
  ws.onclose = () => setTimeout(connect, 2000);
}
connect();

$('continueBtn').addEventListener('click', async () => {
  $('continueBtn').disabled = true;
  await fetch('/api/continue', { method: 'POST' });
});
$('cancelBtn').addEventListener('click', async () => {
  if (confirm('Stop the run? Screenshots taken so far are kept.')) await fetch('/api/cancel', { method: 'POST' });
});
$('openFolder').addEventListener('click', () => fetch('/api/open-folder', { method: 'POST' }));
$('newRun').addEventListener('click', () => { $('run').hidden = true; $('setup').hidden = false; });
