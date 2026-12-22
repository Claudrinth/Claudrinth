import {escapeHTML as e, safeURL, loadContent, githubURL, notify} from './shared.js?v=5.0.0';
import {loadCommunityProjects, loadCommunityProject, loadCommunityProjectBySlug} from './backend.js?v=5.0.0';
import {readRoute, projectHref, categoryHash, siteURL} from './routes.js?v=5.0.0';
import {mountBrowse, CATEGORIES} from './browse.js?v=5.0.0';
import {getPreference, setPreference} from './privacy.js?v=5.0.0';
import {activitySummary,reviewsPanel,mountReviews,refreshProjectStats,countDownloadClick} from './activity.js?v=5.3.1';

const icons = {
  download: '<path d="M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.5 6.8-4M8.6 13.5l6.8 4"/>',
  box: '<path d="m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5M12 13v9M7.5 5.5l9 5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  external: '<path d="M14 3h7v7M21 3l-9 9M10 3H3v18h18v-7"/>',
  file: '<path d="M14 2H5v20h14V7zM14 2v6h5M8 13h8M8 17h6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  moon: '<path d="M21 13a9 9 0 0 1-10-10 9 9 0 1 0 10 10Z"/>',
  layers: '<path d="m12 3 10 6-10 6L2 9zm-9 11 9 5 9-5M3 19l9 5 9-5"/>',
  monitor: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>',
  code: '<path d="m8 5-7 7 7 7m8-14 7 7-7 7m-3-17-2 20"/>',
  sparkles: '<path d="m12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6L12 3ZM20 2v4m-2-2h4M4 18v4m-2-2h4"/>',
  shield: '<path d="M12 3 3.5 6.5V12c0 5 8.5 9 8.5 9s8.5-4 8.5-9V6.5L12 3Z"/><path d="m8 12 2.5 2.5L16 9"/>'
};
const icon = name => `<svg class="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? icons.box}</svg>`;
const tabs = ['description','gallery','changelog','versions','reviews'];
const labels = {description:'Description',gallery:'Gallery',changelog:'Changelog',versions:'Versions',reviews:'Reviews'};
const storageKey = `claudrinth.saved.v1:${new URL('../', import.meta.url).pathname}`;
let content;
let currentProject;
let currentTab = 'description';
let communityState = {loading:true,configured:false,hasMore:false,error:''};
let browseView = null;
const pendingProjects = new Map();
const missingProjects = new Set();
const failedProjects = new Map();
const resolvedSlugs = new Map();
const isDemoProject = project => project.versions?.length && project.versions.every(version => version.demo === true);
let saved = readSaved();
const app = document.querySelector('#app');

function readSaved() {
  try { const parsed = JSON.parse(getPreference(storageKey,'[]')); return new Set(Array.isArray(parsed) ? parsed : []); }
  catch { return new Set(); }
}
function saveBookmark() {
  const wasSaved = saved.has(currentProject.id);
  wasSaved ? saved.delete(currentProject.id) : saved.add(currentProject.id);
  const persistent = setPreference(storageKey,JSON.stringify([...saved]));
  const button = document.querySelector('#save-project');
  button.setAttribute('aria-pressed', String(!wasSaved));
  button.setAttribute('aria-label', wasSaved ? 'Save project on this device' : 'Unsave project on this device');
  button.innerHTML = icon(wasSaved ? 'bookmark' : 'check');
  notify(wasSaved ? 'Removed from your saved projects.' : persistent ? 'Project saved on this device.' : 'Saved for this visit. Allow preferences in Cookie settings to keep it on this device.');
}
const pills = (values = [], className = '') => values.map(v => `<span class="tag ${className}">${e(v)}</span>`).join('');
const paragraphs = value => String(value || '').split(/\n\s*\n/).filter(Boolean).map(p => `<p>${e(p).replace(/\n/g,'<br>')}</p>`).join('');
const formatDate = value => {
  if (!value) return 'Not specified';
  const date = new Date(value+'T12:00:00');
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en',{day:'numeric',month:'short',year:'numeric'}).format(date);
};
const projectIcon = project => safeURL(project.icon) || 'assets/mod-icon.svg';
const unique = array => [...new Set(array)];
const projectGames = project => project.gameVersions?.length ? project.gameVersions : unique(project.versions.flatMap(v => v.gameVersions || []));
const projectLoaders = project => project.loaders?.length ? project.loaders : unique(project.versions.flatMap(v => v.loaders || []));
const externalLink = (url, text, className = '') => `<a class="${className}" href="${e(safeURL(url))}" target="_blank" rel="noopener noreferrer">${e(text)}${icon('external')}</a>`;

