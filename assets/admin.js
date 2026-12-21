import {getBackend} from './backend.js?v=5.0.0';
import {escapeHTML as e} from './shared.js?v=5.0.0';
import {mountCreatorEditor} from './creator-edit.js?v=5.0.0';
import {projectHref} from './routes.js?v=5.0.0';

const $ = selector => document.querySelector(selector);
let service;
const displayError = (err,{customReviews=false}={}) => {
  const message=String(err?.message || err?.details || err || 'Request failed.');
  if (String(err?.code||'')==='42501' || /permission denied|admin access required|42501/i.test(message))
    return message + ' Check that you are signed in and your current Supabase account UID is listed as an administrator.';
  if (/admin_save_claudrinth_review|review_source|006_admin_custom_reviews/i.test(message) || (customReviews && /schema cache|PGRST202|Could not find/i.test(message+' '+String(err?.code||''))))
    return message + ' Run backend/migrations/006_admin_custom_reviews.sql in Supabase, then reload this page.';
  if (/function.*moderate_claudrinth_project|schema cache|PGRST202|Could not find/i.test(message))
    return message + ' Check that migration 005_creator_reviews_moderation.sql was successfully run in Supabase, then refresh its schema cache.';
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

const reviewIcon = '<svg class="icon" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m12 2.5 3 6.2 6.9 1-5 4.9 1.2 6.9-6.1-3.3-6.1 3.3 1.2-6.9-5-4.9 6.9-1z"/></svg>';

// Saving and refreshing are separate operations. A failed refresh must never
// report that a confirmed write failed or invite a duplicate review submission.
async function refreshReviewViews(row,root,feedback,successMessage,{saved=true}={}){
  feedback.textContent=saved?successMessage+' Refreshing reviews…':'Refreshing review information…';
  const outcomes=await Promise.allSettled([
    showReviews(row,root),loadStats(row,root,{throwOnError:true}),loadHistory()
  ]);
  const failed=outcomes.find(result=>result.status==='rejected');
  feedback.textContent=failed
    ? (saved?successMessage+' The change is saved, but some information could not refresh.':'Some review information could not refresh.')+' Use Refresh reviews to try again. '+displayError(failed.reason,{customReviews:true})
    : successMessage;
}

function setReviewEditor(root,review=null){
  const form=root.querySelector('[data-custom-review-form]');
  if(!form || form.dataset.saving==='true')return;
  form.dataset.reviewId=review?.id||'';
  form.elements.displayName.value=review?.display_name||'';
  form.elements.rating.value=String(review?.rating||5);
  form.elements.body.value=review?.body||'';
  form.elements.note.value='';
  text(form,'[data-review-editor-title]',review?'Edit custom review':'Create custom review');
  text(form,'[type="submit"]',review?'Save review changes':'Publish custom review');
  text(form,'[data-custom-review-status]',review?.status==='hidden'?'This review is hidden. Saving edits keeps it hidden; use Restore review to publish it again.':'');
  form.querySelector('[data-new-custom-review]').hidden=!review;
}

function mountCustomReviewEditor(getRow,root){
  const holder=root.querySelector('[data-custom-review-editor]');
  holder.innerHTML=`<form class="admin-custom-review-form" data-custom-review-form data-review-id=""><h3 data-review-editor-title>Create custom review</h3><p class="small muted">Choose a public display name, rating and review. These reviews show an <strong>Admin-created</strong> label. They count in the review total; the community rating comes from account reviews.</p><div class="admin-review-fields"><label>Display name<input name="displayName" type="text" required maxlength="60" autocomplete="off" placeholder="Name shown on the review"></label><label>Star rating<select name="rating" required><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select></label></div><label>Review text<textarea name="body" rows="4" required minlength="15" maxlength="2000" placeholder="Write the review (15–2,000 characters)."></textarea></label><label>Moderation note (optional)<input name="note" type="text" maxlength="500" placeholder="Only saved in moderation history"></label><div class="admin-action-bottom"><button type="submit" class="btn primary">Publish custom review</button><button type="button" class="btn secondary" data-new-custom-review hidden>Create another review</button></div><p role="status" aria-live="polite" class="small" data-custom-review-status></p></form>`;
  const form=holder.querySelector('form');
  const feedback=form.querySelector('[data-custom-review-status]');
  const submit=form.querySelector('[type="submit"]');
  const another=form.querySelector('[data-new-custom-review]');
  another.addEventListener('click',()=>{setReviewEditor(root);form.elements.displayName.focus();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(form.dataset.saving==='true')return;
    const name=form.elements.displayName.value.trim();
    const rating=Number(form.elements.rating.value);
    const body=form.elements.body.value.trim();
    const note=form.elements.note.value.trim();
    if(!name || name.length>60){feedback.textContent='Enter a display name of 1–60 characters.';return;}
    if(!Number.isInteger(rating)||rating<1||rating>5){feedback.textContent='Choose a rating from 1 to 5 stars.';return;}
    if(body.length<15||body.length>2000){feedback.textContent='Write a review of 15–2,000 characters.';return;}
    if(note.length>500){feedback.textContent='Keep the moderation note to 500 characters or fewer.';return;}
    const wasEditing=!!form.dataset.reviewId;
    const row=getRow();
    form.dataset.saving='true';submit.disabled=true;another.disabled=true;
    feedback.textContent=wasEditing?'Saving review changes…':'Publishing custom review…';
    try{
      let saved;
      try{
        const {data,error}=await service.client.rpc('admin_save_claudrinth_review',{
          p_project_id:row.id,p_display_name:name,p_rating:rating,p_body:body,
          p_review_id:form.dataset.reviewId||null,p_note:note
        });
        if(error)throw error;
        if(!data?.id || data.project_id!==row.id || data.review_source!=='admin')throw new Error('The server did not confirm this custom review.');
        saved=data;
      }catch(err){feedback.textContent='Could not save review: '+displayError(err,{customReviews:true});}
      if(saved){
        // Keep the submitted text and bind the form to the confirmed row, so a
        // second save edits it. Creating another review is an explicit action.
        form.dataset.reviewId=saved.id;
        text(form,'[data-review-editor-title]','Edit custom review');
        submit.textContent='Save review changes';another.hidden=false;
        const success=saved.status==='hidden'?'Review changes saved. This review remains hidden.':wasEditing?'Custom review updated.':'Custom review published.';
        await refreshReviewViews(row,root,feedback,success);
      }
    }finally{form.dataset.saving='false';submit.disabled=false;another.disabled=false;}
  });
}

async function showReviews(row,root){
  const area=root.querySelector('[data-admin-reviews]');
  const status=root.querySelector('[data-review-list-status]');
  const request=Number(root.dataset.reviewRequest||0)+1;
  root.dataset.reviewRequest=String(request);
  status.textContent='Loading reviews…';
  let data;
  try{
    const result=await service.client.rpc('admin_claudrinth_reviews',{p_project_id:row.id});
    if(result.error)throw result.error;
    data=result.data||[];
  }catch(err){
    if(root.dataset.reviewRequest===String(request))status.textContent='Could not load reviews: '+displayError(err,{customReviews:true});
    throw err;
  }
  if(!root.isConnected || root.dataset.reviewRequest!==String(request))return;
  area.replaceChildren();
  status.textContent=data.length?`${data.length} ${data.length===1?'review':'reviews'}, including hidden reviews.`:'No reviews for this project yet.';
  for(const review of data){
    const custom=review.review_source==='admin';
    const card=document.createElement('article');card.className='admin-review';card.dataset.reviewId=review.id;
    const origin=custom?'Admin-created':review.moderator_review?'Moderator account':'Account review';
    card.innerHTML=`<div class="admin-review-heading"><strong>${e(review.display_name)}</strong><span class="admin-review-origin">${origin}</span><span class="admin-review-rating">${reviewIcon}${Number(review.rating)} / 5</span><span class="muted">${review.status==='hidden'?'Hidden':'Published'}</span></div><p>${e(review.body)}</p><div class="admin-review-controls"></div>`;
    const controls=card.querySelector('.admin-review-controls');
    if(custom){
      const edit=document.createElement('button');edit.type='button';edit.className='btn secondary';edit.textContent='Edit custom review';
      edit.addEventListener('click',()=>{
        setReviewEditor(root,review);
        root.querySelector('[data-custom-review-form] [name="displayName"]').focus();
      });
      controls.append(edit);
    }
    const hiding=review.status==='published';
    const action=hiding?'Hide review':'Restore review';
    const details=document.createElement('details');details.className='admin-review-moderation';
    details.innerHTML=`<summary>${action}</summary><form><label>Reason (8–500 characters)<textarea name="reason" rows="2" required minlength="8" maxlength="500" placeholder="Explain this moderation action"></textarea></label><button type="submit" class="btn secondary">${action}</button><p class="small" role="status" data-review-action-status></p></form>`;
    controls.append(details);
    const form=details.querySelector('form');
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(form.dataset.saving==='true')return;
      const reason=form.elements.reason.value.trim();
      const feedback=form.querySelector('[data-review-action-status]');
      if(reason.length<8||reason.length>500){feedback.textContent='Enter a reason of 8–500 characters.';return;}
      const button=form.querySelector('[type="submit"]');form.dataset.saving='true';button.disabled=true;
      feedback.textContent='Saving…';
      try{
        let saved=false;
        try{
          const {data,error}=await service.client.rpc('moderate_claudrinth_review',{p_review_id:review.id,p_hide:hiding,p_reason:reason});
          if(error)throw error;
          if(data!==true)throw new Error('The server did not confirm the review moderation action.');
          saved=true;
        }catch(err){feedback.textContent='Could not change review: '+displayError(err,{customReviews:true});}
        if(saved){
          const editor=root.querySelector('[data-custom-review-form]');
          if(editor.dataset.reviewId===review.id)text(editor,'[data-custom-review-status]',hiding?'This review is now hidden. Saving edits keeps it hidden.':'This review is now published.');
          await refreshReviewViews(row,root,root.querySelector('[data-review-manager-status]'),hiding?'Review hidden from the public page.':'Review restored to the public page.');
        }
      }finally{form.dataset.saving='false';button.disabled=false;}
    });
    area.append(card);
  }
}

