// Shared category labels and explicit tag matching. No inferred content classifications.
export const CATEGORIES = Object.freeze([
  {id:'adventure',name:'Adventure',icon:'compass',description:'More to discover',tags:['adventure','adventure and rpg','rpg','mobs','combat','quests']},
  {id:'world-generation',name:'World generation',icon:'landscape',description:'Go somewhere new',tags:['world generation','worldgen','biomes','dimensions','structures','terrain']},
  {id:'technology',name:'Technology',icon:'circuit',description:'Build something clever',tags:['technology','tech','automation','storage','energy','transportation']},
  {id:'magic',name:'Magic',icon:'magic',description:'A little extraordinary',tags:['magic','spells','enchantments','enchanting']},
  {id:'performance',name:'Performance',icon:'bolt',description:'Keep things running',tags:['performance','optimization','optimisation','fps']},
  {id:'utility',name:'Utility',icon:'tools',description:'Make every day easier',tags:['utility','utilities','quality of life','qol','management','game mechanics','decoration','building','food','equipment']},
  {id:'other',name:'Other',icon:'grid',description:'Something unexpected',tags:['other','more mods']}
]);

const normalizeTag = value => String(value).toLowerCase().trim().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
export function categoriesForProject(project) {
  const tags = (project.tags || []).map(normalizeTag);
  const matches = CATEGORIES.filter(c => c.tags.some(tag => tags.includes(tag))).map(c => c.id);
  return matches.length ? matches : ['other'];
}
export const categoryForProject = project => categoriesForProject(project)[0];
