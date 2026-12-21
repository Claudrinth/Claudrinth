import {getBackend} from './backend.js?v=5.0.0';
import {escapeHTML as e} from './shared.js?v=5.0.0';
import {mountCreatorEditor} from './creator-edit.js?v=5.0.0';
import {projectHref} from './routes.js?v=5.0.0';

const $ = selector => document.querySelector(selector);
let service;
const displayError = err => {
  const message=String(err?.message || err?.details || err || 'Request failed.');
  if (/function.*moderate_claudrinth_project|schema cache|PGRST202|Could not find/i.test(message))
    return message + ' Check that migration 005_creator_reviews_moderation.sql was successfully run in Supabase, then refresh its schema cache.';
  if (/permission denied|admin access required|42501/i.test(message))
    return message + ' Check that your current Supabase account UID is listed as an administrator.';
  return message;
};
const setStatus = msg => {$('#admin-status').textContent=msg;};
const text = (root,selector,value) => {const el=root.querySelector(selector);if(el)el.textContent=value;};
const statText = (v,unit) => `${Number(v||0).toLocaleString()} ${unit}`;

async function loadHistory(){
  const {data,error}=await service.client.rpc('admin_claudrinth_log');
  if(error)throw error;
  $('#admin-history').innerHTML=(data||[]).map(r=>`<div class="admin-log-row"><time>${new Date(r.created_at).toLocaleString()}</time> <strong>${e(r.action)}</strong><span>${e(r.project_id||r.review_id||'')}</span><pre>${e(JSON.stringify(r.details||{}))}</pre></div>`).join('') || '<p class="muted">No moderation actions yet.</p>';
}

async function showReviews(row,root){
  const area=root.querySelector('[data-admin-reviews]');
  area.innerHTML='<p class="muted">Loading reviews…</p>';
  const {data,error}=await service.client.rpc('admin_claudrinth_reviews',{p_project_id:row.id});
  if(error){area.textContent=displayError(error);return;}
  area.replaceChildren();
  for(const review of data||[]){
    const card=document.createElement('article');card.className='admin-review';
    card.innerHTML=`<strong>${e(review.display_name)}</strong> ${review.moderator_review?'<span class="badge">Moderator review</span>':''}<span class="muted">${review.rating}★ · ${e(review.status)}</span><p>${e(review.body)}</p>`;
    const button=document.createElement('button');button.type='button';button.className='btn secondary';button.textContent=review.status==='published'?'Hide review':'Restore review';
    button.addEventListener('click',async()=>{
      const reason=prompt('Reason for review moderation (at least 8 characters):');if(reason===null)return;
      if(reason.trim().length<8){alert('Please enter at least 8 characters.');return;}
      button.disabled=true;
      try{
        const {error}=await service.client.rpc('moderate_claudrinth_review',{p_review_id:review.id,p_hide:review.status==='published',p_reason:reason.trim()});
        if(error)throw error;
        await showReviews(row,root);await loadHistory();
      }catch(err){alert(displayError(err));}finally{button.disabled=false;}
    });card.append(button);area.append(card);
  }
  if(!data?.length)area.textContent='No reviews for this project.';
}

async function loadStats(row,root){
  const line=root.querySelector('[data-admin-counts]');
  if(row.status!=='published'){
    line.textContent='Hidden listing. Restore the mod to change its public download count.';
    root.dataset.currentDownloads='';return;
  }
  const {data,error}=await service.client.rpc('get_claudrinth_project_stats',{p_project_id:row.id});
  if(error||!data){line.textContent='Could not load counts: '+displayError(error);root.dataset.currentDownloads='';return;}
  root.dataset.currentDownloads=String(Number(data.downloads||0));
  line.textContent=`${statText(data.downloads,'download clicks')} (includes ${statText(data.download_adjustment,'logged correction')}), ${statText(data.review_count,'reviews')}, ${data.average_rating===null?'not yet rated':Number(data.average_rating).toFixed(1)+' / 5 stars'}.`;
  const target=root.querySelector('[name="targetDownloads"]');
  if(target && !root.dataset.isEditingCount)target.value=String(Number(data.downloads||0));
}

