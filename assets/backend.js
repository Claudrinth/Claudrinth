// Public upload service. Configuration contains only the browser publishable key.
import {validateContent} from './shared.js?v=5.0.0';
import {readRoute,validSlug} from './routes.js?v=5.0.0';

export const MOD_BUCKET = 'claudrinth-mods';
export const ICON_BUCKET = 'claudrinth-icons';
export const MAX_MOD_BYTES = 25 * 1024 * 1024;
export const MAX_ICON_BYTES = 2 * 1024 * 1024;
const BASE = new URL('../',import.meta.url);
let backendPromise;

export function checkBackendConfig(config) {
  if (!config || typeof config !== 'object') throw new Error('The upload configuration is invalid.');
  const supabaseUrl = String(config.supabaseUrl || '').trim().replace(/\/$/,'');
  const publishableKey = String(config.publishableKey || '').trim();
  if (!supabaseUrl && !publishableKey) return null;
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl)) throw new Error('Upload setup needs the Supabase project URL.');
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) throw new Error('Upload setup needs a Supabase publishable key, starting with sb_publishable_.');
  return {supabaseUrl,publishableKey};
}

export async function getBackend() {
  if (!backendPromise) backendPromise = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(),12000);
    let response;
    try { response = await fetch(new URL('backend.json',BASE), {cache:'no-cache',signal:controller.signal}); }
    finally { clearTimeout(timeout); }
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('The upload configuration could not be loaded.');
    const config = checkBackendConfig(await response.json());
    if (!config) return null;
    const {createClient} = await import('./vendor/supabase.js?v=5.0.0');
    const client = createClient(config.supabaseUrl,config.publishableKey,{
      auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:location.pathname.endsWith('/add-mod.html'),storageKey:`claudrinth.auth:${BASE.origin}${BASE.pathname}`},
      global:{headers:{'x-client-info':'claudrinth-web/4'}}
    });
    return {client,config};
  })();
  return backendPromise;
}

export function readableBytes(bytes) {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024*1024) return `${(bytes/1024).toFixed(1)} KiB`;
  return `${(bytes/(1024*1024)).toFixed(2)} MiB`;
}

function publicFileURL(config,bucket,path,fileName) {
  if (!path || typeof path !== 'string' || path.split('/').some(p => !p || p === '.' || p === '..')) throw new Error('Invalid uploaded file path.');
  const url = new URL(`${config.supabaseUrl}/storage/v1/object/public/${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`);
  if (fileName) url.searchParams.set('download',fileName);
  return url.href;
}

export function modFileURL(row,config) {
  return publicFileURL(config,MOD_BUCKET,row.file_path,row.file_name);
}

export function communityProject(row,config) {
  if (!row || row.status !== 'published' || !/^[0-9a-f-]{36}$/i.test(row.id)) throw new Error('Invalid community project.');
  const date = String(row.file_updated_at || row.published_at || row.created_at).slice(0,10);
  const checked = !!row.security_checked_at &&
    (!Object.prototype.hasOwnProperty.call(row,'security_checked_file_path') || row.security_checked_file_path===row.file_path);
  return {
    id:`community-${row.id}`,slug:validSlug(row.slug) ? row.slug : '',name:row.name,summary:row.summary,
    icon:row.icon_path ? publicFileURL(config,ICON_BUCKET,row.icon_path) : 'assets/mod-icon.svg',
    author:row.author,featured:false,tags:row.tags || [],madeWithAI:!!row.made_with_ai,securityCheckedAt:checked ? row.security_checked_at : null,
    gameVersions:row.minecraft_versions,loaders:row.loaders,
    environment:row.environment,license:row.license,updated:date,
    description:{headline:row.name,intro:row.summary,sections:[{title:'About this mod',body:row.description,bullets:[]}]},
    gallery:[],links:[],install:row.install?.length ? row.install : ['Read the project description for installation instructions and required dependencies.','Choose the matching Minecraft version and mod loader.'],
    versions:[{id:`release-${row.id}`,name:`${row.name} ${row.version}`,version:row.version,channel:'release',date,
      gameVersions:row.minecraft_versions,loaders:row.loaders,
      file:publicFileURL(config,MOD_BUCKET,row.file_path,row.file_name),fileName:row.file_name,fileSize:readableBytes(Number(row.file_size)),
      changelog:row.changelog?.length ? row.changelog : ['Initial release.'],downloadMessage:row.download_message || '',demo:false}]
  };
}

function validateCommunityProjects(projects) {
  if (!projects.length) return;
  const errors = validateContent({schemaVersion:1,site:{name:'Community'},projects});
  if (errors.length) throw new Error('A community listing has invalid data. The site owner needs to check the upload service.');
}

async function getPublishedRow(client,id) {
  const one = await client.from('claudrinth_projects').select('*').eq('id',id).eq('status','published').maybeSingle();
  if (one.error) throw new Error('This community mod could not be loaded. Please try again shortly.');
  return one.data || null;
}

// Used for a later navigation to an older mod outside the initial catalogue.
export async function loadCommunityProject(projectId) {
  if (typeof projectId !== 'string' || !/^community-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) return null;
  const backend = await getBackend();
  if (!backend) return null;
  const row = await getPublishedRow(backend.client,projectId.slice('community-'.length).toLowerCase());
  if (!row) return null;
  const project = communityProject(row,backend.config);
  validateCommunityProjects([project]);
  return project;
}

// Resolves current names and retained aliases, including mods outside the feed.
export async function loadCommunityProjectBySlug(slug) {
  if (!validSlug(slug)) return null;
  const backend = await getBackend();
  if (!backend) return null;
  const result = await backend.client.rpc('resolve_claudrinth_project_slug',{p_slug:slug});
  if (result.error) {
    const missing = result.error.code === 'PGRST202' || /schema cache|does not exist/i.test(result.error.message || '');
    throw new Error(missing ? 'The site owner needs to run the project-address update in Supabase.' : 'This community mod could not be loaded. Please try again shortly.');
  }
  if (!result.data) return null;
  const project = communityProject(result.data,backend.config);
  validateCommunityProjects([project]);
  return project;
}

export async function loadCommunityProjects() {
  const backend = await getBackend();
  if (!backend) return {configured:false,projects:[],hasMore:false};
  const {client,config} = backend;
  // Keep the discovery list bounded; a directly linked older project is fetched separately.
  const result = await client.from('claudrinth_projects').select('*').eq('status','published').order('published_at',{ascending:false}).order('id',{ascending:false}).range(0,250);
  if (result.error) throw new Error('Community mods could not be loaded. Please try again shortly.');
  const rows = (result.data || []).slice(0,250);
  const requested = readRoute().projectId;
  if (requested?.startsWith('community-')) {
    const id = requested.slice('community-'.length);
    if (/^[0-9a-f-]{36}$/i.test(id) && !rows.some(row => row.id === id)) {
      const one = await getPublishedRow(client,id);
      if (one) rows.push(one);
    }
  }
  const projects = rows.map(row => communityProject(row,config));
  validateCommunityProjects(projects);
  return {configured:true,projects,hasMore:(result.data || []).length > 250};
}