function setTheme(theme,remember = true) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  const button = document.querySelector('#theme-toggle');
  if (button) {
    button.innerHTML = icon(theme === 'dark' ? 'sun' : 'moon');
    button.setAttribute('aria-label',`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`);
    button.title = button.getAttribute('aria-label');
  }
  if (remember) setPreference('claudrinth.theme',theme);
}

function navigate(href,replace = false) {
  const next = new URL(href,siteURL());
  if (next.origin !== location.origin) return;
  if (next.href !== location.href) history[replace ? 'replaceState' : 'pushState'](null,'',next);
  route();
}

function changeRoute(projectId, tab = 'description') {
  const project = content.projects.find(item => item.id === projectId);
  navigate(projectHref(project || projectId,tab));
}

function closeBrowse() {
  browseView?.destroy();
  browseView = null;
}

function browse(category = '') {
  currentProject = null;
  document.body.dataset.view = 'browse';
  const options = {site:content.site,projects:content.projects.filter(project => !isDemoProject(project)),category,communityState,savedIds:saved,
    onCategory:next => {
      navigate(siteURL(next ? categoryHash(next) : ''));
    }};
  if (browseView) browseView.update(options);
  else browseView = mountBrowse(app,options);
  const name = CATEGORIES.find(item => item.id === category || item.slug === category)?.name;
  document.title = name ? `${name} mods — ${content.site.name}` : `${content.site.name} — Discover Minecraft mods`;
  document.querySelector('meta[name="description"]').content = content.site.description || 'Discover Minecraft mods by category, find your next favourite project, and share your own creations.';
}

function routeMessage(title,message,loading = false) {
  closeBrowse();
  currentProject = null;
  document.body.dataset.view = 'project';
  app.innerHTML = `<div class="container"><section class="panel empty-state route-state"${loading ? ' role="status"' : ''}>${loading ? '<span class="loading-mark" aria-hidden="true"></span>' : ''}<h1>${e(title)}</h1><p>${e(message)}</p>${loading ? '' : '<button class="btn primary" data-action="discover">Browse mods</button>'}</section></div>`;
  document.title = `${title} — ${content.site.name}`;
}

