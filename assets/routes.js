/* Short, reversible project links. UUIDs are encoded, never truncated. */
const TABS = new Set(['description','gallery','changelog','versions']);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMMUNITY_PREFIX = 'community-';

function encodeUUID(uuid) {
  const hex = uuid.replaceAll('-','');
  const bytes = hex.match(/../g).map(pair => String.fromCharCode(parseInt(pair,16))).join('');
  return btoa(bytes).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
}

function decodeUUID(token) {
  if (!/^[A-Za-z0-9_-]{22}$/.test(token)) return null;
  try {
    const bytes = atob(token.replaceAll('-','+').replaceAll('_','/')+'==');
    if (bytes.length !== 16) return null;
    const hex = [...bytes].map(char => char.charCodeAt(0).toString(16).padStart(2,'0')).join('');
    const uuid = `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
    // Reject noncanonical padding bits instead of allowing several links per ID.
    return encodeUUID(uuid) === token ? uuid : null;
  } catch { return null; }
}

function normalizeProjectId(value) {
  if (typeof value !== 'string') return null;
  if (value.startsWith(COMMUNITY_PREFIX) && UUID.test(value.slice(COMMUNITY_PREFIX.length))) return value.toLowerCase();
  return SLUG.test(value) ? value : null;
}

export function projectHash(projectId,tab = 'description') {
  const id = normalizeProjectId(projectId);
  if (!id) throw new Error('Invalid project ID for link.');
  const uuid = id.startsWith(COMMUNITY_PREFIX) ? id.slice(COMMUNITY_PREFIX.length) : '';
  const token = UUID.test(uuid) ? '~'+encodeUUID(uuid) : id;
  const activeTab = TABS.has(tab) ? tab : 'description';
  return `#m/${token}${activeTab === 'description' ? '' : '/'+activeTab}`;
}

// Relative to the site's root/index or root-level add-mod page; preserves a
// GitHub Pages repository subpath and removes index.html from shared links.
export function projectHref(projectId,tab = 'description') {
  return './'+projectHash(projectId,tab);
}

export function categoryHash(category) {
  if (!SLUG.test(category || '')) throw new Error('Invalid category for link.');
  return '#c/'+category;
}

export function parseRoute(hash = '') {
  if (typeof hash !== 'string') return {kind:'not-found'};
  let value = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!value || ['/', 'home', 'app'].includes(value)) return {kind:'home'};
  if (value.startsWith('project=') || value.startsWith('tab=')) {
    const params = new URLSearchParams(value);
    const projectId = normalizeProjectId(params.get('project'));
    if (!projectId) return {kind:'not-found'};
    const tab = TABS.has(params.get('tab')) ? params.get('tab') : 'description';
    return {kind:'project',projectId,tab,legacy:true};
  }
  if (value.startsWith('/')) value = value.slice(1);
  const parts = value.split('/');
  try { for (let i = 0; i < parts.length; i++) parts[i] = decodeURIComponent(parts[i]); }
  catch { return {kind:'not-found'}; }
  if (parts[0] === 'c' && parts.length === 2 && SLUG.test(parts[1])) return {kind:'category',category:parts[1]};
  if (parts[0] !== 'm' || parts.length < 2 || parts.length > 3) return {kind:'not-found'};
  const token = parts[1];
  let projectId;
  if (token.startsWith('~')) {
    const uuid = decodeUUID(token.slice(1));
    projectId = uuid ? COMMUNITY_PREFIX+uuid : null;
  } else projectId = normalizeProjectId(token);
  const tab = parts[2] || 'description';
  if (!projectId || !TABS.has(tab)) return {kind:'not-found'};
  return {kind:'project',projectId,tab,legacy:false};
}
