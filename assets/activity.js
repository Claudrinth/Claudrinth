import {getBackend} from './backend.js?v=5.4.0';
import {escapeHTML as e} from './shared.js?v=5.0.0';
import {projectHref} from './routes.js?v=5.0.0';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const localId = project => project?.id?.startsWith('community-') ? project.id.slice(10) : null;
let backendCache;
const backend = () => backendCache ||= getBackend();
const feedback = error => String(error?.message || error || 'Please try again.');
const plural = (count,word) => `${count} ${word}${count===1?'':'s'}`;
const stars = num => num == null ? 'Not yet rated' : `${Number(num).toFixed(1)} / 5`;
const number = new Intl.NumberFormat('en');

async function stats(project,element) {
  const id=localId(project);
  if (!UUID.test(id||'')) return;
  try {
    const service=await backend(); if (!service) return;
    const {data,error}=await service.client.rpc('get_claudrinth_project_stats',{p_project_id:id});
    if(error) throw error;
    if(!data || !element.isConnected) return;
    const downloads=Number(data.downloads||0), reviews=Number(data.review_count||0);
    element.querySelector('[data-download-count]').textContent=`${number.format(downloads)} download ${downloads===1?'click':'clicks'}`;
    element.querySelector('[data-rating-count]').textContent=`${stars(data.average_rating)} · ${number.format(reviews)} ${reviews===1?'review':'reviews'}`;
    const ratingLink=element.querySelector('.project-rating');
    if(ratingLink) ratingLink.title=Number(data.admin_review_count||0)>0
      ? 'Read all reviews. The community rating uses account reviews; admin-created reviews are labelled.'
      : 'Read community reviews';
    const adjusted=Number(data.download_adjustment||0)!==0;
    element.dataset.adjusted=String(adjusted);
    element.querySelector('[data-adjustment-note]').hidden=!adjusted;
  } catch { /* The mod is still browsable while the stats service is unavailable. */ }
}

export function activitySummary(project) {
  if(!UUID.test(localId(project)||'')) return '';
  // Return individual entries so they wrap alongside the creator, rather than
  // remaining together in a separate stats card or flex group.
  return `<span class="project-meta-item activity-item project-downloads" title="Website download clicks, including guests; not verified completed transfers"><svg class="icon" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4"/></svg><span data-download-count>Downloads: loading…</span><span data-adjustment-note class="count-adjustment" hidden role="note" aria-label="Download count includes a logged moderation correction" title="Download count includes a logged moderation correction"><svg class="icon" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v.1"/></svg></span></span>
    <a class="project-meta-item activity-item project-rating" href="${e(projectHref(project,'reviews'))}" title="Read community reviews"><svg class="icon" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 2.5 3 6.2 6.9 1-5 4.9 1.2 6.9-6.1-3.3-6.1 3.3 1.2-6.9-5-4.9 6.9-1z"/></svg><span data-rating-count>Reviews: loading…</span></a>`;
}

export function refreshProjectStats(project,root=document) {
  const container=root.querySelector('[data-activity-for]');
  if(container && container.dataset.activityFor===project.id) stats(project,container);
}

function downloadToken() {
  // Session-scoped random token reduces double clicks; not a persistent advertising identifier.
  const key='claudrinth.download-session.v1';
  try {
    let value=sessionStorage.getItem(key);
    if(!UUID.test(value||'')) {value=crypto.randomUUID();sessionStorage.setItem(key,value);}
    return value;
  } catch { return crypto.randomUUID(); }
}

export async function countDownloadClick(project) {
  const id=localId(project);
  if(!UUID.test(id||'')) return;
  try {
    const service=await backend();if(!service)return;
    const {error}=await service.client.rpc('record_claudrinth_download',{p_project_id:id,p_client_token:downloadToken()});
    if(error) throw error;
    refreshProjectStats(project);
  }catch(err) {console.warn('Download count unavailable:',feedback(err));}
}

export function reviewsPanel(project) {
  if(!UUID.test(localId(project)||'')) return '<section class="panel"><h2>Reviews</h2><p>Community reviews are available for uploaded mods.</p></section>';
  const adminURL=new URL('../admin.html',import.meta.url);
  adminURL.hash='new-review-'+localId(project);
  return `<section class="panel reviews-panel" data-reviews-for="${e(project.id)}"><div class="reviews-heading"><h2>Reviews</h2><p>Community ratings come from account reviews. Admin-created reviews are labelled.</p></div>
    <p class="small muted" data-reviews-status role="status">Loading reviews…</p><div data-reviews-list class="reviews-list"></div>
    <div class="reviews-admin-tools" data-review-admin hidden><a class="btn secondary" href="${e(adminURL.href)}">Add custom reviews</a><p class="small muted">Create separate entries in Moderation, each with its own display name, rating and reason.</p></div>
    <form data-review-form hidden><h3>Your account review</h3><p class="small muted">You can post one account review per mod.</p><label>Rating <select name="rating" required><option value="5">★★★★★ · 5 stars</option><option value="4">★★★★☆ · 4 stars</option><option value="3">★★★☆☆ · 3 stars</option><option value="2">★★☆☆☆ · 2 stars</option><option value="1">★☆☆☆☆ · 1 star</option></select></label><label>Your review <textarea name="body" minlength="15" maxlength="2000" rows="4" required placeholder="Share what you liked and what could be better (15–2,000 characters)."></textarea></label><button class="btn primary" type="submit">Publish account review</button><p data-review-feedback role="status" class="small"></p></form>
    <p class="small muted" data-review-signin hidden>Sign in with GitHub through <a href="${e(new URL('../add-mod.html',import.meta.url).href)}">Add a Mod</a> to write a review. You can read reviews without an account.</p></section>`;
}

