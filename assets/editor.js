import { escapeHTML, validateContent, loadContent, githubURL, saveJSON } from './shared.js';

const STORAGE_KEY = `claudrinth.editorDraft.v1:${new URL('../', import.meta.url).pathname}`;
const $ = (selector) => document.querySelector(selector);
const clone = (value) => JSON.parse(JSON.stringify(value));
const state = { data: null, published: null, project: 0, version: 0, draft: null, dirty: false, fieldErrors: new Map() };
let toastTimer;

const siteFields = [
  ['name', 'Site name', 'text', 'Claudrinth'],
  ['tagline', 'Tagline', 'text', 'A new home for your Minecraft mods.'],
  ['description', 'Search engine description', 'textarea', '', 'A short description of your whole site.', true],
  ['repository', 'GitHub repository', 'text', 'your-username/claudrinth', 'Enter owner/repository to enable the GitHub buttons.'],
  ['branch', 'Publishing branch', 'text', 'main', 'Usually main. Match your GitHub Pages source branch.'],
  ['defaultProject', 'Default mod ID', 'text', 'starter-mod', 'The ID of the mod shown when someone first visits.'],
  ['announcement', 'Announcement', 'textarea', '', 'Optional message displayed on the site.', true],
];
const downloadFields = [
  ['title', 'Download window title', 'text', 'Your download is ready'],
  ['buttonLabel', 'Download button text', 'text', 'Download file'],
  ['message', 'Message before downloading', 'textarea', '', 'Use plain text. Visitors see this before downloading.', true],
];
const projectFields = [
  ['name', 'Mod name', 'text', 'My Mod'],
  ['id', 'Mod ID', 'text', 'my-mod', 'Use lowercase letters, numbers and hyphens. Keep IDs unique.'],
  ['summary', 'Short description', 'textarea', '', '', true],
  ['author', 'Creator name', 'text', 'Your name'],
  ['icon', 'Icon image path', 'text', 'assets/mod-icon.svg', 'Upload your image to assets/ and enter its path.'],
  ['tags', 'Tags', 'list', 'Utility, Adventure', 'Separate each tag with a comma.'],
  ['gameVersions', 'Minecraft versions', 'list', '1.21.1', 'List only Minecraft versions your actual mod supports.'],
  ['loaders', 'Mod loaders', 'list', 'Fabric, Forge, NeoForge', 'Separate each loader with a comma.'],
  ['environment', 'Supported environment', 'text', 'Client and server'],
  ['license', 'Mod licence', 'text', 'MIT', 'The licence for your mod, which can differ from this website template.'],
  ['updated', 'Last updated', 'date', ''],
  ['featured', 'Feature this mod', 'checkbox', '', 'Marks this mod as featured in the collection.'],
];
const descriptionFields = [
  ['headline', 'Description headline', 'text', 'Your world. Your rules.', '', true],
  ['intro', 'Introduction', 'textarea', '', 'Plain text; blank lines become paragraph breaks.', true],
];
const advancedFields = [
  ['sections', 'Description sections', 'json', '', 'Example: [{"title":"Features","body":"What your mod does.","bullets":["One feature","Another feature"]}]', true, 'description'],
  ['gallery', 'Gallery images', 'json', '', 'Example: [{"src":"assets/screenshot.png","alt":"A world with the mod enabled","caption":"In game"}]', true, 'project'],
  ['links', 'Project links', 'json', '', 'Example: [{"label":"Source code","url":"https://github.com/your-name/your-mod"}]', true, 'project'],
  ['install', 'Installation instructions', 'lines', '', 'One step per line. Describe the requirements of your actual mod.', true, 'project'],
];
const versionFields = [
  ['name', 'Release name', 'text', 'My Mod 1.0.0'],
  ['id', 'Unique release ID', 'text', 'my-mod-1-0-0', 'Use lowercase letters, numbers and hyphens.'],
  ['version', 'Version number', 'text', '1.0.0'],
  ['channel', 'Release channel', 'channel', 'release'],
  ['date', 'Release date', 'date', ''],
  ['fileSize', 'Display file size', 'text', '1.2 MB', 'Set automatically when you choose a local file.'],
  ['gameVersions', 'Minecraft versions for this release', 'list', '1.21.1'],
  ['loaders', 'Mod loaders for this release', 'list', 'Fabric'],
  ['file', 'Download file path or public HTTPS URL', 'text', 'downloads/my-mod-1.0.0.jar', 'Use a repository path such as downloads/my-mod.jar, or the direct asset URL from a public GitHub Release.', true],
  ['fileName', 'Download filename', 'text', 'my-mod-1.0.0.jar', 'Keep this identical to your uploaded filename.', true],
  ['downloadTitle', 'Custom download title', 'text', '', 'Optional. Leave blank to use the site default.'],
  ['downloadButtonLabel', 'Custom download button text', 'text', '', 'Optional. Leave blank to use the site default.'],
  ['downloadMessage', 'Message for this download', 'textarea', '', 'Optional. This replaces the site’s default download message for this version.', true],
  ['changelog', 'Release notes', 'lines', '', 'One change per line.', true],
  ['demo', 'This is a template demonstration download', 'checkbox', '', 'Keep enabled for the included demo ZIP. Turn it off after connecting your real mod file.'],
];

