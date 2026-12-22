import {getBackend,modFileURL,readableBytes} from './backend.js?v=5.4.0';
import {escapeHTML as e} from './shared.js?v=5.0.0';
import {mountCreatorEditor} from './creator-edit.js?v=5.4.1';
import {projectHref} from './routes.js?v=5.0.0';

const $ = selector => document.querySelector(selector);
let service;
let pendingProjectEdits=0;
const displayError = (err,{customReviews=false}={}) => {
  const message=String(err?.message || err?.details || err || 'Request failed.');
  if (String(err?.code||'')==='42501' || /permission denied|admin access required|42501/i.test(message))
    return message + ' Check that you are signed in and your current Supabase account UID is listed as an administrator.';
  if (/p_expected_file_path|claudrinth_file_replacement|007_replace_mod_file/i.test(message))
    return message + ' Run backend/migrations/007_replace_mod_file.sql in Supabase, then reload this page.';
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

function reviewFormFields(){
  return `<div class="admin-review-fields"><label>Display name<input name="displayName" type="text" required maxlength="60" autocomplete="off" placeholder="Name shown on this review"></label><label>Star rating<select name="rating" required><option value="">Choose a rating</option><option value="5">5 stars</option><option value="4">4 stars</option><option value="3">3 stars</option><option value="2">2 stars</option><option value="1">1 star</option></select></label></div><label>Review / reason<textarea name="body" rows="4" required minlength="15" maxlength="2000" placeholder="Write the review or reason for the rating (15–2,000 characters)."></textarea></label><label>Private moderation note (optional)<input name="note" type="text" maxlength="500" placeholder="Only saved in moderation history"></label>`;
}

function readReviewForm(form,feedback){
  const values={name:form.elements.displayName.value.trim(),rating:Number(form.elements.rating.value),body:form.elements.body.value.trim(),note:form.elements.note.value.trim()};
  if(!values.name || values.name.length>60){feedback.textContent='Enter a display name of 1–60 characters.';return null;}
  if(!Number.isInteger(values.rating)||values.rating<1||values.rating>5){feedback.textContent='Choose a rating from 1 to 5 stars.';return null;}
  if(values.body.length<15||values.body.length>2000){feedback.textContent='Write a review or reason of 15–2,000 characters.';return null;}
  if(values.note.length>500){feedback.textContent='Keep the private note to 500 characters or fewer.';return null;}
  return values;
}

function setReviewFormBusy(form,busy){
  form.dataset.saving=String(busy);
  form.setAttribute('aria-busy',String(busy));
  for(const control of form.elements)control.disabled=busy;
}

function openReviewCreator(root){
  const panel=root.querySelector('[data-custom-review-create]');
  if(!panel)return;
  panel.hidden=false;
  panel.scrollIntoView({block:'start'});
  const form=panel.querySelector('[data-custom-review-form]');
  if(form.dataset.saving!=='true')form.elements.displayName.focus({preventScroll:true});
}

function openRequestedReviewCreator(){
  const match=/^#new-review-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(location.hash);
  if(!match)return;
  const panel=document.getElementById('new-review-'+match[1].toLowerCase());
  const root=panel?.closest('.admin-mod-card');
  if(root)openReviewCreator(root);
}

function setExistingReviewEditor(root,review){
  // Only explicit selection of an admin-created row may populate this editor.
  // The separate new-review form is never read or changed here.
  const panel=root.querySelector('[data-custom-review-edit-panel]');
  const form=panel?.querySelector('[data-custom-review-edit-form]');
  if(!form || form.dataset.saving==='true' || review?.review_source!=='admin')return false;
  form.dataset.reviewId=review.id;
  form.elements.displayName.value=review.display_name||'';
  form.elements.rating.value=String(review.rating);
  form.elements.body.value=review.body||'';
  form.elements.note.value='';
  text(form,'[data-edit-review-selected]',`Editing the existing review by ${review.display_name}.`);
  text(form,'[data-edit-custom-review-status]',review.status==='hidden'?'This review is hidden. Saving edits keeps it hidden; use Restore review to publish it again.':'');
  panel.hidden=false;
  root.querySelector('.admin-review-wrap').open=true;
  panel.scrollIntoView({block:'start'});
  form.elements.displayName.focus({preventScroll:true});
  return true;
}

function mountCustomReviewForms(getRow,root){
  const creator=root.querySelector('[data-custom-review-create]');
  creator.innerHTML=`<form class="admin-custom-review-form" data-custom-review-form><h3>Add a custom review</h3><p class="small muted">Each submission creates a separate review with its own display name, stars and text. Reviews have an <strong>Admin-created</strong> label and count in the total; the community rating comes from account reviews.</p>${reviewFormFields()}<div class="admin-action-bottom"><button type="submit" class="btn primary">Publish new review</button><button type="button" class="btn secondary" data-close-custom-review>Close form</button></div><p role="status" aria-live="polite" class="small" data-custom-review-status></p></form>`;
  const createForm=creator.querySelector('[data-custom-review-form]');
  const createFeedback=createForm.querySelector('[data-custom-review-status]');
  createForm.querySelector('[data-close-custom-review]').addEventListener('click',()=>{
    if(createForm.dataset.saving==='true')return;
    creator.hidden=true;
    root.querySelector('[data-open-custom-review]').focus();
  });
  root.querySelector('[data-open-custom-review]').addEventListener('click',()=>openReviewCreator(root));
  createForm.addEventListener('submit',async event=>{
    event.preventDefault();
    if(createForm.dataset.saving==='true')return;
    const values=readReviewForm(createForm,createFeedback);
    if(!values)return;
    const row=getRow();
    setReviewFormBusy(createForm,true);
    createFeedback.textContent='Publishing a new custom review…';
    try{
      let saved;
      try{
        // Creation is intentionally independent of all editor state.
        // Never reuse a saved review ID for the next submission.
        const {data,error}=await service.client.rpc('admin_save_claudrinth_review',{
          p_project_id:row.id,p_display_name:values.name,p_rating:values.rating,p_body:values.body,
          p_review_id:null,p_note:values.note
        });
        if(error)throw error;
        if(!data?.id || data.project_id!==row.id || data.review_source!=='admin')throw new Error('The server did not confirm the new custom review.');
        saved=data;
      }catch(err){createFeedback.textContent='Could not publish new review: '+displayError(err,{customReviews:true});}
      if(saved){
        createForm.reset();
        const success=`New review by ${values.name} published. The form is ready for another separate review.`;
        await refreshReviewViews(row,root,createFeedback,success);
      }
    }finally{setReviewFormBusy(createForm,false);}
  });

  const editPanel=root.querySelector('[data-custom-review-edit-panel]');
  editPanel.innerHTML=`<form class="admin-custom-review-form" data-custom-review-edit-form data-review-id=""><h3>Edit existing custom review</h3><p class="small muted" data-edit-review-selected>Select an existing admin-created review to edit.</p>${reviewFormFields()}<div class="admin-action-bottom"><button type="submit" class="btn secondary">Save changes to this review</button><button type="button" class="btn secondary" data-cancel-review-edit>Cancel editing</button></div><p role="status" aria-live="polite" class="small" data-edit-custom-review-status></p></form>`;
  const editForm=editPanel.querySelector('[data-custom-review-edit-form]');
  const editFeedback=editForm.querySelector('[data-edit-custom-review-status]');
  editForm.querySelector('[data-cancel-review-edit]').addEventListener('click',()=>{
    if(editForm.dataset.saving==='true')return;
    editPanel.hidden=true;editForm.dataset.reviewId='';editForm.reset();
    root.querySelector('[data-refresh-reviews]').focus();
  });
  editForm.addEventListener('submit',async event=>{
    event.preventDefault();
    if(editForm.dataset.saving==='true')return;
    const reviewId=editForm.dataset.reviewId;
    if(!reviewId){editFeedback.textContent='Select an existing custom review first.';return;}
    const values=readReviewForm(editForm,editFeedback);
    if(!values)return;
    const row=getRow();
    setReviewFormBusy(editForm,true);
    editFeedback.textContent='Saving changes to the selected review…';
    try{
      let saved;
      try{
        const {data,error}=await service.client.rpc('admin_save_claudrinth_review',{
          p_project_id:row.id,p_display_name:values.name,p_rating:values.rating,p_body:values.body,
          p_review_id:reviewId,p_note:values.note
        });
        if(error)throw error;
        if(data?.id!==reviewId || data.project_id!==row.id || data.review_source!=='admin')throw new Error('The server did not confirm the selected review edit.');
        saved=data;
      }catch(err){editFeedback.textContent='Could not save review changes: '+displayError(err,{customReviews:true});}
      if(saved){
        text(editForm,'[data-edit-review-selected]',`Editing the existing review by ${saved.display_name}.`);
        await refreshReviewViews(row,root,editFeedback,saved.status==='hidden'?'Changes saved to this review. It remains hidden.':'Changes saved to this review.');
      }
    }finally{setReviewFormBusy(editForm,false);}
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
        setExistingReviewEditor(root,review);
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
          const editor=root.querySelector('[data-custom-review-edit-form]');
          if(editor.dataset.reviewId===review.id)text(editor,'[data-edit-custom-review-status]',hiding?'This review is now hidden. Saving edits keeps it hidden.':'This review is now published.');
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
  let moderationSaving=false;
  const root=document.createElement('article');root.className='panel managed-project admin-mod-card';
  root.innerHTML=`<h2>${e(row.name)}</h2><p class="muted" data-project-summary>${e(row.status)} · ${e(row.slug||row.id)} · ${e(row.author)}</p><p data-project-desc>${e(row.summary)}</p><p data-admin-badge>Creator disclosed Made with AI: <strong>${row.made_with_ai?'Yes':'No'}</strong>. Virus checked: <strong>${row.security_checked_at?'Yes ('+e(new Date(row.security_checked_at).toLocaleDateString())+')':'No'}</strong>.</p><p><a href="${e(projectHref({id:'community-'+row.id,slug:row.slug}))}" target="_blank" rel="noopener noreferrer">Open public project</a></p><p class="small muted" data-admin-counts>Loading public counts…</p><div class="admin-project-review-actions"><button type="button" class="btn primary" data-open-custom-review>Add custom review</button><span class="small muted">Create separate reviews with custom names, stars and text.</span></div><section class="admin-new-review-panel" id="new-review-${e(row.id)}" data-custom-review-create aria-label="Add a custom review" hidden></section><div class="admin-action-list" data-moderation-actions></div><details class="admin-review-wrap"><summary>Manage existing reviews</summary><section class="admin-edit-review-panel" data-custom-review-edit-panel aria-label="Edit existing custom review" hidden></section><div class="admin-review-list-heading"><h3>Existing reviews</h3><button type="button" class="btn secondary" data-refresh-reviews>Refresh reviews</button></div><p class="small" role="status" aria-live="polite" data-review-manager-status></p><p class="small muted" role="status" data-review-list-status>Open this section to load reviews.</p><div data-admin-reviews></div></details>`;
  loadStats(row,root).catch(err=>text(root,'[data-admin-counts]',displayError(err)));
  const creatorEditor=mountCreatorEditor(root,row,service,updated=>{
    const previousFile=row.file_path;
    row=updated;
    text(root,'h2',updated.name);
    text(root,'[data-project-desc]',updated.summary);
    text(root,'[data-project-summary]',`${updated.status} · ${updated.slug||updated.id} · ${updated.author}`);
    updateBadge();
    updateCheckFile(previousFile!==row.file_path);
    loadHistory().catch(()=>{});
  },busy=>{
    root.dataset.projectEditing=String(busy);
    pendingProjectEdits+=busy ? 1 : -1;
    $('#admin-refresh').disabled=pendingProjectEdits>0;
    syncModerationControls();
  });
  function updateBadge(){
    const checked=row.security_checked_at && (!Object.prototype.hasOwnProperty.call(row,'security_checked_file_path') || row.security_checked_file_path===row.file_path);
    text(root,'[data-admin-badge]',`Made with AI: ${row.made_with_ai?'Yes':'No'} · Virus checked: ${checked?'Yes, '+new Date(row.security_checked_at).toLocaleDateString():row.file_updated_at?'Needs a new check':'No'}.`);
  }
  function updateCheckFile(changed=false){
    const panel=root.querySelector('[data-action="security_checked"]');
    if(!panel)return;
    panel.dataset.expectedFilePath=row.file_path;
    const link=panel.querySelector('[data-file-to-check]');
    if(link){link.href=modFileURL(row,service.config);link.textContent=`Download ${row.file_name} to check (${readableBytes(Number(row.file_size))})`;}
    if(changed){
      const form=panel.querySelector('form');
      form.elements.evidence.value='';form.elements.reason.value='';
      text(panel,'[data-form-status]','The file changed. Download and check the new file before recording fresh scan evidence.');
    }
  }
  function syncModerationControls(){
    for(const form of root.querySelectorAll('[data-moderation-form]')){
      const disabled=root.dataset.projectEditing==='true'||moderationSaving;
      for(const control of form.elements)control.disabled=disabled;
    }
  }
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
    if(config.action==='security_checked'){
      const fileLine=document.createElement('p');fileLine.className='small';
      const link=document.createElement('a');link.dataset.fileToCheck='';link.target='_blank';link.rel='noopener noreferrer';
      fileLine.append(link);section.insertBefore(fileLine,form);
    }
    const target=form.elements.targetDownloads;
    if(target){target.value=root.dataset.currentDownloads||'0';target.addEventListener('input',()=>{root.dataset.isEditingCount='1';});}
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(moderationSaving||root.dataset.projectEditing==='true')return;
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
      moderationSaving=true;form.dataset.saving='true';
      creatorEditor.setExternalBusy(true);
      pendingProjectEdits++;$('#admin-refresh').disabled=true;
      syncModerationControls();
      message.textContent='Saving…';
      let confirmed=false;
      try{
        const {data,error}=await service.client.rpc('moderate_claudrinth_project',{
          p_project_id:row.id,p_action:config.action,p_reason:reason,p_value:value,
          ...(config.action==='security_checked'?{p_expected_file_path:section.dataset.expectedFilePath}:{})
        });
        if(error)throw error;
        if(!data||data.id!==row.id)throw new Error('Server did not confirm this change.');
        confirmed=true;
        const previousFile=row.file_path;
        row=data;
        creatorEditor.updateRow(row);
        message.textContent='Saved successfully. The badge/count is now refreshed.';
        root.dataset.isEditingCount='';
        updateBadge();
        updateCheckFile(previousFile!==row.file_path);
        if(config.action==='hide'||config.action==='restore'){
          config.action=row.status==='hidden'?'restore':'hide';
          section.dataset.action=config.action;
          section.querySelector('summary').textContent=row.status==='hidden'?'Restore mod listing':'Take down mod listing';
          form.querySelector('[type=submit]').textContent=row.status==='hidden'?'Restore listing':'Take down listing';
          text(root,'[data-project-summary]',`${row.status} · ${row.slug||row.id} · ${row.author}`);
        }
        // Keep the evidence while the panel is open, but clear the reason after saving.
        form.elements.reason.value='';
        await loadStats(row,root);
        await loadHistory();
      }catch(err){message.textContent=(confirmed?'The change was saved, but this view could not refresh. Reload the page to see the current details. ':'Could not save: ')+displayError(err);}
      finally{
        moderationSaving=false;form.dataset.saving='false';
        creatorEditor.setExternalBusy(false);
        pendingProjectEdits--;$('#admin-refresh').disabled=pendingProjectEdits>0;
        syncModerationControls();
      }
    });
  }
  updateBadge();updateCheckFile();
  mountCustomReviewForms(()=>row,root);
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
  openRequestedReviewCreator();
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
    $('#admin-refresh').addEventListener('click',()=>{if(!pendingProjectEdits)loadProjects().catch(err=>setStatus(displayError(err)));});
  }catch(err){setStatus(displayError(err));}
}
window.addEventListener('hashchange',openRequestedReviewCreator);
init();