function route() {
  const requested = readRoute();
  if (requested.kind === 'category' && !CATEGORIES.some(category => category.id === requested.category)) {
    routeMessage('Category not found','Choose one of the available categories to explore the library.');
    return;
  }
  if (requested.kind === 'home' || requested.kind === 'category') {
    browse(requested.category || '');
    return;
  }
  if (requested.kind !== 'project') {
    routeMessage('Page not found','This link is incomplete or no longer available. Find a mod in the category browser.');
    return;
  }
  // Old template bookmarks are landing-page links now, never a default demo.
  const demo = content.projects.find(project => isDemoProject(project) &&
    (project.id === requested.projectId || project.id === requested.slug || (project.slug && project.slug === requested.slug)));
  if (demo) { navigate(siteURL(),true); return; }
  const id = requested.projectId;
  const key = requested.slug ? 'slug:'+requested.slug : 'id:'+id;
  const project = content.projects.find(item => requested.slug ?
    item.slug === requested.slug || item.id === resolvedSlugs.get(requested.slug) : item.id === id);
  if (!project) {
    const community = !!requested.slug || id?.startsWith('community-');
    if (community && communityState.loading) {
      routeMessage('Loading your mod…','Checking the community catalogue.',true);
      return;
    }
    if (community && communityState.configured && !missingProjects.has(key) && !failedProjects.has(key)) {
      routeMessage('Loading your mod…','Finding the project behind this link.',true);
      if (!pendingProjects.has(key)) {
        const lookup = requested.slug ? loadCommunityProjectBySlug(requested.slug) : loadCommunityProject(id);
        const pending = lookup.then(found => {
          if (found) {
            const existing = content.projects.findIndex(item => item.id === found.id);
            if (existing < 0) content.projects.push(found);
            else content.projects[existing] = found;
            if (requested.slug) resolvedSlugs.set(requested.slug,found.id);
          } else missingProjects.add(key);
        }).catch(error => failedProjects.set(key,error.message)).finally(() => {
          pendingProjects.delete(key);
          const active = readRoute();
          if (active.slug === requested.slug && active.projectId === id) route();
        });
        pendingProjects.set(key,pending);
      }
      return;
    }
    const unavailable = community && (communityState.error || failedProjects.has(key));
    routeMessage(unavailable ? 'This project is temporarily unavailable' : 'Project not found',
      unavailable ? (failedProjects.get(key) || 'Please refresh and try again shortly.') : 'This project may have been removed, or the link may be incorrect.');
    return;
  }
  const tab = requested.tab;
  const projectChanged = currentProject?.id !== project.id;
  closeBrowse();
  document.body.dataset.view = 'project';
  currentProject = project;
  currentTab = tab;
  if (projectChanged) {
    renderProject(project);
    window.scrollTo({top:0,behavior:'instant'});
  }
  activateTab(tab);
  if(tab === 'reviews') mountReviews(project);
  refreshProjectStats(project);
  const canonical = new URL(projectHref(project,tab));
  if (canonical.pathname !== location.pathname || canonical.hash !== location.hash) history.replaceState(null,'',canonical);
  document.title = `${project.name} — ${content.site.name}`;
  const description = document.querySelector('meta[name="description"]');
  if (description) description.content = [project.summary,content.site.description].filter(Boolean).join(' ');
}

function renderProject(project) {
  const latest = project.versions[0];
  const isSaved = saved.has(project.id);
  app.innerHTML = `<div class="container">
    <div class="breadcrumbs"><button type="button" data-action="discover">Discover mods</button><span aria-hidden="true">/</span><span>${e(project.name)}</span></div>
    <section class="project-hero" aria-labelledby="project-name">
      <img class="project-icon" src="${e(projectIcon(project))}" alt="" width="88" height="88">
      <div class="project-heading project-info"><div class="project-title"><h1 id="project-name">${e(project.name)}</h1></div><p class="project-summary">${e(project.summary)}</p>
        <div class="project-meta-row" data-activity-for="${e(project.id)}" aria-label="Creator, activity and project disclosures">
          <span class="project-meta-item project-author">${icon('user')}<span>${e(project.author)}</span></span>
          ${activitySummary(project)}
          ${project.madeWithAI ? `<span class="project-meta-item project-disclosure ai-disclosure" title="Made with AI: disclosed by the creator">${icon('sparkles')}<span>Made with AI</span></span>` : ''}
          ${project.securityCheckedAt ? `<span class="project-meta-item project-disclosure security-disclosure" title="Manual security check recorded ${e(project.securityCheckedAt.slice(0,10))}; not a safety guarantee">${icon('shield')}<span>Virus checked</span></span>` : ''}
        </div>
        <div class="meta-row project-meta-secondary"><span>${icon('box')}${project.versions.length} ${project.versions.length === 1 ? 'version' : 'versions'}</span><div class="tag-list">${pills(project.tags)}</div>${latest.demo ? '<span class="badge template-badge">Template</span>' : ''}</div>
      </div>
      <div class="project-actions"><button type="button" class="btn primary" data-download="${e(latest.id)}">${icon('download')}${latest.demo ? 'Download demo' : 'Download'}</button><button type="button" id="save-project" class="btn icon-btn" aria-label="${isSaved ? 'Unsave' : 'Save'} project on this device" aria-pressed="${isSaved}">${icon(isSaved ? 'check' : 'bookmark')}</button><button type="button" class="btn icon-btn" data-action="share" aria-label="Share this project">${icon('share')}</button></div>
    </section>
    <div class="content-grid">
      <div class="project-main"><div class="tabs" role="tablist" aria-label="Project information">${tabs.map(tab => `<button type="button" class="tab" id="tab-${tab}" role="tab" aria-controls="panel-${tab}" aria-selected="false" tabindex="-1" data-tab="${tab}">${labels[tab]}${tab === 'versions' ? `<span class="tab-count">${project.versions.length}</span>` : ''}</button>`).join('')}</div>
        <section id="panel-description" role="tabpanel" aria-labelledby="tab-description" class="tab-panel" tabindex="0">${descriptionPanel(project)}</section>
        <section id="panel-gallery" role="tabpanel" aria-labelledby="tab-gallery" class="tab-panel" tabindex="0" hidden>${galleryPanel(project)}</section>
        <section id="panel-changelog" role="tabpanel" aria-labelledby="tab-changelog" class="tab-panel section-stack" tabindex="0" hidden>${changelogPanel(project)}</section>
        <section id="panel-versions" role="tabpanel" aria-labelledby="tab-versions" class="tab-panel" tabindex="0" hidden>${versionsPanel(project)}</section>
        <section id="panel-reviews" role="tabpanel" aria-labelledby="tab-reviews" class="tab-panel" tabindex="0" hidden>${reviewsPanel(project)}</section>
      </div>
      <aside class="sidebar-stack" aria-label="Project details">${sidebar(project)}</aside>
    </div>
  </div>`;
  document.querySelector('#save-project').addEventListener('click',saveBookmark);
  document.querySelectorAll('.filters select').forEach(select => select.addEventListener('change',filterVersions));
}