function toast(message) {
  const element = $('#toast');
  element.textContent = message;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 5000);
}

function target(scope) {
  const project = state.data?.projects[state.project];
  if (scope === 'site') return state.data.site;
  if (scope === 'download') return state.data.site.download ||= {};
  if (scope === 'description') return project.description ||= { headline: '', intro: '', sections: [] };
  if (scope === 'version') return project.versions[state.version];
  return project;
}

function fieldMarkup(definition, defaultScope) {
  const [key, label, kind, placeholder = '', help = '', full = false, customScope] = definition;
  const scope = customScope || defaultScope;
  const value = target(scope)?.[key];
  const id = `edit-${scope}-${key}`;
  const attrs = `id="${id}" data-scope="${scope}" data-key="${key}" data-kind="${kind}" aria-describedby="${id}-help ${id}-error"`;
  if (kind === 'checkbox') {
    return `<div class="editor-field-check"><input type="checkbox" ${attrs}${value ? ' checked' : ''}><div><label for="${id}">${escapeHTML(label)}</label><p id="${id}-help">${escapeHTML(help)}</p><p id="${id}-error" hidden></p></div></div>`;
  }
  let input;
  if (kind === 'textarea' || kind === 'json' || kind === 'lines') {
    const text = kind === 'json' ? JSON.stringify(value || [], null, 2) : kind === 'lines' ? (value || []).join('\n') : value || '';
    input = `<textarea ${attrs} rows="${kind === 'json' ? '8' : '4'}"${kind === 'json' ? ' class="editor-code" spellcheck="false"' : ''} placeholder="${escapeHTML(placeholder)}">${escapeHTML(text)}</textarea>`;
  } else if (kind === 'channel') {
    input = `<select ${attrs}>${['release', 'beta', 'alpha'].map((channel) => `<option value="${channel}"${value === channel ? ' selected' : ''}>${channel[0].toUpperCase() + channel.slice(1)}</option>`).join('')}</select>`;
  } else {
    const text = kind === 'list' ? (value || []).join(', ') : value || '';
    input = `<input ${attrs} type="${kind === 'date' ? 'date' : 'text'}" value="${escapeHTML(text)}" placeholder="${escapeHTML(placeholder)}"${['id', 'file', 'icon', 'repository', 'branch', 'fileName'].includes(key) ? ' spellcheck="false"' : ''}>`;
  }
  return `<div class="editor-field${full ? ' editor-field-full' : ''}"><label for="${id}">${escapeHTML(label)}</label>${input}<p id="${id}-help" class="editor-field-help"${help ? '' : ' hidden'}>${escapeHTML(help)}</p><p id="${id}-error" class="editor-field-error" hidden></p></div>`;
}

function renderFields(id, definitions, scope) {
  $(id).innerHTML = definitions.map((definition) => fieldMarkup(definition, scope)).join('');
}

function refreshSelectors() {
  if (!state.data) return;
  $('#project-select').innerHTML = state.data.projects.map((project, index) => `<option value="${index}"${index === state.project ? ' selected' : ''}>${escapeHTML(project.name || 'Untitled mod')}${project.id === state.data.site.defaultProject ? ' · Homepage' : ''}</option>`).join('');
  $('#version-select').innerHTML = target('project').versions.map((version, index) => `<option value="${index}"${index === state.version ? ' selected' : ''}>${escapeHTML(version.name || version.version || 'Untitled version')}${index === 0 ? ' · Latest' : ''}</option>`).join('');
  $('#make-latest').disabled = state.version === 0;
  $('#delete-project').disabled = state.data.projects.length <= 1;
  $('#delete-version').disabled = target('project').versions.length <= 1;
}

