import {escapeHTML as e, loadContent, notify} from './shared.js?v=5.0.0';
import {getBackend, communityProject} from './backend.js?v=5.4.0';
import {projectHref, siteURL} from './routes.js?v=5.0.0';
import {mountCreatorEditor} from './creator-edit.js?v=5.4.0';

const $ = selector => document.querySelector(selector);
const SLUG = /^(?=.{3,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_HELP = 'Use 3–40 lowercase letters or numbers, with single hyphens between words.';
const UPGRADE_HELP = 'Custom project links need a one-time site upgrade. The site owner must run backend/migrations/004_project_slugs.sql in Supabase. Your existing mods and downloads still work.';
const defaultIcon = new URL('mod-icon.svg',import.meta.url).href;
const addressPrefix = siteURL('project/');
let backend = null;
let session = null;
let subscribed = false;
let generation = 0;
let pendingWrites = 0;

function errorMessage(error) {
  const message = String(error?.message || error || 'Something went wrong. Please try again.');
  if (error?.code === 'PGRST202' || error?.code === '42883' || /Could not find the function.*claudrinth|function.*claudrinth.*does not exist/i.test(message)) return UPGRADE_HELP;
  if (error?.code === '23505') return 'That project address is already taken. Choose another.';
  if (/Failed to fetch|NetworkError|network request|Load failed/i.test(message)) return 'The project service could not be reached. Check your connection and try again.';
  if (/JWT|token.*expired|not authenticated/i.test(message)) return 'Your session expired. Sign in again on Add a Mod, then return here.';
  return message;
}

function showError(message) {
  $('#projects-error-message').textContent = message;
  $('#projects-error').hidden = !message;
}

function applySession(next) {
  const previousId = session?.user?.id;
  session = next;
  const nextId = session?.user?.id;
  $('#projects-auth').hidden = !!session;
  $('#projects-account').hidden = !session;
  if (session) {
    const profile = session.user.user_metadata || {};
    $('#projects-account-name').textContent = profile.user_name || profile.preferred_username || profile.full_name || 'Creator';
  }
  if (previousId !== nextId || !nextId) {
    generation++;
    $('#projects-list').replaceChildren();
    $('#projects-content').hidden = true;
    $('#projects-loading').hidden = true;
    showError('');
  }
  return previousId !== nextId;
}

async function checkAvailability(slug,projectId) {
  if (!SLUG.test(slug)) throw new Error(SLUG_HELP);
  const {data,error} = await backend.client.rpc('claudrinth_slug_available',{p_slug:slug,p_project_id:projectId});
  if (error) throw error;
  if (typeof data !== 'boolean') throw new Error('The service did not confirm whether this address is available. Please try again.');
  return data;
}

function projectCard(row) {
  let currentRow = row;
  let project = communityProject({...row,status:'published'},backend.config);
  const ownerId = session.user.id;
  const article = document.createElement('article');
  article.className = 'panel managed-project';
  const id = `address-${row.id}`;
  article.innerHTML = `<div class="managed-project-heading"><img class="managed-project-icon" src="${e(project.icon)}" alt="" width="62" height="62" loading="lazy"><div class="managed-project-meta"><h3>${e(row.name)}</h3><p>Version ${e(row.version)} · ${row.status === 'hidden' ? 'Taken down by moderation' : 'Published'}</p></div><a class="btn secondary managed-project-view" href="${e(projectHref(project))}">View mod</a></div>
    <form class="managed-project-form"><label for="${e(id)}">Project address</label><div class="address-input-row"><input id="${e(id)}" type="text" name="slug" value="${e(row.slug || '')}" placeholder="my-awesome-mod" required minlength="3" maxlength="40" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="${e(id)}-help ${e(id)}-preview ${e(id)}-feedback"><span class="address-length" aria-hidden="true"></span></div><output class="address-preview" id="${e(id)}-preview" for="${e(id)}"></output><p class="address-help" id="${e(id)}-help">${e(SLUG_HELP)} Previous addresses keep opening this mod after you save a new one.</p><div class="address-actions"><button class="btn secondary" type="button" data-check-address>Check availability</button><button class="btn primary" type="submit">Save address</button></div><p class="address-feedback" id="${e(id)}-feedback" role="status" aria-live="polite"></p></form>`;
  const editor = article.querySelector('form');
  const input = editor.querySelector('input');
  const checkButton = editor.querySelector('[data-check-address]');
  const saveButton = editor.querySelector('[type=submit]');
  const feedback = editor.querySelector('.address-feedback');
  const viewLink = article.querySelector('.managed-project-view');
  let operation = 0;
  let saving = false;
  let contentBusy = false;

  article.querySelector('img').addEventListener('error',event => {
    if (event.target.src !== defaultIcon) event.target.src = defaultIcon;
  });

  function setFeedback(message,state = '') {
    feedback.textContent = message;
    feedback.dataset.state = state;
  }
  function updatePreview() {
    const preview = editor.querySelector('.address-preview');
    const strong = document.createElement('strong');
    strong.textContent = input.value || 'your-project-address';
    preview.replaceChildren(document.createTextNode(addressPrefix),strong);
    editor.querySelector('.address-length').textContent = `${input.value.length}/40`;
  }
  function stillHere(token) {
    return token === operation && article.isConnected && session?.user?.id === ownerId;
  }
  function validate() {
    const valid = SLUG.test(input.value);
    input.setAttribute('aria-invalid',String(!valid));
    if (!valid) { setFeedback(SLUG_HELP,'error'); input.focus(); }
    return valid;
  }
  function setSaving(value) {
    saving = value;
    creatorEditor.setExternalBusy(value);
    input.disabled = value || contentBusy;
    checkButton.disabled = value || contentBusy;
    saveButton.disabled = value || contentBusy;
    saveButton.textContent = value ? 'Saving…' : 'Save address';
    editor.setAttribute('aria-busy',String(value));
    pendingWrites += value ? 1 : -1;
    $('#projects-sign-out').disabled = pendingWrites > 0;
  }

  input.addEventListener('input',() => {
    operation++;
    checkButton.disabled = false;
    checkButton.textContent = 'Check availability';
    input.removeAttribute('aria-invalid');
    setFeedback('');
    updatePreview();
  });

  checkButton.addEventListener('click',async () => {
    if (saving || contentBusy || !validate()) return;
    const slug = input.value;
    const token = ++operation;
    checkButton.disabled = true;
    checkButton.textContent = 'Checking…';
    setFeedback('Checking this address…');
    try {
      const available = await checkAvailability(slug,currentRow.id);
      if (!stillHere(token)) return;
      if (available) setFeedback(slug === currentRow.slug ? 'This is your current project address.' : 'This address is available. Select Save address to use it.','success');
      else { input.setAttribute('aria-invalid','true'); setFeedback('That project address is already taken or reserved. Choose another.','error'); }
    } catch (error) { if (stillHere(token)) setFeedback(errorMessage(error),'error'); }
    finally { if (stillHere(token)) { checkButton.disabled = saving || contentBusy; checkButton.textContent = 'Check availability'; } }
  });

  editor.addEventListener('submit',async event => {
    event.preventDefault();
    if (saving || contentBusy || !session || !validate()) return;
    if (input.value === currentRow.slug) { setFeedback('This is already your project address.','success'); return; }
    const slug = input.value;
    const token = ++operation;
    setSaving(true);
    checkButton.textContent = 'Check availability';
    setFeedback('Checking your account and project address…');
    try {
      const user = await backend.client.auth.getUser();
      if (user.error || user.data?.user?.id !== ownerId) throw new Error('Sign in with the account that uploaded this mod to change its address.');
      if (!await checkAvailability(slug,currentRow.id)) throw new Error('That project address is already taken or reserved. Choose another.');
      if (!stillHere(token)) return;
      const {data,error} = await backend.client.rpc('set_claudrinth_project_slug',{p_project_id:currentRow.id,p_slug:slug});
      if (error) throw error;
      if (!data || data.id !== currentRow.id || data.owner_id !== ownerId || data.slug !== slug || data.status !== 'published') throw new Error('The service did not confirm the saved address. Refresh this page to check before trying again.');
      if (!stillHere(token)) return;
      currentRow = data;
      creatorEditor.updateRow(data);
      project = communityProject(data,backend.config);
      viewLink.href = projectHref(project);
      setFeedback(`Saved. Your mod is now at ${addressPrefix}${data.slug}`,'success');
      notify('Project address updated. Previous links still work.');
    } catch (error) { if (stillHere(token)) setFeedback(errorMessage(error),'error'); }
    finally { setSaving(false); }
  });

  const creatorEditor=mountCreatorEditor(article,row,backend,updated=>{
    currentRow=updated;
    project=communityProject({...updated,status:'published'},backend.config);
    viewLink.href=projectHref(project);
    article.querySelector('.managed-project-meta h3').textContent=updated.name;
    article.querySelector('.managed-project-meta p').textContent=`Version ${updated.version} · ${updated.status === 'hidden' ? 'Taken down' : 'Published'}`;
  },busy=>{
    contentBusy=busy;
    pendingWrites+=busy ? 1 : -1;
    input.disabled=busy || saving;
    checkButton.disabled=busy || saving;
    saveButton.disabled=busy || saving;
    $('#projects-sign-out').disabled=pendingWrites>0;
  });
  updatePreview();
  if (!row.slug) setFeedback('This mod still uses its original link. Choose a short address after the site’s link upgrade.');
  return article;
}

async function loadProjects() {
  if (!backend || !session) return;
  const ownerId = session.user.id;
  const token = ++generation;
  $('#projects-loading').hidden = false;
  $('#projects-retry').disabled = true;
  showError('');
  try {
    const {data,error} = await backend.client.from('claudrinth_projects').select('*').eq('owner_id',ownerId).in('status',['published','hidden']).order('created_at',{ascending:false});
    if (token !== generation || session?.user?.id !== ownerId) return;
    if (error) throw error;
    // Do not infer ownership from a field supplied by a form. The authenticated
    // query is restricted by owner and status, with database policies as the gate.
    if (!Array.isArray(data) || data.some(row => row.owner_id !== ownerId || !['published','hidden'].includes(row.status))) throw new Error('The service returned an unexpected project list. Please try again.');
    $('#projects-list').replaceChildren(...data.map(projectCard));
    $('#projects-count').textContent = `${data.length} ${data.length === 1 ? 'project' : 'projects'}`;
    $('#projects-empty').hidden = data.length !== 0;
    $('#projects-content').hidden = false;
  } catch (error) { if (token === generation) showError(errorMessage(error)); }
  finally {
    if (token === generation) {
      $('#projects-loading').hidden = true;
      $('#projects-retry').disabled = false;
    }
  }
}

$('#projects-sign-out').addEventListener('click',async () => {
  if (!backend || pendingWrites) return;
  $('#projects-sign-out').disabled = true;
  try {
    const {error} = await backend.client.auth.signOut({scope:'local'});
    if (error) throw error;
    applySession(null);
    notify('Signed out on this device.');
  } catch (error) { showError(errorMessage(error)); }
  finally { $('#projects-sign-out').disabled = false; }
});

$('#projects-retry').addEventListener('click',() => {
  if (pendingWrites) return;
  if (backend && session) loadProjects();
  else location.reload();
});

async function initialize() {
  loadContent().then(content => {
    document.querySelectorAll('[data-site-name]').forEach(el => { el.textContent = content.site.name; });
    document.title = `My mods · ${content.site.name}`;
  }).catch(() => { /* Project management remains available if static branding is unavailable. */ });
  try {
    backend = await getBackend();
    if (!backend) { $('#projects-setup').hidden = false; $('#projects-loading').hidden = true; return; }
    const {data,error} = await backend.client.auth.getSession();
    if (error) throw error;
    applySession(data.session);
    if (!subscribed) {
      backend.client.auth.onAuthStateChange((_event,next) => {
        if (applySession(next) && next) setTimeout(() => loadProjects(),0);
      });
      subscribed = true;
    }
    if (session) await loadProjects();
  } catch (error) {
    $('#projects-loading').hidden = true;
    showError(errorMessage(error));
  }
}

initialize();
