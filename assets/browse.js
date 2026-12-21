import {escapeHTML as e, safeURL} from './shared.js?v=4.0.0';
import {projectHref} from './routes.js?v=4.0.0';
import {CATEGORIES,categoriesForProject,categoryForProject} from './categories.js?v=4.0.0';

const glyphs = {
  compass:'<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5z"/>',
  landscape:'<path d="m2 19 7-12 5 8 3-5 5 9zM5 14h8M16 14h4"/><circle cx="17" cy="5" r="2"/>',
  circuit:'<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 2v5m6-5v5M9 17v5m6-5v5M2 9h5m-5 6h5m10-6h5m-5 6h5"/>',
  magic:'<path d="m4 20 9-9m-7 7-2-2M14 3l1.5 4.5L20 9l-4.5 1.5L14 15l-1.5-4.5L8 9l4.5-1.5zM20 16v4m-2-2h4"/>',
  bolt:'<path d="m14 2-10 12h7l-1 8 10-12h-7z"/>',
  tools:'<path d="m14.5 6.5 3 3M3 21l6-6m5-10a6 6 0 0 0-7 8l-4 4a2.8 2.8 0 0 0 4 4l4-4a6 6 0 0 0 8-7l-4 4-5-5z"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  cube:'<path d="m12 3 9 5v9l-9 5-9-5V8zM3 8l9 5 9-5M12 13v9M7.5 5.5l9 5"/>',
  bookmark:'<path d="M6 3h12v18l-6-4-6 4z"/>',
  sliders:'<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="8" cy="5" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="10" cy="19" r="2"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 22v-3a8 8 0 0 1 16 0v3"/>',
  stack:'<path d="m12 3 10 5-10 5L2 8zm-9 10 9 5 9-5M3 18l9 5 9-5"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>'
};
const icon = (name,className='') => `<svg class="browse-icon ${className}" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${glyphs[name] || glyphs.cube}</svg>`;

export {CATEGORIES,categoriesForProject,categoryForProject} from './categories.js?v=4.0.0';
const plural = (n,singular='mod',multiple=singular+'s') => `${n} ${n === 1 ? singular : multiple}`;
const loadersFor = p => [...new Set((p.loaders?.length ? p.loaders : (p.versions || []).flatMap(v => v.loaders || [])))];
const gamesFor = p => [...new Set((p.gameVersions?.length ? p.gameVersions : (p.versions || []).flatMap(v => v.gameVersions || [])))];
const timestamp = p => new Date(p.updated || p.versions?.[0]?.date || 0).getTime() || 0;

export function filterProjects(projects,{category='',query='',loader='',savedOnly=false,savedIds=new Set(),sort='newest'}={}) {
  const needle = query.trim().toLocaleLowerCase();
  return projects.filter(p => {
    const haystack = [p.name,p.summary,p.author,...(p.tags || [])].join(' ').toLocaleLowerCase();
    return (!category || categoriesForProject(p).includes(category)) && (!needle || haystack.includes(needle)) &&
      (!loader || loadersFor(p).some(l => l.toLocaleLowerCase() === loader.toLocaleLowerCase())) &&
      (!savedOnly || savedIds.has(p.id));
  }).sort((a,b) => sort === 'name' ? a.name.localeCompare(b.name,undefined,{sensitivity:'base'}) || a.id.localeCompare(b.id) : timestamp(b)-timestamp(a) || a.name.localeCompare(b.name));
}

function card(project,index) {
  const category = CATEGORIES.find(c => c.id === categoryForProject(project));
  const latest = project.versions?.[0];
  const loaders = loadersFor(project);
  const games = gamesFor(project);
  const safeIcon = safeURL(project.icon) || 'assets/mod-icon.svg';
  return `<article class="mod-card" style="--card-delay:${Math.min(index,8)*35}ms">
    <div class="mod-card-top"><img class="mod-card-icon" src="${e(safeIcon)}" width="64" height="64" alt="" loading="lazy"><div class="mod-card-badges">${latest?.demo ? '<span class="badge template-badge">Template</span>' : `<span class="mod-category-label">${e(category.name)}</span>`}</div></div>
    <h3><a class="mod-card-link" href="${e(projectHref(project))}">${e(project.name)}</a></h3>
    <p class="mod-card-summary">${e(project.summary)}</p>
    <p class="mod-card-author">${icon('user')}<span>by <strong>${e(project.author || 'Independent creator')}</strong></span></p>
    <div class="mod-card-tags">${loaders.slice(0,3).map(l => `<span class="mod-loader">${e(l)}</span>`).join('')}${loaders.length > 3 ? `<span class="mod-loader">+${loaders.length-3}</span>` : ''}</div>
    <div class="mod-card-bottom"><span>${icon('stack')}${games.length ? e(games.slice(0,2).join(', '))+(games.length>2 ? ` +${games.length-2}` : '') : 'See compatibility'}</span><span>${latest?.version ? `v${e(latest.version)}` : plural(project.versions?.length || 0,'version')}</span></div>
  </article>`;
}