function renderProject() {
  renderFields('#project-fields', projectFields, 'project');
  renderFields('#description-fields', descriptionFields, 'description');
  renderFields('#advanced-fields', advancedFields, 'project');
  renderFields('#version-fields', versionFields, 'version');
  refreshSelectors();
}

function render() {
  renderFields('#site-fields', siteFields, 'site');
  renderFields('#download-fields', downloadFields, 'download');
  renderProject();
  $('[data-editor-brand]').textContent = state.data.site.name || 'Claudrinth';
  document.title = `Content editor · ${state.data.site.name || 'Claudrinth'}`;
  $('#content-form').hidden = false;
  $('#export-content').disabled = false;
  $('#open-github').disabled = false;
}

function showErrors(errors, moveFocus = true) {
  const box = $('#editor-errors');
  if (!errors.length) { box.hidden = true; return; }
  box.innerHTML = `<strong>Please check these details:</strong><ul>${errors.map((error) => `<li>${escapeHTML(error)}</li>`).join('')}</ul>`;
  box.hidden = false;
  if (moveFocus) { box.focus(); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}

function persist() {
  state.dirty = true;
  if (state.draft) {
    $('#draft-status').textContent = 'Choose Restore or Discard above to enable draft saving.';
    return;
  }
  if (state.fieldErrors.size) {
    $('#draft-status').textContent = 'Fix the highlighted JSON before your latest changes can be saved.';
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: new Date().toISOString(), data: state.data }));
    $('#draft-status').textContent = 'Draft saved on this device · not published';
  } catch {
    $('#draft-status').textContent = 'Browser storage unavailable · export to keep your changes';
  }
}

function updateField(input) {
  const { scope, key, kind } = input.dataset;
  if (!scope) return;
  const object = target(scope);
  let value = input.value;
  const errorElement = document.getElementById(`${input.id}-error`);
  try {
    if (kind === 'checkbox') value = input.checked;
    if (kind === 'list') value = value.split(',').map((item) => item.trim()).filter(Boolean);
    if (kind === 'lines') value = value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    if (kind === 'json') {
      value = JSON.parse(value || '[]');
      if (!Array.isArray(value)) throw new Error('Use a JSON list, starting with [ and ending with ].');
    }
    if (key === 'id' && scope === 'project' && object.id === state.data.site.defaultProject) {
      state.data.site.defaultProject = value;
      $('#edit-site-defaultProject').value = value;
    }
    object[key] = value;
    state.fieldErrors.delete(input.id);
    input.removeAttribute('aria-invalid');
    if (errorElement) { errorElement.hidden = true; errorElement.textContent = ''; }
    if (scope === 'site' && key === 'name') {
      $('[data-editor-brand]').textContent = value || 'Claudrinth';
      document.title = `Content editor · ${value || 'Claudrinth'}`;
    }
    if (key === 'name' || key === 'version' || key === 'id' || key === 'defaultProject') refreshSelectors();
  } catch (error) {
    const message = `Invalid JSON: ${error.message}`;
    state.fieldErrors.set(input.id, message);
    input.setAttribute('aria-invalid', 'true');
    if (errorElement) { errorElement.hidden = false; errorElement.textContent = message; }
  }
  persist();
}

function canSwitch() {
  if (!state.fieldErrors.size) return true;
  showErrors(['Fix the highlighted JSON before switching items, so your edits are not lost.']);
  return false;
}

function uniqueId(base, items) {
  let id = base;
  let n = 2;
  while (items.some((item) => item.id === id)) id = `${base}-${n++}`;
  return id;
}

function blankVersion(project) {
  const date = new Date().toISOString().slice(0, 10);
  return {
    id: uniqueId(`${project.id}-new-release`, project.versions || []),
    name: `${project.name} 1.0.0`, version: '1.0.0', channel: 'release', date,
    gameVersions: [...(project.gameVersions || [])], loaders: [...(project.loaders || [])],
    file: 'downloads/claudrinth-demo.zip', fileName: 'claudrinth-demo.zip', fileSize: '',
    changelog: ['Describe the changes in this release.'],
    downloadMessage: 'This is a template demonstration ZIP containing a readme. Connect your real mod file before publishing this release.',
    demo: true,
  };
}

function changeProject(index) {
  state.project = index;
  state.version = 0;
  renderProject();
}