function descriptionPanel(project) {
  const {headline,intro,sections = []} = project.description;
  return `<article class="panel description-panel">
    <div class="description-hero"><img class="hero-art" src="assets/hero-world.svg" alt="" width="1200" height="540"><div class="hero-copy"><span class="eyebrow">${e(content.site.tagline || 'Made for Minecraft')}</span><h2>${e(headline || project.name)}</h2>${intro ? `<p>${e(intro)}</p>` : ''}</div></div>
    <div class="prose">${sections.map(section => `<section>${section.title ? `<h2>${e(section.title)}</h2>` : ''}${paragraphs(section.body)}${section.bullets?.length ? `<ul class="feature-list">${section.bullets.map(b => `<li>${icon('check')}<span>${e(b)}</span></li>`).join('')}</ul>` : ''}</section>`).join('')}
    <div class="install-callout"><div>${icon('box')}<div><h3>Ready to get started?</h3><p>Find the right version and installation steps.</p></div></div><button type="button" class="btn secondary" data-action="install">How to install</button></div></div>
    </article>${project.versions[0].demo ? '<div class="template-note">Have a creation of your own? <a href="add-mod.html">Add a Mod</a> and share it with the community.</div>' : ''}`;
}

function galleryPanel(project) {
  if (!project.gallery?.length) return '<section class="panel empty-state"><h2>No screenshots yet</h2><p>Screenshots will appear here when the project owner adds them.</p></section>';
  return `<div class="gallery-grid">${project.gallery.map((photo,index) => `<figure class="gallery-card panel"><button type="button" class="gallery-open" data-gallery="${index}" aria-label="View image: ${e(photo.alt || photo.caption || `Screenshot ${index+1}`)}"><img src="${e(safeURL(photo.src))}" alt="${e(photo.alt || '')}" width="800" height="500" loading="lazy"><span class="gallery-expand">View image</span></button><figcaption>${e(photo.caption || '')}</figcaption></figure>`).join('')}</div>`;
}

