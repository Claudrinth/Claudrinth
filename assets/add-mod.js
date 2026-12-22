import {escapeHTML as e, loadContent, notify} from './shared.js?v=5.0.0';
import {getBackend,MOD_BUCKET,ICON_BUCKET,MAX_MOD_BYTES,MAX_ICON_BYTES,readableBytes} from './backend.js?v=5.4.0';
import {projectHref,siteURL} from './routes.js?v=5.0.0';
import {CATEGORIES} from './categories.js?v=5.0.0';

const $ = selector => document.querySelector(selector);
const form = $('#upload-form');
for (const category of CATEGORIES) {
  const option = document.createElement('option');
  option.value = category.id;
  option.textContent = category.name;
  $('#mod-category').append(option);
}
let backend = null;
let session = null;
let busy = false;
let complete = false;
let iconPreviewURL;
let slugEdited = false;
let slugCheck = 0;
const SLUG = /^(?=.{3,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_HELP = 'Use 3–40 lowercase letters or numbers, with single hyphens between words.';
const SLUG_UPGRADE_HELP = 'Custom project links need a one-time site upgrade. The site owner must run backend/migrations/004_project_slugs.sql in Supabase. To upload with the existing automatic link, select “Use automatic address” and try again.';
const csv = value => [...new Set(String(value || '').split(',').map(v => v.trim()).filter(Boolean))];
const lines = value => String(value || '').split(/\r?\n/).map(v => v.trim()).filter(Boolean);
const defaultIcon = new URL('mod-icon.svg',import.meta.url).href;

function errorMessage(error) {
  const message = String(error?.message || error || 'Something went wrong. Please try again.');
  if ((error?.code === 'PGRST202' || error?.code === '42883' || /Could not find the function|does not exist/i.test(message)) && /claudrinth_slug_available|set_claudrinth_project_slug/.test(message)) return SLUG_UPGRADE_HELP;
  if (error?.code === '23505') return 'That project address is already taken. Choose another, or select “Use automatic address”.';
  if (/Failed to fetch|NetworkError|network request|Load failed/i.test(message)) return 'The upload service could not be reached. Check your connection and try again.';
  if (/JWT|token.*expired|not authenticated/i.test(message)) return 'Your session expired. Sign in again before continuing.';
  return message;
}

function suggestSlug(name) {
  return String(name).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40).replace(/-+$/g,'');
}

function slugFeedback(message,state = '') {
  const status = $('#mod-slug-status');
  status.textContent = message;
  status.dataset.state = state;
}

function updateSlugPreview() {
  const value = $('#mod-slug').value;
  const strong = document.createElement('strong');
  strong.textContent = value || 'chosen-when-you-publish';
  $('#mod-slug-preview').replaceChildren(document.createTextNode(siteURL('project/')),strong);
  $('#mod-slug-length').textContent = `${value.length}/40`;
}

function resetSlugFeedback() {
  slugCheck++;
  $('#mod-slug').removeAttribute('aria-invalid');
  $('#check-mod-slug').textContent = 'Check availability';
  $('#check-mod-slug').disabled = busy;
  slugFeedback('');
  updateSlugPreview();
}

async function slugAvailable(slug) {
  if (!SLUG.test(slug)) throw new Error(SLUG_HELP);
  const {data,error} = await backend.client.rpc('claudrinth_slug_available',{p_slug:slug,p_project_id:null});
  if (error) {
    if (error.code === 'PGRST202' || error.code === '42883' || /Could not find the function|does not exist/i.test(error.message || '')) throw new Error(SLUG_UPGRADE_HELP);
    throw error;
  }
  if (typeof data !== 'boolean') throw new Error('The service did not confirm whether this address is available. Please try again.');
  return data;
}

function showError(message,focus = true) {
  const box = $('#upload-error');
  box.textContent = message;
  box.hidden = !message;
  if (message && focus) { box.focus(); box.scrollIntoView({behavior:'smooth',block:'center'}); }
}

function setBusy(value,message = '') {
  busy = value;
  form.querySelectorAll('input,textarea,select,button').forEach(el => { el.disabled = value; });
  $('#sign-out').disabled = value;
  document.querySelectorAll('[data-draft-action]').forEach(el => { el.disabled = value; });
  $('#upload-progress').hidden = !value;
  if (value) $('#upload-progress').removeAttribute('value');
  $('#upload-status').textContent = message;
  $('#submit-mod').textContent = value ? 'Uploading…' : 'Upload mod';
  form.setAttribute('aria-busy',String(value));
}

function renderSession(nextSession) {
  session = nextSession;
  $('#auth-panel').hidden = !!session;
  $('#account-summary').hidden = !session;
  form.hidden = !session || complete;
  if (session) {
    const profile = session.user.user_metadata || {};
    const name = profile.user_name || profile.preferred_username || profile.full_name || 'Creator';
    $('#account-name').textContent = name;
    if (!$('#mod-author').value) $('#mod-author').value = name.slice(0,60);
  } else {
    $('#pending-uploads')?.remove();
  }
}

function checkFilename(file,kind) {
  if (!file || !file.name || file.name.length > 180 || /[/\\\u0000-\u001f\u007f]/.test(file.name) || file.name.includes('..')) throw new Error(`Choose a ${kind} with a simple filename of up to 180 characters.`);
}

async function validateModFile(file) {
  checkFilename(file,'mod file');
  const extension = file.name.split('.').pop().toLowerCase();
  if (!['jar','zip'].includes(extension)) throw new Error('Choose a .jar or .zip file.');
  if (!file.size || file.size > MAX_MOD_BYTES) throw new Error('Mod files must be larger than zero bytes and no larger than 25 MiB.');
  const signature = new Uint8Array(await file.slice(0,4).arrayBuffer());
  if (signature.length !== 4 || signature[0] !== 80 || signature[1] !== 75 || !((signature[2] === 3 && signature[3] === 4) || (signature[2] === 5 && signature[3] === 6))) throw new Error('This file does not look like a JAR or ZIP archive. Upload the original compiled mod or ZIP package.');
  return extension === 'jar' ? 'application/java-archive' : 'application/zip';
}

async function validateIconFile(file) {
  if (!file) return null;
  checkFilename(file,'project icon');
  if (!file.size || file.size > MAX_ICON_BYTES) throw new Error('Icons must be larger than zero bytes and no larger than 2 MiB.');
  const extension = file.name.split('.').pop().toLowerCase();
  const mime = {png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'}[extension];
  if (!mime) throw new Error('Choose a PNG, JPG or WebP icon.');
  const header = new Uint8Array(await file.slice(0,12).arrayBuffer());
  const valid = mime === 'image/png' ? [137,80,78,71,13,10,26,10].every((x,i) => header[i] === x) :
    mime === 'image/jpeg' ? header[0] === 255 && header[1] === 216 && header[2] === 255 :
    String.fromCharCode(...header.slice(0,4)) === 'RIFF' && String.fromCharCode(...header.slice(8,12)) === 'WEBP';
  if (!valid) throw new Error('The icon contents do not match its file extension. Export a PNG, JPG or WebP image and try again.');
  return mime;
}

function validateList(values,label,min,max,itemMax) {
  if (values.length < min || values.length > max || values.some(value => !value || value.length > itemMax)) throw new Error(`${label}: use ${min ? `between ${min} and ` : 'up to '}${max} items, each up to ${itemMax} characters.`);
}

async function submissionData() {
  const file = $('#mod-file').files[0];
  const icon = $('#mod-icon-file').files[0] || null;
  const [fileMime,iconMime] = await Promise.all([validateModFile(file),validateIconFile(icon)]);
  const values = Object.fromEntries(['name','summary','description','author','version','environment','license'].map(key => [key,$(`#mod-${key}`).value.trim()]));
  const bounds = {name:80,summary:280,description:10000,author:60,version:40,environment:80,license:120};
  for (const [key,max] of Object.entries(bounds)) if (!values[key] || values[key].length > max) throw new Error(`${key[0].toUpperCase()+key.slice(1)} must contain between 1 and ${max} characters.`);
  const games = csv($('#mod-game-versions').value);
  const loaders = [...form.querySelectorAll('input[name="loaders"]:checked')].map(el => el.value);
  const selectedCategory = CATEGORIES.find(category => category.id === $('#mod-category').value);
  const tags = [...new Set([...(selectedCategory ? [selectedCategory.name] : []),...csv($('#mod-tags').value)])];
  const install = lines($('#mod-install').value);
  const changelog = lines($('#mod-changelog').value);
  validateList(games,'Minecraft versions',1,24,32);
  validateList(loaders,'Mod loaders',1,8,32);
  validateList(tags,'Tags',0,12,32);
  validateList(install,'Installation steps',0,12,500);
  validateList(changelog,'Release notes',0,20,500);
  const downloadMessage = $('#mod-download-message').value.trim();
  if (downloadMessage.length > 2000) throw new Error('The download message can contain up to 2,000 characters.');
  const slug = $('#mod-slug').value.trim();
  if (slug && !SLUG.test(slug)) throw new Error(SLUG_HELP);
  return {file,icon,payload:{...values,minecraft_versions:games,loaders,tags,install,changelog,
    download_message:downloadMessage,file_name:file.name,file_size:file.size,file_mime:fileMime,
    ...(slug ? {slug} : {}),
    ...(icon ? {icon_name:icon.name,icon_size:icon.size,icon_mime:iconMime} : {})}};
}

async function cleanupDraft(draft) {
  // Server policies only allow deleting this signed-in owner's unfinished files.
  for (const [bucket,path] of [[MOD_BUCKET,draft.file_path],[ICON_BUCKET,draft.icon_path]]) {
    if (!path) continue;
    const {error} = await backend.client.storage.from(bucket).remove([path]);
    if (error) throw error;
  }
  const {error} = await backend.client.rpc('cancel_claudrinth_upload',{p_project_id:draft.id});
  if (error) throw error;
}

function showSuccess(row) {
  if (!row || row.status !== 'published') throw new Error('The service has not confirmed publication. Check your unfinished uploads.');
  complete = true;
  form.hidden = true;
  $('#pending-uploads')?.remove();
  $('#upload-success').hidden = false;
  $('#upload-success-title').textContent = 'Your mod is published.';
  $('#upload-success-message').textContent = `${row.name} ${row.version} is now available for everyone to view and download.`;
  const url = new URL(projectHref({id:`community-${row.id}`,slug:row.slug}),location.href);
  $('#view-uploaded-mod').href = url.href;
  $('#view-uploaded-mod').textContent = 'View your mod';
  $('#upload-success').tabIndex = -1;
  $('#upload-success').focus();
  $('#upload-success').scrollIntoView({behavior:'smooth',block:'start'});
  showError('',false);
}

async function refreshDrafts() {
  if (!backend || !session || complete) return;
  const userId = session.user.id;
  const result = await backend.client.from('claudrinth_projects').select('id,owner_id,name,version,file_path,icon_path,status,created_at').eq('owner_id',userId).eq('status','draft').order('created_at',{ascending:false});
  if (!session || session.user.id !== userId) return;
  if (result.error) { notify('Unfinished uploads could not be checked. You can try again after refreshing.'); return; }
  $('#pending-uploads')?.remove();
  if (!result.data?.length) return;
  const section = document.createElement('section');
  section.id = 'pending-uploads';
  section.className = 'panel pending-uploads';
  section.innerHTML = `<h2>Unfinished uploads</h2><p class="muted">If a file finished uploading, you can finish publishing it. Discard an incomplete upload to start again.</p><div class="pending-list">${result.data.map(draft => `<article class="pending-row"><div><strong>${e(draft.name)}</strong><span class="small muted">Version ${e(draft.version)}</span></div><div><button type="button" class="btn secondary" data-draft-action="publish" data-draft-id="${e(draft.id)}">Finish publishing</button><button type="button" class="btn secondary" data-draft-action="discard" data-draft-id="${e(draft.id)}">Discard</button></div></article>`).join('')}</div>`;
  form.before(section);
  section.addEventListener('click',async event => {
    const button = event.target.closest('[data-draft-action]');
    if (!button || busy) return;
    const draft = result.data.find(d => d.id === button.dataset.draftId);
    if (!draft) return;
    if (button.dataset.draftAction === 'discard' && !confirm(`Discard the unfinished upload “${draft.name}” and its uploaded files?`)) return;
    setBusy(true,button.dataset.draftAction === 'publish' ? 'Finishing your upload…' : 'Discarding unfinished upload…');
    showError('',false);
    try {
      if (button.dataset.draftAction === 'publish') {
        const response = await backend.client.rpc('publish_claudrinth_upload',{p_project_id:draft.id});
        if (response.error) throw response.error;
        showSuccess(response.data);
      } else {
        await cleanupDraft(draft);
        notify('Unfinished upload discarded. You can start again.');
      }
    } catch (error) { showError(errorMessage(error)); }
    finally { setBusy(false); await refreshDrafts(); }
  });
}

form.addEventListener('submit',async event => {
  event.preventDefault();
  if (busy || !backend || !session || !form.reportValidity()) return;
  showError('',false);
  let draft;
  let publicationAttempted = false;
  setBusy(true,'Checking your file and release details…');
  try {
    const {file,icon,payload} = await submissionData();
    const user = await backend.client.auth.getUser();
    if (user.error || !user.data.user) throw new Error('Your session expired. Sign in again before uploading.');
    if (payload.slug) {
      $('#upload-status').textContent = 'Checking your project address…';
      if (!await slugAvailable(payload.slug)) {
        $('#mod-slug').setAttribute('aria-invalid','true');
        slugFeedback('That project address is already taken or reserved. Choose another.','error');
        throw new Error('That project address is already taken or reserved. Choose another, or select “Use automatic address”.');
      }
    }
    $('#upload-status').textContent = 'Preparing your project…';
    const start = await backend.client.rpc('begin_claudrinth_upload',{p_submission:payload});
    if (start.error) throw start.error;
    draft = start.data;
    if (!draft?.id || !draft.file_path) throw new Error('The upload service returned an incomplete response.');
    $('#upload-status').textContent = `Uploading ${file.name} (${readableBytes(file.size)})…`;
    // The Storage SDK takes multipart MIME from the Blob itself. Browsers may
    // report an empty or different MIME for JAR files, so normalize the body.
    const modBody = file.slice(0,file.size,payload.file_mime);
    const modUpload = await backend.client.storage.from(MOD_BUCKET).upload(draft.file_path,modBody,{contentType:payload.file_mime,cacheControl:'3600',upsert:false});
    if (modUpload.error) throw modUpload.error;
    if (icon) {
      $('#upload-status').textContent = 'Uploading your project icon…';
      const iconBody = icon.slice(0,icon.size,payload.icon_mime);
      const iconUpload = await backend.client.storage.from(ICON_BUCKET).upload(draft.icon_path,iconBody,{contentType:payload.icon_mime,cacheControl:'3600',upsert:false});
      if (iconUpload.error) throw iconUpload.error;
    }
    $('#upload-status').textContent = 'Checking the uploaded files and publishing your mod…';
    publicationAttempted = true;
    const finish = await backend.client.rpc('publish_claudrinth_upload',{p_project_id:draft.id});
    if (finish.error) throw finish.error;
    showSuccess(finish.data);
  } catch (error) {
    let recovered = false;
    if (draft && publicationAttempted) {
      // A response can be lost after the server commits. Check before claiming failure.
      const check = await backend.client.from('claudrinth_projects').select('*').eq('id',draft.id).maybeSingle();
      if (!check.error && check.data?.status === 'published') { showSuccess(check.data); recovered = true; }
      if (!recovered) showError(`${errorMessage(error)} Your upload has been kept. Use “Finish publishing” below once the connection is available.`);
    } else {
      let cleanupFailed = false;
      if (draft) { try { await cleanupDraft(draft); } catch { cleanupFailed = true; } }
      showError(`${errorMessage(error)}${cleanupFailed ? ' An unfinished upload was kept; you can discard it below before trying again.' : ''}`);
    }
  } finally {
    setBusy(false);
    if (!complete) await refreshDrafts();
  }
});

$('#mod-name').addEventListener('input',() => {
  if (slugEdited) return;
  const suggestion = suggestSlug($('#mod-name').value);
  $('#mod-slug').value = suggestion.length >= 3 ? suggestion : '';
  resetSlugFeedback();
});

$('#mod-slug').addEventListener('input',() => {
  slugEdited = true;
  resetSlugFeedback();
});

$('#auto-mod-slug').addEventListener('click',() => {
  if (busy) return;
  slugEdited = true;
  $('#mod-slug').value = '';
  resetSlugFeedback();
  slugFeedback('The site will choose an available address when you publish.');
});

$('#check-mod-slug').addEventListener('click',async () => {
  if (busy || !backend || !session) return;
  const input = $('#mod-slug');
  const slug = input.value;
  if (!slug) { slugFeedback('The site will choose an available address when you publish.'); return; }
  if (!SLUG.test(slug)) {
    input.setAttribute('aria-invalid','true');
    slugFeedback(SLUG_HELP,'error');
    input.focus();
    return;
  }
  const token = ++slugCheck;
  const ownerId = session.user.id;
  $('#check-mod-slug').disabled = true;
  $('#check-mod-slug').textContent = 'Checking…';
  slugFeedback('Checking this address…');
  try {
    const available = await slugAvailable(slug);
    if (token !== slugCheck || session?.user?.id !== ownerId) return;
    input.setAttribute('aria-invalid',String(!available));
    slugFeedback(available ? 'This address is available. It will be reserved when your upload starts.' : 'That project address is already taken or reserved. Choose another.',available ? 'success' : 'error');
  } catch (error) { if (token === slugCheck && session?.user?.id === ownerId) slugFeedback(errorMessage(error),'error'); }
  finally {
    if (token === slugCheck) {
      $('#check-mod-slug').disabled = busy;
      $('#check-mod-slug').textContent = 'Check availability';
    }
  }
});

updateSlugPreview();

$('#mod-file').addEventListener('change',() => {
  const file = $('#mod-file').files[0];
  $('#file-summary').textContent = file ? `${file.name} · ${readableBytes(file.size)}` : '';
  showError('',false);
});

$('#mod-icon-file').addEventListener('change',async () => {
  const file = $('#mod-icon-file').files[0];
  if (iconPreviewURL) { URL.revokeObjectURL(iconPreviewURL); iconPreviewURL = null; }
  $('#icon-summary').textContent = file ? `${file.name} · ${readableBytes(file.size)}` : '';
  const image = $('#mod-icon-preview img');
  image.src = defaultIcon;
  image.alt = 'Default project icon';
  if (!file) return;
  try {
    await validateIconFile(file);
    if ($('#mod-icon-file').files[0] !== file) return;
    iconPreviewURL = URL.createObjectURL(file);
    image.src = iconPreviewURL;
    image.alt = 'Your selected project icon';
  } catch (error) { showError(errorMessage(error),false); }
});

$('#sign-in').addEventListener('click',async () => {
  if (!backend) return;
  $('#sign-in').disabled = true;
  $('#auth-status').textContent = 'Opening GitHub sign-in…';
  try {
    const redirectTo = new URL('add-mod.html',location.href).href;
    const result = await backend.client.auth.signInWithOAuth({provider:'github',options:{redirectTo}});
    if (result.error) throw result.error;
  } catch (error) {
    $('#auth-status').textContent = errorMessage(error);
    $('#sign-in').disabled = false;
  }
});

$('#sign-out').addEventListener('click',async () => {
  if (!backend || busy) return;
  const result = await backend.client.auth.signOut({scope:'local'});
  if (result.error) { showError(errorMessage(result.error)); return; }
  renderSession(null);
  notify('Signed out on this device.');
});

window.addEventListener('beforeunload',event => { if (busy) { event.preventDefault(); event.returnValue = ''; } });

async function initialize() {
  try {
    const content = await loadContent();
    document.querySelectorAll('[data-site-name]').forEach(el => { el.textContent = content.site.name; });
    document.title = `Add a Mod · ${content.site.name}`;
  } catch { /* Upload setup can still explain its state if static content is invalid. */ }
  try {
    backend = await getBackend();
    if (!backend) return;
    $('#setup-notice').hidden = true;
    const result = await backend.client.auth.getSession();
    if (result.error) throw result.error;
    renderSession(result.data.session);
    backend.client.auth.onAuthStateChange((_event,next) => {
      renderSession(next);
      if (!busy && !complete) setTimeout(() => refreshDrafts(),0);
    });
    const callback = new URLSearchParams(location.hash.slice(1));
    if (callback.has('error_description')) $('#auth-status').textContent = callback.get('error_description');
    await refreshDrafts();
  } catch (error) {
    $('#setup-notice').hidden = false;
    $('#setup-notice h2').textContent = 'Mod uploads are temporarily unavailable.';
    $('#setup-notice p').textContent = 'Please try again later. The site owner may need to finish upload setup.';
    showError(errorMessage(error),false);
  }
}

initialize();