function exportContent() {
  if (!state.data) { showErrors(['Import a content.json file first.']); return; }
  const errors = [...state.fieldErrors.values(), ...validateContent(state.data)];
  if (errors.length) { showErrors(errors); return; }
  showErrors([]);
  saveJSON(state.data, 'content.json');
  persist();
  toast('Exported content.json. Upload it to your GitHub repository to publish.');
}

function openGitHub(action, path) {
  if (!state.data) return;
  const url = githubURL(state.data.site, action, path);
  if (!url) {
    showErrors(['Enter your GitHub repository as owner/repository in Site settings first, for example alex/claudrinth.']);
    $('#edit-site-repository').focus();
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function resetDraftPrompt() {
  state.draft = null;
  $('#draft-banner').hidden = true;
}

$('#content-form').addEventListener('submit', (event) => event.preventDefault());
$('#content-form').addEventListener('input', (event) => {
  if (event.target.matches('[data-scope]')) updateField(event.target);
});
$('#content-form').addEventListener('change', (event) => {
  // Some browsers fire only change for native date controls and selects.
  if (event.target.matches('[data-scope]')) updateField(event.target);
});
$('#project-select').addEventListener('change', (event) => {
  if (!canSwitch()) { event.target.value = String(state.project); return; }
  changeProject(Number(event.target.value));
});
$('#version-select').addEventListener('change', (event) => {
  if (!canSwitch()) { event.target.value = String(state.version); return; }
  state.version = Number(event.target.value);
  renderFields('#version-fields', versionFields, 'version');
  refreshSelectors();
});
$('#add-project').addEventListener('click', () => {
  if (!canSwitch()) return;
  const project = {
    id: uniqueId('my-mod', state.data.projects), name: 'My Mod', summary: 'Describe your Minecraft mod.',
    author: 'Your name', icon: 'assets/mod-icon.svg', featured: false,
    tags: ['Utility'], gameVersions: ['1.21.1'], loaders: ['Fabric'], environment: 'Client and server',
    license: 'Set your licence', updated: new Date().toISOString().slice(0, 10),
    description: { headline: 'Make Minecraft your own.', intro: 'Tell visitors about your mod.', sections: [{ title: 'Features', body: 'Explain what your mod does.', bullets: [] }] },
    gallery: [], links: [], install: ['Download a version that matches your Minecraft version and mod loader.', 'Place the mod file in your Minecraft mods folder.'], versions: [],
  };
  project.versions.push(blankVersion(project));
  state.data.projects.push(project);
  changeProject(state.data.projects.length - 1);
  persist();
  toast('New mod added to your local draft.');
});
$('#duplicate-project').addEventListener('click', () => {
  if (!canSwitch()) return;
  const project = clone(target('project'));
  project.id = uniqueId(`${project.id}-copy`, state.data.projects);
  project.name = `${project.name} (copy)`;
  project.versions.forEach((version, index) => { version.id = `${project.id}-${index + 1}`; });
  state.data.projects.push(project);
  changeProject(state.data.projects.length - 1);
  persist();
  toast('Mod duplicated. Change its name, ID and files for your new project.');
});
$('#delete-project').addEventListener('click', () => {
  if (!canSwitch() || state.data.projects.length <= 1) return;
  const project = target('project');
  if (!confirm(`Remove “${project.name}” from this local draft? Your uploaded files will not be deleted.`)) return;
  state.data.projects.splice(state.project, 1);
  if (state.data.site.defaultProject === project.id) state.data.site.defaultProject = state.data.projects[0].id;
  state.project = 0; state.version = 0;
  render(); persist();
});
$('#add-version').addEventListener('click', () => {
  if (!canSwitch()) return;
  const project = target('project');
  project.versions.unshift(blankVersion(project));
  state.version = 0;
  renderFields('#version-fields', versionFields, 'version');
  refreshSelectors(); persist();
  toast('New version added as the latest. Update its file and release details.');
});
$('#make-latest').addEventListener('click', () => {
  if (!canSwitch() || state.version === 0) return;
  const versions = target('project').versions;
  versions.unshift(versions.splice(state.version, 1)[0]);
  state.version = 0;
  refreshSelectors(); persist();
  toast('This version is now the latest download in your draft.');
});
$('#delete-version').addEventListener('click', () => {
  if (!canSwitch() || target('project').versions.length <= 1) return;
  const version = target('version');
  if (!confirm(`Remove release “${version.name || version.version}” from this local draft? Its file will stay in GitHub.`)) return;
  target('project').versions.splice(state.version, 1);
  state.version = 0;
  renderFields('#version-fields', versionFields, 'version');
  refreshSelectors(); persist();
});
$('#choose-mod').addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  if (!file || !state.data) return;
  if (!canSwitch()) { event.target.value = ''; return; }
  const version = target('version');
  version.file = `downloads/${encodeURIComponent(file.name)}`;
  version.fileName = file.name;
  version.fileSize = file.size >= 1024 * 1024 ? `${(file.size / (1024 * 1024)).toFixed(2)} MB` : `${(file.size / 1024).toFixed(1)} KB`;
  renderFields('#version-fields', versionFields, 'version');
  persist();
  toast('File details filled in. Upload the file separately to downloads/ in GitHub.');
  event.target.value = '';
});
$('#export-content').addEventListener('click', exportContent);
$('#export-bottom').addEventListener('click', exportContent);
$('#open-github').addEventListener('click', () => openGitHub('edit', 'content.json'));
$('#upload-github').addEventListener('click', () => openGitHub('upload', 'downloads'));
$('#import-content').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > 5 * 1024 * 1024) throw new Error('That JSON file is larger than 5 MB. Choose your site’s content.json file.');
    const data = JSON.parse(await file.text());
    const errors = validateContent(data);
    if (errors.length) { showErrors(errors); return; }
    if ((state.dirty || state.draft) && !confirm('Replace the current local draft with this imported content.json? The live site will not change.')) return;
    state.data = data; state.project = 0; state.version = 0; state.fieldErrors.clear();
    resetDraftPrompt();
    render(); showErrors([]); persist();
    toast('Content imported into your local draft.');
  } catch (error) {
    showErrors([`Could not import this file: ${error.message}`]);
  } finally { event.target.value = ''; }
});
$('#restore-draft').addEventListener('click', () => {
  if (!state.draft) return;
  if (state.dirty && !confirm('Restore the saved draft and replace the edits currently shown?')) return;
  const errors = validateContent(state.draft.data);
  if (errors.length) { showErrors(['The saved draft is invalid. Import a valid content.json or discard this draft.', ...errors]); return; }
  state.data = clone(state.draft.data); state.project = 0; state.version = 0; state.fieldErrors.clear();
  resetDraftPrompt();
  render(); showErrors([]); persist();
  toast('Restored your saved local draft. It has not been published.');
});
$('#discard-draft').addEventListener('click', () => {
  if (!confirm('Discard the previously saved draft from this browser? The live site will not change.')) return;
  resetDraftPrompt();
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* Storage can be disabled. */ }
  if (state.dirty) persist();
  else $('#draft-status').textContent = state.data ? 'Showing published content · ready to edit' : 'Import content.json to begin';
});
$('#reset-content').addEventListener('click', async () => {
  if (!confirm('Reload published content and discard your local draft? This will not change the live site.')) return;
  try {
    const fresh = await loadContent();
    state.data = clone(fresh); state.published = clone(fresh); state.project = 0; state.version = 0;
    state.fieldErrors.clear(); state.dirty = false; resetDraftPrompt();
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* Storage can be disabled. */ }
    render(); showErrors([]);
    $('#draft-status').textContent = 'Showing published content · ready to edit';
    toast('Loaded the current published content.');
  } catch (error) { showErrors([`Could not reload the published content: ${error.message}`]); }
});

async function initialize() {
  try {
    const data = await loadContent();
    state.data = clone(data); state.published = clone(data);
    render();
    $('#draft-status').textContent = 'Showing published content · ready to edit';
  } catch (error) {
    showErrors([`Could not load content.json: ${error.message}`, 'If you opened this HTML file directly, run a local web server or open the published GitHub Pages URL. You can also import content.json above.'], false);
    $('#draft-status').textContent = 'Import content.json to begin';
  }
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved?.data && Array.isArray(saved.data.projects)) {
      state.draft = saved;
      $('#draft-banner').hidden = false;
      const date = new Date(saved.savedAt);
      $('#draft-date').textContent = Number.isNaN(date.getTime()) ? 'Restore your changes from this browser, or continue with the published content.' : `Saved ${date.toLocaleString()}. Restore these changes, or discard them to start from the published content.`;
    }
  } catch { /* A disabled or malformed local store does not block editing. */ }
}

initialize();