function changelogPanel(project) {
  return project.versions.map((version,index) => `<article class="panel release-card"><div class="release-head"><div><div class="meta-row"><span class="badge ${e(version.channel)}">${e(version.channel)}</span>${index === 0 ? '<span class="badge">Latest</span>' : ''}${version.demo ? '<span class="badge template-badge">Demo</span>' : ''}</div><h2>${e(version.name)}</h2><time class="muted small" datetime="${e(version.date)}">${e(formatDate(version.date))}</time></div><button type="button" class="btn secondary" data-download="${e(version.id)}">${icon('download')}Download</button></div><ul class="release-notes">${(version.changelog?.length ? version.changelog : ['No release notes provided.']).map(note => `<li>${e(note)}</li>`).join('')}</ul></article>`).join('');
}

function versionsPanel(project) {
  const games = unique(project.versions.flatMap(v => v.gameVersions || []));
  const loaders = unique(project.versions.flatMap(v => v.loaders || []));
  return `<div class="panel versions-toolbar"><h2>Find your version</h2><p class="muted">Match your Minecraft version and mod loader.</p><div class="filters"><label>Minecraft version<select id="filter-game"><option value="">All versions</option>${games.map(g => `<option>${e(g)}</option>`).join('')}</select></label><label>Mod loader<select id="filter-loader"><option value="">All loaders</option>${loaders.map(l => `<option>${e(l)}</option>`).join('')}</select></label><label>Release type<select id="filter-channel"><option value="">All releases</option><option value="release">Release</option><option value="beta">Beta</option><option value="alpha">Alpha</option></select></label></div></div><p class="result-count small muted" id="version-count" role="status">${project.versions.length} ${project.versions.length === 1 ? 'version' : 'versions'}</p><div id="version-list" class="section-stack">${project.versions.map(versionCard).join('')}</div><div class="panel empty-state" id="no-versions" hidden><h3>No matching versions</h3><p>Try another Minecraft version or loader.</p><button type="button" class="btn secondary" data-action="reset-filters">Clear filters</button></div>`;
}

function versionCard(version,index) {
  return `<article class="panel release-card version-row" data-version-id="${e(version.id)}"><div class="release-head"><div><div class="meta-row"><span class="badge ${e(version.channel)}">${e(version.channel)}</span>${index === 0 ? '<span class="badge">Latest</span>' : ''}${version.demo ? '<span class="badge template-badge">Demo</span>' : ''}</div><h3>${e(version.name)}</h3><div class="version-meta"><span>${e(formatDate(version.date))}</span>${version.fileSize ? `<span>${e(version.fileSize)}</span>` : ''}</div></div><button type="button" class="btn secondary" data-download="${e(version.id)}">${icon('download')}Download</button></div><div class="tag-list">${pills(version.gameVersions)}${pills(version.loaders,'loader-tag')}</div><p class="file-name">${icon('file')}${e(version.fileName)}</p></article>`;
}

function sidebar(project) {
  const repository = githubURL(content.site);
  return `<section class="sidebar-card panel"><h2>Compatibility</h2><p class="small muted">Minecraft: Java Edition</p><div class="tag-list">${pills(projectGames(project)) || '<span class="muted">See release details</span>'}</div><h3>Mod loaders</h3><div class="tag-list">${pills(projectLoaders(project),'loader-tag')}</div><h3>Supported environment</h3><p class="environment">${icon('monitor')}${e(project.environment || 'See description')}</p>${project.versions[0].demo ? '<p class="small muted example-note">Example compatibility for this template.</p>' : ''}</section>
    <section class="sidebar-card panel community-card"><img src="assets/favicon.svg" width="32" height="32" alt=""><span class="eyebrow">${e(content.site.name)}</span><h2>${e(content.site.announcement || content.site.tagline || 'Make Minecraft your own.')}</h2><button type="button" class="btn secondary" data-action="discover">Explore projects</button></section>
    ${project.links?.length || repository ? `<section class="sidebar-card panel"><h2>Links</h2><div class="link-list">${(project.links || []).map(link => externalLink(link.url,link.label)).join('')}${repository ? externalLink(repository,'Site repository') : ''}</div></section>` : ''}
    <section class="sidebar-card panel"><h2>Tags</h2><div class="tag-list">${pills(project.tags) || '<span class="small muted">No tags yet</span>'}</div></section>
    <section class="sidebar-card panel"><h2>Creator</h2><div class="creator"><span class="avatar">${e(project.author.trim().charAt(0).toUpperCase())}</span><div><strong>${e(project.author)}</strong><span class="small muted">Project owner</span></div></div></section>
    <section class="sidebar-card panel"><h2>Details</h2><dl class="detail-list"><div><dt>Licence</dt><dd>${e(project.license || 'Not specified')}</dd></div><div><dt>Updated</dt><dd>${e(formatDate(project.updated || project.versions[0].date))}</dd></div><div><dt>Project link</dt><dd>${e(project.slug ? 'project/'+project.slug : 'Community project')}</dd></div></dl></section>`;
}

