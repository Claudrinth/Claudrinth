import {getBackend} from './backend.js?v=5.0.0';
import {escapeHTML as e} from './shared.js?v=5.0.0';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const localId = project => project?.id?.startsWith('community-') ? project.id.slice(10) : null;
let backendCache;
const backend = () => backendCache ||= getBackend();
const feedback = error => String(error?.message || error || 'Please try again.');
const plural = (count,word) => `${count} ${word}${count===1?'':'s'}`;
const stars = num => num == null ? 'Not yet rated' : `${Number(num).toFixed(1)} / 5`;

async function stats(project,element) {
  const id=localId(project);
  if (!UUID.test(id||'')) return;
  try {
    const service=await backend(); if (!service) return;
    const {data,error}=await service.client.rpc('get_claudrinth_project_stats',{p_project_id:id});
    if(error) throw error;
    if(!data || !element.isConnected) return;
    element.querySelector('[data-download-count]').textContent=plural(Number(data.downloads||0),'download click');
    element.querySelector('[data-rating-count]').textContent=`${stars(data.average_rating)} · ${plural(Number(data.review_count||0),'review')}`;
    element.dataset.adjusted=Number(data.download_adjustment)!==0 ? 'true':'false';
    element.querySelector('[data-adjustment-note]').hidden=Number(data.download_adjustment)===0;
  } catch { /* The mod is still browsable while the stats service is unavailable. */ }
}

export function activitySummary(project) {
  if(!UUID.test(localId(project)||'')) return '';
  return `<div class="activity-summary" data-activity-for="${e(project.id)}" aria-label="Project activity">
    <span class="activity-item" title="Website download clicks, including guests; not verified completed transfers"><svg class="icon" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4"/></svg><span data-download-count>Downloads: loading…</span></span>
    <span class="activity-item" title="Average community rating and published review count"><svg class="icon" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m12 2.5 3 6.2 6.9 1-5 4.9 1.2 6.9-6.1-3.3-6.1 3.3 1.2-6.9-5-4.9 6.9-1z"/></svg><span data-rating-count>Reviews: loading…</span></span>
    <small data-adjustment-note hidden title="The displayed click count includes a logged moderation correction">Adjusted count</small>
  </div>`;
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
  return `<section class="panel reviews-panel" data-reviews-for="${e(project.id)}"><div class="reviews-heading"><h2>Community reviews</h2><p>Each signed-in account can post or update one review. Moderator reviews are labelled.</p></div>
    <p class="small muted" data-reviews-status role="status">Loading reviews…</p><div data-reviews-list class="reviews-list"></div>
    <form data-review-form hidden><h3>Rate this mod</h3><label>Rating <select name="rating" required><option value="5">★★★★★ · 5 stars</option><option value="4">★★★★☆ · 4 stars</option><option value="3">★★★☆☆ · 3 stars</option><option value="2">★★☆☆☆ · 2 stars</option><option value="1">★☆☆☆☆ · 1 star</option></select></label><label>Your review <textarea name="body" minlength="15" maxlength="2000" rows="4" required placeholder="Share what you liked and what could be better (15–2,000 characters)."></textarea></label><button class="btn primary" type="submit">Publish review</button><p data-review-feedback role="status" class="small"></p></form>
    <p class="small muted" data-review-signin hidden>Sign in with GitHub through <a href="${e(new URL('../add-mod.html',import.meta.url).href)}">Add a Mod</a> to write a review. You can read reviews without an account.</p></section>`;
}

export async function mountReviews(project) {
  const id=localId(project);
  const root=document.querySelector('[data-reviews-for]');
  if(!root || root.dataset.reviewsFor!==project.id || !UUID.test(id||'')) return;
  const status=root.querySelector('[data-reviews-status]');
  const list=root.querySelector('[data-reviews-list]');
  const form=root.querySelector('[data-review-form]');
  const signin=root.querySelector('[data-review-signin]');
  try {
    const service=await backend();if(!service){status.textContent='Reviews are not connected.';return;}
    const [reviews,auth]=await Promise.all([
      service.client.from('claudrinth_reviews').select('id,reviewer_id,display_name,moderator_review,rating,body,created_at').eq('project_id',id).eq('status','published').order('created_at',{ascending:false}).limit(100),
      service.client.auth.getSession()
    ]);
    if(reviews.error)throw reviews.error;
    if(!root.isConnected || root.dataset.reviewsFor!==project.id)return;
    const rows=reviews.data||[];
    status.textContent=rows.length?`${plural(rows.length,'review')} · community ratings`:'No reviews yet. Be the first to share your experience.';
    list.innerHTML=rows.map(r=>`<article class="review-card"><div><strong>${e(r.display_name)}</strong>${r.moderator_review?'<span class="badge moderation-badge">Moderator review</span>':''}<span class="review-stars" aria-label="${r.rating} out of 5 stars">${'★'.repeat(r.rating)}${'☆'.repeat(5-r.rating)}</span></div><p>${e(r.body)}</p><time class="small muted" datetime="${e(r.created_at)}">${new Date(r.created_at).toLocaleDateString()}</time></article>`).join('');
    const user=auth.data?.session?.user;
    form.hidden=!user;signin.hidden=!!user;
    if(user) {
      const mine=rows.find(row=>row.reviewer_id===user.id);
      if(mine){form.elements.rating.value=String(mine.rating);form.elements.body.value=mine.body;form.querySelector('[type=submit]').textContent='Update your review';}
      form.onsubmit=async ev=>{
        ev.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;
        try {
          const {error}=await service.client.rpc('save_claudrinth_review',{p_project_id:id,p_rating:Number(form.elements.rating.value),p_body:form.elements.body.value.trim()});
          if(error)throw error;
          await mountReviews(project);refreshProjectStats(project);
        }catch(error){form.querySelector('[data-review-feedback]').textContent=feedback(error);}
        finally{button.disabled=false;}
      };
    }
  }catch(error){status.textContent='Reviews are unavailable. '+feedback(error);}
}