function skeletons() {
  return `<div class="browse-skeletons" aria-hidden="true">${[0,1,2].map(() => '<div class="mod-skeleton"><span class="sk-icon"></span><span class="sk-line sk-title"></span><span class="sk-line"></span><span class="sk-line sk-short"></span><span class="sk-line sk-footer"></span></div>').join('')}</div>`;
}

/** One instance survives category changes and asynchronous catalog updates. */
export function mountBrowse(app,initial) {
  let options = {projects:[],site:{},category:'',communityState:{},savedIds:new Set(),...initial};
  if (!CATEGORIES.some(c=>c.id === options.category)) options.category='';
  let query = '',loader = '',sort = 'newest',savedOnly = false;
  let destroyed = false;
  app.innerHTML = `<div class="container browse-page">
    <section class="browse-hero" aria-labelledby="browse-heading">
      <div class="browse-hero-copy"><p class="eyebrow">A WORLD OF POSSIBILITIES</p><h1 id="browse-heading">Your next world<br><span>starts here.</span></h1><p class="browse-hero-description">Discover new adventures, clever creations and the little things that make Minecraft yours.</p><div class="browse-hero-actions"><button class="btn primary" type="button" data-browse-explore>${icon('compass')}Explore mods</button><a class="browse-creator-link" href="add-mod.html">${icon('plus')}Share your creation</a></div><p class="browse-hero-caption">Independent mods. Endless possibilities.</p></div>
      <div class="browse-scene" aria-hidden="true"><div class="scene-orbit orbit-one"></div><div class="scene-orbit orbit-two"></div><div class="scene-glow"></div><img src="assets/hero-world.svg" width="1200" height="680" alt="" class="browse-world"><div class="scene-label">${icon('cube')}MAKE IT YOURS</div><span class="scene-spark spark-one"></span><span class="scene-spark spark-two"></span><span class="scene-spark spark-three"></span></div>
    </section>
    <section class="browse-categories" aria-labelledby="categories-heading"><div class="browse-section-heading"><div><p class="eyebrow">FIND YOUR WAY TO PLAY</p><h2 id="categories-heading">Explore the categories</h2></div><button type="button" class="browse-all-link" data-category="">View all mods</button></div><div class="category-grid" id="category-grid"></div></section>
    <section class="browse-catalogue" id="browse-catalogue" aria-labelledby="catalogue-heading" tabindex="-1">
      <div class="browse-catalogue-heading"><div><p class="eyebrow">THE MOD LIBRARY</p><h2 id="catalogue-heading">Discover something new</h2></div><button type="button" class="browse-saved-toggle" aria-pressed="false" data-browse-saved>${icon('bookmark')}Saved</button></div>
      <div class="browse-toolbar"><label class="browse-search">${icon('search')}<span class="sr-only">Search mods</span><input type="search" id="browse-search" placeholder="Search mods, creators or tags…" autocomplete="off" maxlength="200"></label><label class="browse-select"><span>Loader</span><select id="browse-loader" aria-label="Filter by mod loader"><option value="">All loaders</option></select></label><label class="browse-select"><span>Sort by</span><select id="browse-sort" aria-label="Sort mods"><option value="newest">Recently updated</option><option value="name">Name A–Z</option></select></label></div>
      <div class="browse-results-meta"><p id="browse-result-count" role="status" aria-live="polite"></p><button type="button" class="browse-reset" data-browse-reset hidden>${icon('close')}Clear filters</button></div>
      <div id="browse-service-status" class="browse-service-status" role="status"></div>
      <div class="mod-grid" id="browse-results"></div><div id="browse-empty"></div><div id="browse-loading"></div>
    </section>
    <aside class="browse-create-card"><div class="browse-create-icon">${icon('cube')}</div><div><p class="eyebrow">FOR THE CREATORS</p><h2>Your idea deserves a place to play.</h2><p>Share a mod you’ve made and help someone build their next favourite world.</p></div><a class="btn primary" href="add-mod.html">${icon('plus')}Add a Mod</a></aside>
  </div>`;
  const el = selector => app.querySelector(selector);

  function updateCategories() {
    const focusCategory = document.activeElement?.dataset?.category;
    el('#category-grid').innerHTML = CATEGORIES.map(c => {
      const count = options.projects.filter(p => categoriesForProject(p).includes(c.id)).length;
      return `<button type="button" class="category-card category-${c.id}${options.category === c.id ? ' is-selected' : ''}" data-category="${c.id}" aria-pressed="${options.category === c.id}" title="${e(c.description)}"><span class="category-icon">${icon(c.icon)}</span><strong>${e(c.id === 'other' ? 'More mods' : c.name)}</strong><span class="category-count">${plural(count)}</span></button>`;
    }).join('');
    if (focusCategory !== undefined) app.querySelector(`[data-category="${CSS.escape(focusCategory)}"]`)?.focus({preventScroll:true});
    const heading = CATEGORIES.find(c => c.id === options.category)?.name;
    el('#catalogue-heading').textContent = heading ? `${heading} mods` : 'Discover something new';
    app.querySelector('.browse-all-link').classList.toggle('is-active',!options.category);
  }

  function updateLoaderOptions() {
    const values = [...new Set(options.projects.flatMap(loadersFor))].sort((a,b)=>a.localeCompare(b));
    if (loader && !values.includes(loader)) loader = '';
    const select = el('#browse-loader');
    select.innerHTML = '<option value="">All loaders</option>'+values.map(value=>`<option value="${e(value)}">${e(value)}</option>`).join('');
    select.value = loader;
  }

  function renderResults() {
    const {communityState:state={},projects} = options;
    const matches = filterProjects(projects,{category:options.category,query,loader,sort,savedOnly,savedIds:options.savedIds || new Set()});
    const active = !!(query || loader || options.category || savedOnly);
    el('#browse-result-count').textContent = `${plural(matches.length)}${active ? ' found' : ' to explore'}`;
    el('[data-browse-reset]').hidden = !active;
    el('#browse-results').innerHTML = matches.map(card).join('');
    el('#browse-service-status').textContent = state.error ? 'Community mods could not be loaded. Your connection may be unavailable; refresh to try again.' : state.loading ? 'Loading community mods…' : state.hasMore ? 'Showing the latest 250 community mods. Older mods are still available through their shared links.' : '';
    el('#browse-service-status').classList.toggle('is-error',!!state.error);
    el('#browse-service-status').hidden = !el('#browse-service-status').textContent;
    el('#browse-loading').innerHTML = state.loading && !matches.length ? skeletons() : '';
    el('#browse-empty').innerHTML = matches.length || state.loading ? '' : `<div class="browse-empty">${icon(savedOnly ? 'bookmark' : 'search')}<h3>${savedOnly ? 'Your next favourite is waiting' : active ? 'Nothing here just yet' : 'The library is ready for its first mod'}</h3><p>${savedOnly ? 'Open a mod and use its save button to add it to this view.' : active ? 'Try another category, loader or search. You might find something unexpected.' : 'Have something you’ve created? Give it a home on Claudrinth.'}</p>${active ? '<button type="button" class="btn secondary" data-browse-reset>Clear filters</button>' : '<a class="btn primary" href="add-mod.html">Add a Mod</a>'}</div>`;
  }

  const onInput = event => {
    if (event.target.id !== 'browse-search') return;
    query = event.target.value;
    renderResults();
  };
  const onChange = event => {
    if (event.target.id === 'browse-loader') loader = event.target.value;
    else if (event.target.id === 'browse-sort') sort = event.target.value;
    else return;
    renderResults();
  };
  const onClick = event => {
    const categoryButton = event.target.closest('[data-category]');
    if (categoryButton) {
      const selected = categoryButton.dataset.category;
      const next = selected === options.category ? '' : selected;
      options.category = next;
      updateCategories();renderResults();
      options.onCategory?.(next);
      el('#browse-catalogue').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'});
      return;
    }
    if (event.target.closest('[data-browse-explore]')) {
      el('#browse-catalogue').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'});
      el('#browse-search').focus({preventScroll:true});
    } else if (event.target.closest('[data-browse-saved]')) {
      savedOnly = !savedOnly;
      el('[data-browse-saved]').setAttribute('aria-pressed',String(savedOnly));
      renderResults();
    } else if (event.target.closest('[data-browse-reset]')) {
      query = '';loader='';savedOnly=false;options.category='';
      el('#browse-search').value='';el('#browse-loader').value='';
      el('[data-browse-saved]').setAttribute('aria-pressed','false');
      updateCategories();renderResults();options.onCategory?.('');
    }
  };
  app.addEventListener('input',onInput);app.addEventListener('change',onChange);app.addEventListener('click',onClick);
  updateCategories();updateLoaderOptions();renderResults();
  return {
    update(next) { if (destroyed) return; options={...options,...next};if (!CATEGORIES.some(c=>c.id === options.category)) options.category='';updateCategories();updateLoaderOptions();renderResults(); },
    destroy() { destroyed=true;app.removeEventListener('input',onInput);app.removeEventListener('change',onChange);app.removeEventListener('click',onClick); }
  };
}