function activateTab(tab) {
  tabs.forEach(name => {
    const button = document.querySelector(`#tab-${name}`);
    const panel = document.querySelector(`#panel-${name}`);
    if (!button || !panel) return;
    button.setAttribute('aria-selected',String(name === tab));
    button.tabIndex = name === tab ? 0 : -1;
    panel.hidden = name !== tab;
  });
}

function filterVersions() {
  const game = document.querySelector('#filter-game').value;
  const loader = document.querySelector('#filter-loader').value;
  const channel = document.querySelector('#filter-channel').value;
  let count = 0;
  document.querySelectorAll('[data-version-id]').forEach(row => {
    const version = currentProject.versions.find(v => v.id === row.dataset.versionId);
    const match = (!game || version.gameVersions?.includes(game)) && (!loader || version.loaders?.includes(loader)) && (!channel || version.channel === channel);
    row.hidden = !match;
    if (match) count++;
  });
  document.querySelector('#version-count').textContent = `${count} ${count === 1 ? 'version' : 'versions'}`;
  document.querySelector('#no-versions').hidden = count > 0;
}

function showDialog(title, body, actions = '', extraClass = '') {
  const container = document.querySelector('#dialogs');
  container.querySelectorAll('dialog').forEach(dialog => dialog.close());
  container.innerHTML = `<dialog class="modal ${extraClass}" aria-labelledby="dialog-title"><div class="modal-head"><h2 id="dialog-title">${e(title)}</h2><button type="button" class="close-button btn icon-btn" aria-label="Close dialog" data-close>${icon('close')}</button></div><div class="modal-body">${body}</div>${actions ? `<div class="modal-actions">${actions}</div>` : ''}</dialog>`;
  const dialog = container.querySelector('dialog');
  dialog.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click',() => dialog.close()));
  dialog.addEventListener('click',event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close(); } });
  dialog.showModal();
  return dialog;
}

