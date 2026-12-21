/* Shared helpers. All owner-supplied content is rendered as text. No packages required. */
export const escapeHTML = (value = '') => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function safeURL(value, {allowExternal = true} = {}) {
  if (typeof value !== 'string' || !value.trim()) return '';
  const input = value.trim();
  if (/[\u0000-\u001f\u007f\\]/.test(input)) return '';
  if (/^https:\/\//i.test(input)) {
    if (!allowExternal) return '';
    try {
      const url = new URL(input);
      return url.protocol === 'https:' && url.hostname && !url.username && !url.password ? url.href : '';
    } catch { return ''; }
  }
  if (/^[a-z][a-z\d+.-]*:/i.test(input) || input.startsWith('/') || input.startsWith('#') || input.startsWith('?')) return '';
  let path = input.split(/[?#]/)[0];
  try {
    for (let i = 0; i < 3; i++) {
      const decoded = decodeURIComponent(path);
      if (decoded === path) break;
      path = decoded;
    }
  } catch { return ''; }
  if (!path || path.startsWith('/') || /[\\\u0000-\u001f\u007f]/.test(path) || path.split('/').includes('..') || path.split('/')[0].includes(':')) return '';
  return input;
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string';
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;

export function validateContent(data) {
  const errors = [];
  const requiredText = (value, path) => { if (!isText(value) || !value.trim()) errors.push(`${path} must be non-empty text.`); };
  const optionalText = (obj, key, path) => { if (obj[key] !== undefined && !isText(obj[key])) errors.push(`${path}.${key} must be text.`); };
  const strings = (value, path) => { if (!Array.isArray(value) || value.some(v => !isText(v))) errors.push(`${path} must be an array of text values.`); };
  const url = (value, path) => { if (!safeURL(value)) errors.push(`${path} must be a relative file path or an HTTPS URL (no leading / or ../).`); };
  if (!isObject(data)) return ['The content file must contain a JSON object.'];
  if (data.schemaVersion !== 1) errors.push('schemaVersion must be 1.');
  if (!isObject(data.site)) errors.push('site must be an object.');
  else {
    requiredText(data.site.name, 'site.name');
    ['tagline','description','repository','branch','defaultProject','announcement'].forEach(k => optionalText(data.site,k,'site'));
    if (data.site.repository && !/^[\w.-]+\/[\w.-]+$/.test(data.site.repository)) errors.push('site.repository must be owner/repository, or empty.');
    if (data.site.branch && /[\s~^:?*\[\\]|\.\.|^\//.test(data.site.branch)) errors.push('site.branch is not a valid branch name.');
    if (data.site.download !== undefined) {
      if (!isObject(data.site.download)) errors.push('site.download must be an object.');
      else ['title','message','buttonLabel'].forEach(k => optionalText(data.site.download,k,'site.download'));
    }
  }
  if (!Array.isArray(data.projects) || !data.projects.length) return [...errors, 'projects must contain at least one project.'];
  const projectIds = new Set();
  data.projects.forEach((project, pi) => {
    const path = `projects[${pi}]`;
    if (!isObject(project)) { errors.push(`${path} must be an object.`); return; }
    ['id','name','summary','author'].forEach(k => requiredText(project[k],`${path}.${k}`));
    if (isText(project.id) && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(project.id)) errors.push(`${path}.id must use lowercase letters, numbers and single hyphens.`);
    if (projectIds.has(project.id)) errors.push(`Duplicate project id: ${project.id}.`);
    projectIds.add(project.id);
    ['environment','license','updated'].forEach(k => optionalText(project,k,path));
    if (project.updated && !isDate(project.updated)) errors.push(`${path}.updated must be a real YYYY-MM-DD date.`);
    if (project.icon) url(project.icon,`${path}.icon`);
    ['tags','gameVersions','loaders','install'].forEach(k => strings(project[k] === undefined ? [] : project[k],`${path}.${k}`));
    if (project.featured !== undefined && typeof project.featured !== 'boolean') errors.push(`${path}.featured must be true or false.`);
    if (!isObject(project.description)) errors.push(`${path}.description must be an object.`);
    else {
      ['headline','intro'].forEach(k => optionalText(project.description,k,`${path}.description`));
      if (project.description.sections !== undefined && !Array.isArray(project.description.sections)) errors.push(`${path}.description.sections must be an array.`);
      else (project.description.sections ?? []).forEach((section, si) => {
        const sp = `${path}.description.sections[${si}]`;
        if (!isObject(section)) { errors.push(`${sp} must be an object.`); return; }
        ['title','body'].forEach(k => optionalText(section,k,sp));
        if (section.bullets !== undefined) strings(section.bullets,`${sp}.bullets`);
      });
    }
    if (project.gallery !== undefined && !Array.isArray(project.gallery)) errors.push(`${path}.gallery must be an array.`);
    else (project.gallery ?? []).forEach((photo, gi) => {
      const gp = `${path}.gallery[${gi}]`;
      if (!isObject(photo)) { errors.push(`${gp} must be an object.`); return; }
      url(photo.src,`${gp}.src`);
      ['alt','caption'].forEach(k => optionalText(photo,k,gp));
    });
    if (project.links !== undefined && !Array.isArray(project.links)) errors.push(`${path}.links must be an array.`);
    else (project.links ?? []).forEach((link, li) => {
      if (!isObject(link)) { errors.push(`${path}.links[${li}] must be an object.`); return; }
      requiredText(link.label,`${path}.links[${li}].label`);
      url(link.url,`${path}.links[${li}].url`);
    });
    if (!Array.isArray(project.versions) || !project.versions.length) errors.push(`${path}.versions must contain at least one downloadable version.`);
    else {
      const versionIds = new Set();
      project.versions.forEach((version, vi) => {
        const vp = `${path}.versions[${vi}]`;
        if (!isObject(version)) { errors.push(`${vp} must be an object.`); return; }
        ['id','name','version','date','file','fileName'].forEach(k => requiredText(version[k],`${vp}.${k}`));
        if (versionIds.has(version.id)) errors.push(`Duplicate version id in ${project.id}: ${version.id}.`);
        versionIds.add(version.id);
        if (isText(version.id) && !/^[a-zA-Z0-9._-]+$/.test(version.id)) errors.push(`${vp}.id must use letters, numbers, dots, underscores or hyphens.`);
        if (!['release','beta','alpha'].includes(version.channel)) errors.push(`${vp}.channel must be release, beta or alpha.`);
        if (!isDate(version.date)) errors.push(`${vp}.date must be a real YYYY-MM-DD date.`);
        url(version.file,`${vp}.file`);
        if (isText(version.fileName) && /[/\\\u0000-\u001f]/.test(version.fileName)) errors.push(`${vp}.fileName must be a filename without folders.`);
        ['gameVersions','loaders','changelog'].forEach(k => strings(version[k] === undefined ? [] : version[k],`${vp}.${k}`));
        ['fileSize','downloadMessage','downloadTitle','downloadButtonLabel'].forEach(k => optionalText(version,k,vp));
        if (version.demo !== undefined && typeof version.demo !== 'boolean') errors.push(`${vp}.demo must be true or false.`);
      });
    }
  });
  if (data.site?.defaultProject && !projectIds.has(data.site.defaultProject)) errors.push('site.defaultProject must match an existing project id.');
  return errors;
}

export async function loadContent() {
  let response;
  try { response = await fetch(new URL('../content.json',import.meta.url), {cache:'no-cache'}); }
  catch { throw new Error('Could not load content.json. Open the site through GitHub Pages or a local web server, rather than double-clicking the HTML file.'); }
  if (!response.ok) throw new Error(`Could not load content.json (HTTP ${response.status}). Check that it is in the same folder as index.html.`);
  let data;
  try { data = await response.json(); }
  catch { throw new Error('content.json is not valid JSON. Check for a missing comma, quotation mark, or bracket.'); }
  const errors = validateContent(data);
  if (errors.length) throw new Error(`Please fix content.json:\n${errors.slice(0,12).join('\n')}`);
  return data;
}

export function githubURL(site, action = 'repo', path = '') {
  if (!site || !/^[\w.-]+\/[\w.-]+$/.test(site.repository ?? '')) return '';
  const base = `https://github.com/${site.repository}`;
  if (action === 'repo') return base;
  if (!['edit','upload','blob'].includes(action)) return '';
  const branch = encodeURIComponent(site.branch || 'main');
  const parts = String(path).split('/').filter(Boolean);
  if (parts.some(p => p === '..' || p === '.')) return '';
  return `${base}/${action}/${branch}${parts.length ? '/'+parts.map(encodeURIComponent).join('/') : ''}`;
}

let toastTimer;
export function notify(message) {
  const node = document.querySelector('#toast');
  if (!node) return;
  node.textContent = message;
  node.hidden = false;
  node.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.classList.remove('visible'); node.hidden = true; }, 5000);
}

export function saveJSON(data, filename = 'content.json') {
  const blob = new Blob([JSON.stringify(data,null,2)+'\n'], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