async function loadStats(row,root,{throwOnError=false}={}){
  const line=root.querySelector('[data-admin-counts]');
  if(row.status!=='published'){
    line.textContent='Hidden listing. Restore the mod to change its public download count.';
    root.dataset.currentDownloads='';return;
  }
  const {data,error}=await service.client.rpc('get_claudrinth_project_stats',{p_project_id:row.id});
  if(error||!data){const problem=error||new Error('No public counts were returned.');line.textContent='Could not load counts: '+displayError(problem);root.dataset.currentDownloads='';if(throwOnError)throw problem;return;}
  root.dataset.currentDownloads=String(Number(data.downloads||0));
  const custom=Number(data.admin_review_count||0);
  const community=Number(data.community_review_count??data.review_count??0);
  line.textContent=`${statText(data.downloads,'download clicks')} (includes ${statText(data.download_adjustment,'logged correction')}), ${statText(data.review_count,'reviews')}${custom?' ('+custom.toLocaleString()+' admin-created)':''}. Community rating: ${data.average_rating==null?'not yet rated':Number(data.average_rating).toFixed(1)+' / 5'} from ${community.toLocaleString()} account ${community===1?'review':'reviews'}.`;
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
  root.innerHTML=`<h2>${e(row.name)}</h2><p class="muted" data-project-summary>${e(row.status)} · ${e(row.slug||row.id)} · ${e(row.author)}</p><p data-project-desc>${e(row.summary)}</p><p data-admin-badge>Creator disclosed Made with AI: <strong>${row.made_with_ai?'Yes':'No'}</strong>. Virus checked: <strong>${row.security_checked_at?'Yes ('+e(new Date(row.security_checked_at).toLocaleDateString())+')':'No'}</strong>.</p><p><a href="${e(projectHref({id:'community-'+row.id,slug:row.slug}))}" target="_blank" rel="noopener noreferrer">Open public project</a></p><p class="small muted" data-admin-counts>Loading public counts…</p><div class="admin-action-list" data-moderation-actions></div><details class="admin-review-wrap"><summary>Manage reviews</summary><div data-custom-review-editor></div><div class="admin-review-list-heading"><h3>Existing reviews</h3><button type="button" class="btn secondary" data-refresh-reviews>Refresh reviews</button></div><p class="small" role="status" aria-live="polite" data-review-manager-status></p><p class="small muted" role="status" data-review-list-status>Open this section to load reviews.</p><div data-admin-reviews></div></details>`;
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
  mountCustomReviewEditor(()=>row,root);
  root.querySelector('.admin-review-wrap').addEventListener('toggle',event=>{
    if(event.target.open)showReviews(row,root).catch(()=>{}); // The list shows its own error.
  });
  root.querySelector('[data-refresh-reviews]').addEventListener('click',async event=>{
    const button=event.currentTarget;button.disabled=true;
    try{await refreshReviewViews(row,root,root.querySelector('[data-review-manager-status]'),'Review information refreshed.',{saved:false});}
    finally{button.disabled=false;}
  });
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