function actionForm({title,explain,action,valueLabel,valueName,valuePlaceholder,required,minLength,maxLength,buttonText}){
  const section=document.createElement('details');section.className='admin-action-panel';
  section.innerHTML=`<summary>${e(title)}</summary><p class="small muted">${e(explain)}</p><form data-moderation-form><label>Reason for change (minimum 8 characters)<textarea name="reason" rows="2" required minlength="8" maxlength="500" placeholder="Why is this change needed?"></textarea></label>${valueLabel?`<label>${e(valueLabel)}<input name="${e(valueName)}" type="${action==='adjust_downloads'?'number':'text'}" ${required?'required':''} ${minLength?`minlength="${minLength}"`:''} ${maxLength?`maxlength="${maxLength}"`:''} ${action==='adjust_downloads'?'min="0" max="2147483647" step="1"':''} placeholder="${e(valuePlaceholder||'')}"></label>`:''}<div class="admin-action-bottom"><button type="submit" class="btn secondary">${e(buttonText)}</button><span role="status" aria-live="polite" data-form-status class="small"></span></div></form>`;
  section.dataset.action=action;
  return section;
}

function modCard(initial){
  let row=initial;
  const root=document.createElement('article');root.className='panel managed-project admin-mod-card';
  root.innerHTML=`<h2>${e(row.name)}</h2><p class="muted" data-project-summary>${e(row.status)} · ${e(row.slug||row.id)} · ${e(row.author)}</p><p data-project-desc>${e(row.summary)}</p><p data-admin-badge>Creator disclosed Made with AI: <strong>${row.made_with_ai?'Yes':'No'}</strong>. Virus checked: <strong>${row.security_checked_at?'Yes ('+e(new Date(row.security_checked_at).toLocaleDateString())+')':'No'}</strong>.</p><p><a href="${e(projectHref({id:'community-'+row.id,slug:row.slug}))}" target="_blank" rel="noopener noreferrer">Open public project</a></p><p class="small muted" data-admin-counts>Loading public counts…</p><div class="admin-action-list" data-moderation-actions></div><details class="admin-review-wrap"><summary>Moderate reviews</summary><div data-admin-reviews></div></details>`;
  loadStats(row,root).catch(err=>text(root,'[data-admin-counts]',displayError(err)));
  mountCreatorEditor(root,row,service,updated=>{
    row=updated;
    text(root,'h2',updated.name);
    text(root,'[data-project-desc]',updated.summary);
    text(root,'[data-project-summary]',`${updated.status} · ${updated.slug||updated.id} · ${updated.author}`);
    updateBadge();
  });
  function updateBadge(){text(root,'[data-admin-badge]',`Made with AI: ${row.made_with_ai?'Yes':'No'} · Virus checked: ${row.security_checked_at?'Yes, '+new Date(row.security_checked_at).toLocaleDateString():'No'}.`);}
  const actions=root.querySelector('[data-moderation-actions]');
  const forms=[
    {title:'Virus checked badge',explain:'Only mark the mod checked after actually scanning the uploaded file. Record what scan you performed; this is not a guarantee of safety.',action:'security_checked',valueLabel:'Scan evidence (12–500 characters)',valueName:'evidence',valuePlaceholder:'Example: Scanner name, date, file hash and result',required:true,minLength:12,maxLength:500,buttonText:'Save verified check'},
    {title:'Remove virus checked badge',explain:'Removes the check indicator. The action is saved to moderation history.',action:'clear_security_check',buttonText:'Remove badge'},
    {title:'Set displayed download clicks',explain:'Enter the corrected total visible on the mod page, not a + or - amount. The difference is recorded in moderation history. Use only documented corrections to actual download clicks.',action:'adjust_downloads',valueLabel:'Corrected displayed total',valueName:'targetDownloads',valuePlaceholder:'0',required:true,buttonText:'Save count correction'},
    {title:row.status==='hidden'?'Restore mod listing':'Take down mod listing',explain:'Hide or restore this project in the public catalogue. Public Supabase file URLs must also be removed in Storage if a file must become inaccessible.',action:row.status==='hidden'?'restore':'hide',buttonText:row.status==='hidden'?'Restore listing':'Take down listing'}
  ];
  for(const config of forms){
    const section=actionForm(config);actions.append(section);
    const form=section.querySelector('form');const message=section.querySelector('[data-form-status]');
    const target=form.elements.targetDownloads;
    if(target){target.value=root.dataset.currentDownloads||'0';target.addEventListener('input',()=>{root.dataset.isEditingCount='1';});}
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const reason=form.elements.reason.value.trim();
      if(reason.length<8){message.textContent='Please give a reason with at least 8 characters.';return;}
      let value=null;
      if(config.action==='security_checked'){
        value=form.elements.evidence.value.trim();
        if(value.length<12){message.textContent='Scan evidence must have at least 12 characters.';return;}
      }
      if(config.action==='adjust_downloads'){
        const current=Number(root.dataset.currentDownloads);
        const wanted=Number(form.elements.targetDownloads.value);
        if(root.dataset.currentDownloads===''||!Number.isSafeInteger(wanted)||wanted<0||!Number.isSafeInteger(current)){
          message.textContent='Load the current download count first, then enter a valid nonnegative whole number.';return;
        }
        const difference=wanted-current;
        if(Math.abs(difference)>100000){message.textContent='Correct at most 100,000 clicks per save.';return;}
        if(difference===0){message.textContent='Count is already '+wanted+'. No correction needed.';return;}
        value=String(difference);
      }
      const submit=form.querySelector('[type=submit]');submit.disabled=true;
      message.textContent='Saving…';
      try{
        const {data,error}=await service.client.rpc('moderate_claudrinth_project',{
          p_project_id:row.id,p_action:config.action,p_reason:reason,p_value:value
        });
        if(error)throw error;
        if(!data||data.id!==row.id)throw new Error('Server did not confirm this change.');
        row=data;
        message.textContent='Saved successfully. The badge/count is now refreshed.';
        root.dataset.isEditingCount='';
        updateBadge();
        await loadStats(row,root);
        await loadHistory();
        if(config.action==='hide'||config.action==='restore'){
          await loadProjects();return;
        }
        // Keep the evidence while the panel is open, but clear the reason after saving.
        form.elements.reason.value='';
      }catch(err){message.textContent='Could not save: '+displayError(err);}
      finally{submit.disabled=false;}
    });
  }
  const reviewLink=document.createElement('a');reviewLink.className='btn secondary';
  reviewLink.href=projectHref({id:'community-'+row.id,slug:row.slug},'reviews');
  reviewLink.textContent='Write your own labelled moderator review';
  reviewLink.title='Moderator reviews are identified and not impersonated user reviews.';
  actions.append(reviewLink);
  root.querySelector('.admin-review-wrap').addEventListener('toggle',event=>{if(event.target.open)showReviews(row,root);});
  return root;
}

async function loadProjects(){
  const {data,error}=await service.client.rpc('admin_claudrinth_projects');
  if(error)throw error;
  $('#admin-projects').replaceChildren(...(data||[]).map(modCard));
  setStatus(`${data?.length||0} published or hidden projects. Administrator access confirmed.`);
  await loadHistory();
}

async function init(){
  try{
    service=await getBackend();if(!service){setStatus('Supabase is not configured.');return;}
    const {data}=await service.client.auth.getUser();
    if(!data?.user){setStatus('Sign in with GitHub through Add a Mod first, then return here.');return;}
    const check=await service.client.rpc('is_claudrinth_admin');
    if(check.error)throw check.error;
    if(check.data!==true){setStatus('Access denied. Your account is not in the administrator allowlist.');return;}
    $('#admin-content').hidden=false;
    await loadProjects();
    $('#admin-refresh').addEventListener('click',()=>loadProjects().catch(err=>setStatus(displayError(err))));
  }catch(err){setStatus(displayError(err));}
}
init();