async function openDownload(versionId) {
  const project = currentProject;
  const version = project?.versions.find(v => v.id === versionId);
  if (!version) return;
  const defaults = content.site.download || {};
  const file = safeURL(version.file);
  const url = new URL(file,document.baseURI);
  const external = url.origin !== location.origin;
  const message = version.downloadMessage || defaults.message || 'Choose the matching Minecraft version and loader before installing.';
  const dialog = showDialog(version.downloadTitle || defaults.title || 'Your download is ready',`
    <div class="download-summary"><img src="${e(projectIcon(project))}" width="60" height="60" alt=""><div><h3>${e(version.name)}</h3><p class="small muted">${e(version.fileName)}${version.fileSize ? ' · '+e(version.fileSize) : ''}</p><div class="tag-list">${pills(version.gameVersions)}${pills(version.loaders,'loader-tag')}</div></div></div>
    <div class="download-message prose">${paragraphs(message)}</div>
    ${version.demo ? '<div class="notice"><strong>Template download</strong><p>This ZIP contains a readme, not a playable Minecraft mod.</p></div>' : ''}
    <p class="small muted" id="download-status" role="status">${external ? `File hosted on ${e(url.hostname)}. Your browser may open the download in a new tab.` : 'Checking the download file…'}</p>
    <div class="success-message" id="download-requested" hidden><h3>Download requested</h3><p>If it does not start, <a id="download-direct" href="${e(file)}" download="${e(version.fileName)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ''}>use the direct download link</a>.</p><p class="small muted">Your browser controls download progress and where the file is saved.</p></div>`,
    `<button type="button" class="btn secondary" data-close>Close</button><button type="button" class="btn primary" id="start-download" ${external ? '' : 'disabled'}>${icon('download')}${e(version.downloadButtonLabel || defaults.buttonLabel || 'Download file')}</button>`);
  const start = dialog.querySelector('#start-download');
  const status = dialog.querySelector('#download-status');
  start.addEventListener('click',() => {
    countDownloadClick(project); // count click attempts, including guest visitors; never block the download
    const anchor = document.createElement('a');
    anchor.href = file;
    anchor.download = version.fileName;
    if (external) { anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; }
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    dialog.querySelector('#download-requested').hidden = false;
    status.hidden = true;
    start.innerHTML = `${icon('download')}Download again`;
  });
  if (!external) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(),12000);
    dialog.addEventListener('close',() => controller.abort(),{once:true});
    try {
      const response = await fetch(url,{method:'HEAD',cache:'no-cache',signal:controller.signal});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // HTML usually means a host returned a fallback/404 document in place of the mod.
      if (/text\/html/i.test(response.headers.get('content-type') || '')) throw new Error('The path returned a web page instead of a file');
      status.textContent = 'File available. Ready when you are.';
      start.disabled = false;
    } catch (error) {
      if (dialog.open) {
        status.classList.add('error-text');
        status.textContent = `This file is unavailable. ${error.name === 'AbortError' ? 'The check timed out; close this dialog and try again.' : 'The project owner needs to check the uploaded file and download path.'}`;
      }
    } finally { clearTimeout(timeout); }
  }
}

function openInstall() {
  if (!currentProject) {
    showDialog('Get started with Minecraft mods','<p>Choose a mod from the category browser, then check its supported Minecraft version, loader and installation instructions.</p><ol class="install-steps"><li>Use the Minecraft version listed on the project page.</li><li>Install the mod loader the project requires, such as Fabric, Forge or NeoForge.</li><li>Download the compatible release and follow the creator’s instructions. Check for required dependencies before starting the game.</li></ol>','<button type="button" class="btn primary" data-close>Got it</button>');
    return;
  }
  const project = currentProject;
  showDialog(`Installing ${project.name}`,`${project.versions[0].demo ? '<div class="notice"><strong>This project is a template.</strong><p>The demo ZIP is only a download test. It cannot be installed in Minecraft.</p></div>' : ''}<ol class="install-steps">${(project.install?.length ? project.install : ['Check the project description for installation instructions.','Choose a compatible file in the Versions tab.']).map(step => `<li>${e(step)}</li>`).join('')}</ol>`, '<button type="button" class="btn secondary" data-close>Close</button><button type="button" class="btn primary" id="see-versions">View versions</button>');
  document.querySelector('#see-versions').addEventListener('click',() => { document.querySelector('dialog[open]').close(); changeRoute(project.id,'versions'); document.querySelector('#tab-versions')?.focus(); });
}

function openGallery(index) {
  const photo = currentProject?.gallery?.[index];
  if (!photo) return;
  showDialog(photo.caption || 'Project screenshot',`<img class="lightbox-image" src="${e(safeURL(photo.src))}" alt="${e(photo.alt || '')}">`,'','lightbox');
}

function openDiscover() {
  if (!content) return;
  const wasProject = !!currentProject;
  navigate(siteURL());
  if (wasProject) window.scrollTo({top:0,behavior:'instant'});
}

async function shareProject() {
  const url = new URL(projectHref(currentProject,currentTab));
  try { await navigator.clipboard.writeText(url.href); notify('Project link copied.'); }
  catch {
    const dialog = showDialog('Share this project',`<label for="share-url">Copy this link</label><input class="search-input" id="share-url" type="text" readonly value="${e(url.href)}">`,'<button type="button" class="btn secondary" data-close>Done</button>');
    const input = dialog.querySelector('#share-url');
    input.focus(); input.select();
  }
}

