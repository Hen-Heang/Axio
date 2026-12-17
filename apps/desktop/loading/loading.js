// The bundled loading page: shows what the window is doing while it starts Axio's
// server, and why it stopped if it did. It may call three commands (capabilities/
// loading.json); Axio's own pages cannot.
const invoke = (command) => window.__TAURI_INTERNALS__.invoke(command);
const $ = (id) => document.getElementById(id);
let busy = false;

function render(status) {
  const failed = status.state === 'failed' || status.state === 'stopped';
  $('title').textContent = status.message || 'Starting Axio…';
  $('detail').textContent = failed ? '' : status.detail || '';
  $('progress').hidden = failed;
  $('error').hidden = !failed;
  $('error').textContent = failed ? status.detail || '' : '';
  $('actions').hidden = !failed;
  const warnings = status.warnings || [];
  const list = $('warnings');
  list.hidden = warnings.length === 0;
  list.replaceChildren(...warnings.map((text) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
  if (failed && !busy) $('retry').focus();
}

async function poll() {
  try {
    render(await invoke('backend_status'));
  } catch {
    // The window is switching to Axio; nothing to show.
  }
  setTimeout(poll, 400);
}

$('retry').addEventListener('click', async () => {
  busy = true;
  render({ state: 'starting', message: 'Starting Axio…', detail: '', warnings: [] });
  await invoke('restart_backend');
  busy = false;
});
$('quit').addEventListener('click', () => invoke('quit_app'));
poll();
