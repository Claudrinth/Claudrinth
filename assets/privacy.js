/* Claudrinth browser-storage choices. Sign-in storage is never removed here. */
import {notify} from './shared.js?v=5.0.0';

const BASE = new URL('../',import.meta.url);
const CONSENT_KEY = `claudrinth.consent.v1:${BASE.pathname}`;
const THEME_KEY = `claudrinth.theme.v2:${BASE.pathname}`;
const SAVED_KEY = `claudrinth.saved.v1:${BASE.pathname}`;
const MAX_AGE = 180 * 24 * 60 * 60 * 1000;
const memory = new Map();
let consent = readConsent();
let banner;
let settings;
let returnFocus;

const preferenceKey = key => key === 'claudrinth.theme' ? THEME_KEY : key === SAVED_KEY ? SAVED_KEY : null;
function readStorage(key) { try { return localStorage.getItem(key); } catch { return null; } }
function writeStorage(key,value) { try { localStorage.setItem(key,value); return true; } catch { return false; } }
function removeStorage(key) { try { localStorage.removeItem(key); } catch { /* Storage may be unavailable. */ } }

function clearOptionalStorage() {
  removeStorage(THEME_KEY);
  removeStorage(SAVED_KEY);
  // The old unscoped theme key may belong to another website on this origin.
  // It is ignored without permission and never removed by this site's choice.
}

function readConsent() {
  try {
    const value = JSON.parse(localStorage.getItem(CONSENT_KEY) || 'null');
    if (value?.version === 1 && typeof value.preferences === 'boolean' &&
        Number.isFinite(value.expiresAt) && value.expiresAt > Date.now() &&
        value.expiresAt <= Date.now() + MAX_AGE + 60000) return value;
  } catch { /* No stored choice, invalid data, or browser storage is disabled. */ }
  return null;
}

export function preferencesAllowed() {
  if (consent && consent.expiresAt <= Date.now()) {
    consent = null;
    removeStorage(CONSENT_KEY);
    clearOptionalStorage();
    if (banner) banner.hidden = false;
  }
  return consent?.preferences === true;
}

/** Read one optional preference. No optional storage is read before consent. */
export function getPreference(key,fallback = null) {
  const physicalKey = preferenceKey(key);
  if (!physicalKey) return fallback;
  if (memory.has(key)) return memory.get(key);
  if (!preferencesAllowed()) return fallback;
  let value = readStorage(physicalKey);
  // Read the v2 website's theme only after opt-in, then move to this site path.
  if (value === null && key === 'claudrinth.theme') {
    const legacy = readStorage('claudrinth.theme');
    if (legacy === 'light' || legacy === 'dark') {
      value = legacy;
      writeStorage(THEME_KEY,value);
    }
  }
  if (value !== null) memory.set(key,value);
  return value === null ? fallback : value;
}

/** Keep changes for this page visit; persist only after preference consent. */
export function setPreference(key,value) {
  const physicalKey = preferenceKey(key);
  if (!physicalKey) return false;
  const text = String(value);
  memory.set(key,text);
  return preferencesAllowed() ? writeStorage(physicalKey,text) : false;
}

function applyTheme() {
  const theme = getPreference('claudrinth.theme','dark') === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
}

function announceChange() {
  window.dispatchEvent(new CustomEvent('claudrinth:consentchange',{detail:{preferences:preferencesAllowed()}}));
}

function saveChoice(preferences) {
  const dismissedBanner = banner?.contains(document.activeElement) && !settings?.open;
  consent = {version:1,preferences:preferences === true,expiresAt:Date.now() + MAX_AGE};
  const stored = writeStorage(CONSENT_KEY,JSON.stringify(consent));
  if (consent.preferences) {
    for (const [key,value] of memory) writeStorage(preferenceKey(key),value);
  } else clearOptionalStorage();
  if (banner) banner.hidden = true;
  if (settings?.open) settings.close();
  if (dismissedBanner) document.querySelector('main')?.focus({preventScroll:true});
  applyTheme();
  announceChange();
  notify(stored ? 'Cookie preferences saved. You can change them in the footer.' : 'Your choice applies to this visit. Browser storage is unavailable.');
}

export function openCookieSettings() {
  if (!settings || settings.open) return;
  returnFocus = document.activeElement;
  settings.querySelector('#cookie-preferences').checked = preferencesAllowed();
  settings.showModal();
  settings.querySelector('#cookie-settings-title').focus();
}