function reviewMarkup(review) {
  const custom=review.review_source==='admin';
  const rating=Math.max(1,Math.min(5,Math.trunc(Number(review.rating)||1)));
  const source=custom
    ? '<span class="review-source" title="Custom display name and review supplied by an administrator"><svg class="icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 5 5-12 12H4v-5L16 3ZM13 6l5 5"/></svg>Admin-created</span>'
    : review.moderator_review ? '<span class="review-source">Moderator review</span>' : '';
  return `<article class="review-card" data-review-source="${custom?'admin':'account'}"><div><strong>${e(review.display_name)}</strong>${source}<span class="review-stars" aria-label="${rating} out of 5 stars">${'★'.repeat(rating)}${'☆'.repeat(5-rating)}</span></div><p>${e(review.body)}</p><time class="small muted" datetime="${e(review.created_at)}">${new Date(review.created_at).toLocaleDateString()}</time></article>`;
}

async function loadPublishedReviews(client,projectId) {
  const fields='id,reviewer_id,display_name,moderator_review,rating,body,created_at';
  const query=withSource=>client.from('claudrinth_reviews')
    .select(fields+(withSource?',review_source':''))
    .eq('project_id',projectId).eq('status','published')
    .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(100);
  let result=await query(true);
  // Keep existing account reviews readable while the administrator installs 006.
  // Without this column the database cannot yet contain custom review records.
  if(result.error && ['42703','PGRST204'].includes(result.error.code) && /review_source/.test(result.error.message||'')) {
    result=await query(false);
  }
  return result;
}

export async function mountReviews(project) {
  const id=localId(project);
  const root=document.querySelector('[data-reviews-for]');
  if(!root || root.dataset.reviewsFor!==project.id || !UUID.test(id||'')) return;
  const status=root.querySelector('[data-reviews-status]');
  const list=root.querySelector('[data-reviews-list]');
  const form=root.querySelector('[data-review-form]');
  const signin=root.querySelector('[data-review-signin]');
  const adminTools=root.querySelector('[data-review-admin]');
  adminTools.hidden=true;
  try {
    const service=await backend();if(!service){status.textContent='Reviews are not connected.';return;}
    const [reviews,auth]=await Promise.all([
      loadPublishedReviews(service.client,id),
      service.client.auth.getSession()
    ]);
    if(reviews.error)throw reviews.error;
    if(!root.isConnected || root.dataset.reviewsFor!==project.id)return;
    const rows=reviews.data||[];
    const customCount=rows.filter(review=>review.review_source==='admin').length;
    status.textContent=rows.length
      ? `${rows.length===100?'Latest 100 reviews':plural(rows.length,'review')}${customCount?` · ${customCount} admin-created`:''}`
      : 'No reviews yet. Be the first to share your experience.';
    list.innerHTML=rows.map(reviewMarkup).join('');
    const user=auth.data?.session?.user;
    form.hidden=!user;signin.hidden=!!user;
    if(user) {
      const mine=rows.find(row=>row.review_source!=='admin' && row.reviewer_id===user.id);
      form.querySelector('[type=submit]').textContent=mine?'Update your account review':'Publish account review';
      if(mine){form.elements.rating.value=String(mine.rating);form.elements.body.value=mine.body;}
      form.onsubmit=async ev=>{
        ev.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;
        try {
          const {error}=await service.client.rpc('save_claudrinth_review',{p_project_id:id,p_rating:Number(form.elements.rating.value),p_body:form.elements.body.value.trim()});
          if(error)throw error;
          await mountReviews(project);refreshProjectStats(project);
        }catch(error){form.querySelector('[data-review-feedback]').textContent=feedback(error);}
        finally{button.disabled=false;}
      };
      // This shortcut opens the separate administrator creation form. Account
      // review writes above retain their existing identity and one-review rule.
      try {
        const admin=await service.client.rpc('is_claudrinth_admin');
        if(root.isConnected && root.dataset.reviewsFor===project.id && !admin.error)
          adminTools.hidden=admin.data!==true;
      }catch { /* Review reading and account review entry remain available. */ }
    }
  }catch(error){status.textContent='Reviews are unavailable. '+feedback(error);}
}
