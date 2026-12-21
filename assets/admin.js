import {getBackend} from './backend.js?v=5.0.0';
import {escapeHTML as e} from './shared.js?v=5.0.0';
import {mountCreatorEditor} from './creator-edit.js?v=5.0.0';
import {projectHref} from './routes.js?v=5.0.0';

const $=q=>document.querySelector(q);
let service;
const displayError=error=>String(error?.message||error||'Request failed.');
const setStatus=message=>{$('#admin-status').textContent=message;};

async function loadHistory() {
  const {data,error}=await service.client.rpc('admin_claudrinth_log');
  if(error)throw error;
  $('#admin-history').innerHTML=(data||[]).map(r=>`<div class="admin-log-row"><time>${new Date(r.created_at).toLocaleString()}</time> <strong>${e(r.action)}</strong><span>${e(r.project_id||r.review_id||'')}</span><pre>${e(JSON.stringify(r.details||{}))}</pre></div>`).join('') || '<p class="muted">No moderation actions yet.</p>';
}

function makeButton(label,action,extra='') {
  const b=document.createElement('button');b.type='button';b.className='btn secondary';b.textContent=label;b.dataset.action=action;if(extra)b.dataset.value=extra;return b;
}

async function showReviews(row,root) {
  const area=root.querySelector('[data-admin-reviews]');
  area.innerHTML='<p class="muted">Loading reviews…</p>';
  const {data,error}=await service.client.rpc('admin_claudrinth_reviews',{p_project_id:row.id});
  if(error){area.textContent=displayError(error);return;}
  area.replaceChildren();
  for(const review of data||[]) {
    const card=document.createElement('article');card.className='admin-review';
    card.innerHTML=`<strong>${e(review.display_name)}</strong> ${review.moderator_review?'<span class="badge">Moderator review</span>':''}<span class="muted">${review.rating}★ · ${e(review.status)}</span><p>${e(review.body)}</p>`;
    const toggle=makeButton(review.status==='published'?'Hide review':'Restore review','review');
    toggle.addEventListener('click',async()=>{
      const reason=prompt('Moderation reason (8–500 characters):');if(reason===null)return;
      toggle.disabled=true;
      const {error}=await service.client.rpc('moderate_claudrinth_review',{p_review_id:review.id,p_hide:review.status==='published',p_reason:reason});
      if(error)alert(displayError(error));else {await showReviews(row,root);await loadHistory();}
      toggle.disabled=false;
    });card.append(toggle);area.append(card);
  }
  if(!data?.length)area.textContent='No reviews for this project.';
}

function modCard(row) {
  const root=document.createElement('article');root.className='panel managed-project admin-mod-card';
  root.innerHTML=`<h2>${e(row.name)}</h2><p class="muted">${e(row.status)} · ${e(row.slug||row.id)} · ${e(row.author)}</p><p>${e(row.summary)}</p><p>Creator marked Made with AI: <strong>${row.made_with_ai?'Yes':'No'}</strong>. Security check: <strong>${row.security_checked_at?new Date(row.security_checked_at).toLocaleDateString():'Not recorded'}</strong></p><p><a href="${e(projectHref({id:'community-'+row.id,slug:row.slug}))}" target="_blank" rel="noopener noreferrer">Open public project</a></p><p class="small muted" data-admin-counts>Loading public counters…</p><div class="admin-actions" data-moderation-actions></div><p class="small" role="status" data-action-status></p><details class="admin-review-wrap"><summary>Moderate reviews</summary><div data-admin-reviews></div></details>`;
  if(row.status==='published')service.client.rpc('get_claudrinth_project_stats',{p_project_id:row.id}).then(({data})=>{
    if(data && root.isConnected) root.querySelector('[data-admin-counts]').textContent=`${data.downloads||0} download clicks (${data.download_adjustment||0} audited correction), ${data.review_count||0} reviews, ${data.average_rating==null?'not rated':Number(data.average_rating).toFixed(1)+' / 5 stars'}.`;
  }); else root.querySelector('[data-admin-counts]').textContent='Hidden listing. Its public stats are unavailable.';
  mountCreatorEditor(root,row,service,updated=>{
    row=updated;root.querySelector('h2').textContent=updated.name;
  });
  const buttons=root.querySelector('[data-moderation-actions]');const msg=root.querySelector('[data-action-status]');
  const operations=[
    [row.status==='hidden'?'Restore listing':'Take down listing',row.status==='hidden'?'restore':'hide'],
    ['Record real virus check','security_checked'],['Remove virus badge','clear_security_check'],
    ['Correct download count','adjust_downloads']
  ];
  for(const [label,action] of operations){
    const button=makeButton(label,action);
    button.addEventListener('click',async()=>{
      const reason=prompt('Reason for this action (8–500 characters):');if(reason===null)return;
      let value=null;
      if(action==='security_checked') {value=prompt('Evidence of the completed malware check (scan name, date, result or reference):');if(value===null)return;}
      if(action==='adjust_downloads'){value=prompt('Correction amount, e.g. -3 to remove 3 duplicate clicks or 3 to add missed documented clicks:');if(value===null)return;}
      if(!confirm(`Apply moderation action: ${label}?`))return;
      button.disabled=true;msg.textContent='Saving…';
      const {data,error}=await service.client.rpc('moderate_claudrinth_project',{p_project_id:row.id,p_action:action,p_reason:reason,p_value:value});
      if(error)msg.textContent=displayError(error);
      else{row=data;msg.textContent='Saved and recorded in moderation history.';await loadHistory();if(['hide','restore'].includes(action))await loadProjects();}
      button.disabled=false;
    });buttons.append(button);
  }
  const reviewLink=document.createElement('a');reviewLink.className='btn secondary';reviewLink.href=projectHref({id:'community-'+row.id,slug:row.slug},'reviews');reviewLink.textContent='Write your own moderator review';reviewLink.title='Published with a Moderator review badge. Reviews cannot be impersonated.';
  buttons.append(reviewLink);
  root.querySelector('.admin-review-wrap').addEventListener('toggle',event=>{if(event.target.open)showReviews(row,root);});
  return root;
}

async function loadProjects() {
  const {data,error}=await service.client.rpc('admin_claudrinth_projects');
  if(error)throw error;
  $('#admin-projects').replaceChildren(...(data||[]).map(modCard));
  setStatus(`${data?.length||0} published or hidden projects. Admin access confirmed.`);
  await loadHistory();
}

async function init(){
  try {
    service=await getBackend();if(!service){setStatus('Supabase is not configured.');return;}
    const {data}=await service.client.auth.getUser();
    if(!data?.user){setStatus('Sign in with GitHub through Add a Mod first, then return here.');return;}
    const check=await service.client.rpc('is_claudrinth_admin');
    if(check.error)throw check.error;
    if(check.data!==true){setStatus('Access denied. Your account is not on the admin allowlist.');return;}
    $('#admin-content').hidden=false;
    await loadProjects();
    $('#admin-refresh').addEventListener('click',()=>loadProjects().catch(e=>setStatus(displayError(e))));
  }catch(error){setStatus(displayError(error));}
}
init();