function initializePrivacy() {
  if (document.querySelector('#cookie-controls')) return;
  if (consent && !consent.preferences) clearOptionalStorage();
  applyTheme();
  const host = document.createElement('div');
  host.id = 'cookie-controls';
  host.innerHTML = `<section class="cookie-banner" aria-labelledby="cookie-banner-title" hidden>
    <div class="cookie-banner-top"><span class="cookie-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-9-9 4 4 0 0 0 4 4 4 4 0 0 0 5 5Z"/><path d="M8 9h.01M7 15h.01M13 15h.01M12 11h.01" stroke-width="3"/></svg></span><div><span class="cookie-eyebrow">COOKIES & STORAGE</span><h2 id="cookie-banner-title">Your choice. Your experience.</h2></div></div>
    <p>Essential storage keeps sign-in working. Accept optional storage to remember your theme and saved mods on this device.</p>
    <p class="cookie-no-trackers">No advertising or analytics trackers are included.</p>
    <div class="cookie-banner-actions"><button type="button" class="btn secondary" data-cookie-essential>Essential only</button><button type="button" class="btn primary" data-cookie-accept>Accept cookies</button></div>
    <div class="cookie-banner-links"><button type="button" class="cookie-text-button" data-cookie-settings>Settings</button><a href="${new URL('privacy.html',BASE).href}">Privacy & cookies</a></div>
  </section>
  <dialog class="cookie-settings-dialog" aria-labelledby="cookie-settings-title" aria-describedby="cookie-settings-intro">
    <div class="cookie-dialog-head"><h2 id="cookie-settings-title" tabindex="-1">Cookie settings</h2><button type="button" class="cookie-close" aria-label="Close cookie settings"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6"/></svg></button></div>
    <p id="cookie-settings-intro">Choose what this site remembers in your browser. These controls cover local storage as well as cookies.</p>
    <section class="cookie-choice"><div class="cookie-choice-heading"><h3>Essential</h3><span class="cookie-always">Always on</span></div><p>Stores your sign-in session when you log in, and remembers this choice for up to 180 days. Required for account and upload features.</p></section>
    <section class="cookie-choice"><label class="cookie-preference-label" for="cookie-preferences"><span><strong>Preferences</strong><span>Remember your theme and saved mods on this device.</span></span><input type="checkbox" id="cookie-preferences"></label><p>You can still switch themes and save mods for the current page visit when this is off.</p></section>
    <p class="cookie-dialog-note">No advertising or third-party analytics trackers. The site records download clicks, including from guests. <a href="${new URL('privacy.html',BASE).href}">Read about privacy and storage.</a></p>
    <div class="cookie-dialog-actions"><button type="button" class="btn secondary" data-cookie-essential>Essential only</button><button type="button" class="btn primary" data-cookie-save>Save preferences</button></div>
  </dialog>`;
  document.body.append(host);
  banner = host.querySelector('.cookie-banner');
  settings = host.querySelector('dialog');
  banner.hidden = consent !== null;
  host.querySelectorAll('[data-cookie-accept]').forEach(button => button.addEventListener('click',() => saveChoice(true)));
  host.querySelectorAll('[data-cookie-essential]').forEach(button => button.addEventListener('click',() => saveChoice(false)));
  host.querySelector('[data-cookie-save]').addEventListener('click',() => saveChoice(settings.querySelector('#cookie-preferences').checked));
  settings.querySelector('.cookie-close').addEventListener('click',() => settings.close());
  settings.addEventListener('close',() => {
    const target = returnFocus?.isConnected && !returnFocus.closest('[hidden]') ? returnFocus : document.querySelector('footer [data-cookie-settings]');
    target?.focus({preventScroll:true});
  });
  document.addEventListener('click',event => {
    if (event.target.closest('[data-cookie-settings]')) { event.preventDefault(); openCookieSettings(); }
  });
  window.addEventListener('storage',event => {
    if (event.key !== CONSENT_KEY) return;
    consent = readConsent();
    if (!consent?.preferences) clearOptionalStorage();
    banner.hidden = consent !== null;
    if (settings.open) settings.querySelector('#cookie-preferences').checked = preferencesAllowed();
    applyTheme();
    announceChange();
  });
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',initializePrivacy,{once:true});
else initializePrivacy();