document.addEventListener('click',event => {
  const target = event.target.closest('button');
  if (!target) return;
  if (target.dataset.tab && currentProject) changeRoute(currentProject.id,target.dataset.tab);
  else if (target.dataset.download) openDownload(target.dataset.download);
  else if (target.dataset.gallery !== undefined) openGallery(Number(target.dataset.gallery));
  else if (target.dataset.action === 'discover') openDiscover();
  else if (target.dataset.action === 'install') openInstall();
  else if (target.dataset.action === 'share' && currentProject) shareProject();
  else if (target.dataset.action === 'reset-filters') { document.querySelectorAll('.filters select').forEach(select => { select.value = ''; }); filterVersions(); }
});
// Preserve normal browser behavior for new tabs, downloads and external links.
document.addEventListener('click',event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !content) return;
  const link = event.target.closest('a[href]');
  if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return;
  const destination = new URL(link.href,siteURL());
  if (destination.origin !== location.origin || destination.search) return;
  const requested = readRoute(destination.href);
  if (!['home','category','project'].includes(requested.kind)) return;
  event.preventDefault();
  navigate(destination.href);
});
document.addEventListener('keydown',event => {
  if (event.target.getAttribute('role') !== 'tab' || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
  event.preventDefault();
  let index = tabs.indexOf(event.target.dataset.tab);
  if (event.key === 'ArrowRight') index = (index+1)%tabs.length;
  if (event.key === 'ArrowLeft') index = (index+tabs.length-1)%tabs.length;
  if (event.key === 'Home') index = 0;
  if (event.key === 'End') index = tabs.length-1;
  changeRoute(currentProject.id,tabs[index]);
  document.querySelector(`#tab-${tabs[index]}`).focus();
});
window.addEventListener('hashchange',() => { if (content && location.hash !== '#app') route(); });
window.addEventListener('popstate',() => { if (content) route(); });
window.addEventListener('claudrinth:consentchange',() => {
  saved = readSaved();
  setTheme(getPreference('claudrinth.theme') === 'light' ? 'light' : 'dark',false);
  if (!content) return;
  if (currentProject) renderProject(currentProject);
  route();
});
document.querySelector('#discover-button')?.addEventListener('click',openDiscover);
document.querySelector('#install-button')?.addEventListener('click',openInstall);
document.querySelector('#theme-toggle')?.addEventListener('click',() => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'));
document.querySelector('.skip-link')?.addEventListener('click',event => {
  event.preventDefault();
  app.focus();
  app.scrollIntoView({block:'start'});
});

setTheme(getPreference('claudrinth.theme') === 'light' ? 'light' : 'dark',false);
try {
  content = await loadContent();
  document.querySelectorAll('[data-site-name]').forEach(node => { node.textContent = content.site.name; });
  document.querySelectorAll('[data-site-tagline]').forEach(node => { node.textContent = content.site.tagline || ''; });
  document.querySelector('a.brand')?.setAttribute('aria-label',`${content.site.name} home`);
  route();
  loadCommunityProjects().then(result => {
    communityState = {...result,loading:false,error:''};
    for (const project of result.projects) if (!content.projects.some(existing => existing.id === project.id)) content.projects.push(project);
    route();
    document.dispatchEvent(new Event('catalogloaded'));
  }).catch(() => {
    communityState = {loading:false,configured:true,hasMore:false,error:'unavailable'};
    route();
    document.dispatchEvent(new Event('catalogloaded'));
  });
} catch (error) {
  app.innerHTML = `<div class="container"><section class="panel empty-state config-error"><h1>The site could not load its content</h1><p>Please try again later. The site owner may need to check the content file in GitHub.</p><pre>${e(error.message)}</pre><a class="btn primary" href="./">Reload page</a></section></div>`;
}
