/* Run before styles and modules. Pin asset URLs before restoring a clean route. */
(() => {
  const script = document.currentScript;
  const root = new URL('../',script.src);
  const base = document.createElement('base');
  base.href = root.href;
  document.head.prepend(base);
  const current = new URL(location.href);
  const route = current.searchParams.get('__claudrinth_route');
  if (!route) return;
  const match = /^project\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\/(description|gallery|changelog|versions|reviews))?$/.exec(route);
  if (!match || match[1].length < 3 || match[1].length > 40) return;
  const destination = new URL(route,root);
  current.searchParams.delete('__claudrinth_route');
  destination.search = current.search;
  destination.hash = current.hash;
  history.replaceState(null,'',destination);
})();
