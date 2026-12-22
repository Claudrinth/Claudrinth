import {escapeHTML as e} from './shared.js?v=5.0.0';
import {MOD_BUCKET,MAX_MOD_BYTES,readableBytes} from './backend.js?v=5.4.0';

const UPGRADE_HELP='File replacement needs a one-time site upgrade. The site owner must run backend/migrations/007_replace_mod_file.sql in Supabase, then refresh this page.';
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validPath=value=>typeof value==='string'&&value.length>0&&!/[\\\u0000-\u001f\u007f]/.test(value)&&value.split('/').every(part=>part&&part!=='.'&&part!=='..');

const LOCAL_FILE_HELP='The selected file could not be read from your device. Save or extract the JAR/ZIP into a normal local folder, wait for any download or sync to finish, then choose the file again. Your current mod file and virus-check badge are unchanged.';

export class ReplacementFileReadError extends Error {
  constructor(cause) {
    super(LOCAL_FILE_HELP);
    this.name='ReplacementFileReadError';
    this.code='CLAUDRINTH_LOCAL_FILE_READ';
    this.cause=cause;
  }
}

export function replacementErrorMessage(error) {
  // Only an error created at our local read boundary gets local-file guidance.
  // A Storage HTTP 404, missing bucket or missing object is a service error.
  if(error instanceof ReplacementFileReadError)return LOCAL_FILE_HELP;
  const message=String(error?.message||error||'Something went wrong. Please try again.');
  if(error?.code==='PGRST202'||error?.code==='42883'||/Could not find the function|function .* does not exist/i.test(message))return UPGRADE_HELP;
  if(/JWT|token.*expired|not authenticated|sign in|session expired/i.test(message))return 'Your session expired. Sign in again, then use the unfinished replacement controls to continue.';
  if(error?.code==='42501'||/permission denied|row.level security|not authorized|not permitted|owner.*admin|admin.*owner/i.test(message))return 'You do not have permission to replace this file. Sign in as the mod owner or a site administrator.';
  if(/Failed to fetch|NetworkError|network request|Load failed|fetch failed/i.test(message))return 'The upload service could not be reached. Check your connection and try again.';
  return message;
}

export async function prepareReplacementFile(file) {
  if(!file||typeof file.name!=='string'||!file.name.trim()||file.name.length>180||/[/\\\u0000-\u001f\u007f]/.test(file.name)||file.name.includes('..'))throw new Error('Choose a mod file with a simple filename of up to 180 characters, without folders, control characters or two consecutive dots.');
  const name=file.name;
  const size=file.size;
  const extension=name.split('.').pop().toLowerCase();
  if(!['jar','zip'].includes(extension))throw new Error('Choose a .jar or .zip file.');
  if(!Number.isSafeInteger(size)||size<=0||size>MAX_MOD_BYTES)throw new Error('Mod files must be larger than zero bytes and no larger than 25 MiB.');
  let buffer;
  try {
    // Read the selected disk file once, before allocating any server upload.
    // File.slice() does not detach its bytes from the original file on disk.
    buffer=await file.arrayBuffer();
    if(Object.prototype.toString.call(buffer)!=='[object ArrayBuffer]'||buffer.byteLength!==size)throw new Error('The selected file changed or could not be read completely.');
  }catch(cause){throw new ReplacementFileReadError(cause);}
  const header=new Uint8Array(buffer,0,Math.min(4,buffer.byteLength));
  if(header.length!==4||header[0]!==80||header[1]!==75||!((header[2]===3&&header[3]===4)||(header[2]===5&&header[3]===6)))throw new Error('This file does not look like a JAR or ZIP archive. Choose the original compiled mod or ZIP package.');
  const mime=extension==='jar'?'application/java-archive':'application/zip';
  // This Blob owns the validated snapshot. Later network steps never reread
  // a moved, rebuilt, cloud-only or temporary source path.
  const body=new Blob([buffer],{type:mime});
  return {name,size,mime,body};
}

// Retain the existing validation export for callers that only need the MIME.
export async function validateReplacementFile(file) {
  return (await prepareReplacementFile(file)).mime;
}

// Each instance belongs to one project. The server remains the authority for
// ownership, path allocation, file switching, badge reset and safe cleanup.
export function mountFileReplacement(container,row,backend,afterSave=()=>{},onBusy=()=>{}) {
  let currentRow=row;
  let busy=false;
  let externalBusy=false;
  let loading=false;
  let loaded=false;
  let setupUnavailable=false;
  let destroyed=false;
  let refreshNumber=0;
  let pending=new Map();
  const uncertain=new Map();
  const section=document.createElement('details');
  section.className='file-replacement';
  section.innerHTML=`<summary>Replace mod file</summary><div class="file-replacement-body"><div class="replacement-current"><span class="small muted">Current download</span><strong data-current-file></strong><span class="small muted" data-current-version></span></div><p class="small muted">Your current download stays available while the replacement uploads. After the switch is confirmed, the previous <strong>Virus checked</strong> badge is removed. A moderator must scan the new file before marking it checked again.</p><form data-replacement-form><div class="replacement-fields"><label>New JAR or ZIP file<input type="file" name="replacement_file" accept=".jar,.zip" required><span class="small muted">Maximum 25 MiB. File type and size checks here are not a virus scan.</span><span class="small" data-replacement-file-summary></span></label><label>New release version<input type="text" name="replacement_version" required minlength="1" maxlength="40" value="${e(row.version||'')}" placeholder="For example, 1.1.0"></label></div><div class="replacement-actions"><button type="submit" class="btn primary" data-replacement-submit>Upload and replace file</button><progress class="replacement-progress" aria-label="Replacing mod file" hidden></progress></div></form><p class="replacement-status small" role="status" aria-live="polite" data-replacement-status></p><div class="replacement-recovery"><div class="replacement-recovery-heading"><h3>Unfinished replacements</h3><button type="button" class="btn secondary small" data-refresh-replacements>Refresh list</button></div><p class="small muted">If an upload was interrupted, finish it here. Discard an incomplete replacement before choosing its file again. Discard only removes that unfinished upload; it does not delete the current or previous mod file.</p><p class="small" role="status" aria-live="polite" data-replacement-list-status>Open this section to check unfinished replacements.</p><div data-pending-replacements></div></div></div>`;
  container.append(section);
  const form=section.querySelector('[data-replacement-form]');
  const fileInput=form.elements.replacement_file;
  const versionInput=form.elements.replacement_version;
  const status=section.querySelector('[data-replacement-status]');
  const listStatus=section.querySelector('[data-replacement-list-status]');
  const list=section.querySelector('[data-pending-replacements]');
  const refreshButton=section.querySelector('[data-refresh-replacements]');
  const progress=section.querySelector('progress');

  function showStatus(message,type='') {
    status.textContent=message;
    status.dataset.state=type;
  }

  function renderCurrent() {
    section.querySelector('[data-current-file]').textContent=currentRow.file_name||'Uploaded mod file';
    section.querySelector('[data-current-version]').textContent=`Version ${currentRow.version||'—'} · ${readableBytes(Number(currentRow.file_size)||0)}`;
  }

  function updateControls() {
    const locked=busy||externalBusy;
    for(const control of form.elements)control.disabled=locked||setupUnavailable;
    for(const button of list.querySelectorAll('button'))button.disabled=locked||button.dataset.unavailable==='true';
    refreshButton.disabled=locked||loading;
    section.setAttribute('aria-busy',String(busy));
    form.setAttribute('aria-busy',String(busy));
    progress.hidden=!busy;
    if(busy)progress.removeAttribute('value');
    form.querySelector('[data-replacement-submit]').textContent=busy?'Working…':'Upload and replace file';
  }

  function setBusy(value) {
    if(busy===value)return;
    busy=value;
    updateControls();
    // UI refresh errors must never turn a confirmed server write into a retry.
    try{onBusy(value);}catch{/* The replacement's own controls remain locked. */}
  }

  function checkIntent(intent) {
    if(!intent||!ID.test(String(intent.id||''))||intent.project_id!==currentRow.id||!validPath(intent.file_path)||typeof intent.file_name!=='string'||typeof intent.version!=='string')throw new Error('The service returned an incomplete replacement record. Refresh the page before continuing.');
    return intent;
  }

  function renderPending() {
    const combined=new Map(pending);
    for(const [id,intent]of uncertain)if(!combined.has(id))combined.set(id,intent);
    list.replaceChildren();
    for(const intent of combined.values()) {
      const awaitingConfirmation=uncertain.has(intent.id);
      const knownPending=pending.has(intent.id);
      const expiration=Date.parse(intent.expires_at);
      const expired=Number.isFinite(expiration)&&expiration<=Date.now();
      const finishUnavailable=expired&&!awaitingConfirmation;
      const discardUnavailable=!knownPending||intent.file_path===currentRow.file_path;
      const card=document.createElement('article');
      card.className='replacement-pending';
      const stateText=awaitingConfirmation?'The last server response was not confirmed. Finish safely to check the result.':expired?'This unfinished replacement has expired. Discard it and upload the file again.':'If the file finished uploading, select Finish replacement. If it did not, discard this unfinished upload and choose the file again.';
      card.innerHTML=`<div><strong>${e(intent.file_name)}</strong><p class="small muted">Version ${e(intent.version)} · ${e(readableBytes(Number(intent.file_size)||0))}</p><p class="small" data-pending-replacement-state>${e(stateText)}</p></div><div class="replacement-pending-actions"><button type="button" class="btn secondary" data-replacement-action="finish" data-replacement-id="${e(intent.id)}" data-unavailable="${finishUnavailable}" ${finishUnavailable?'disabled':''}>Finish replacement</button><button type="button" class="btn secondary" data-replacement-action="discard" data-replacement-id="${e(intent.id)}" data-unavailable="${discardUnavailable}" ${discardUnavailable?'disabled':''}>Discard unfinished replacement</button></div><div class="replacement-discard-confirm" data-discard-confirm role="group" aria-label="Confirm discarding this unfinished replacement" hidden><p class="small">Discard the unfinished upload <strong>${e(intent.file_name)}</strong>? Only this unfinished replacement will be removed. The active and previous mod files will remain.</p><div class="replacement-pending-actions"><button type="button" class="btn secondary" data-replacement-action="confirm-discard" data-replacement-id="${e(intent.id)}" data-unavailable="${discardUnavailable}" ${discardUnavailable?'disabled':''}>Discard this unfinished upload</button><button type="button" class="btn secondary" data-replacement-action="cancel-discard" data-replacement-id="${e(intent.id)}">Cancel</button></div></div>`;
      list.append(card);
    }
    if(!combined.size&&loaded&&!listStatus.dataset.error)listStatus.textContent='No unfinished replacements.';
    updateControls();
  }

  async function readPending() {
    const result=await backend.client.rpc('list_claudrinth_file_replacements',{p_project_id:currentRow.id});
    if(result.error)throw result.error;
    if(!Array.isArray(result.data))throw new Error('The service did not return an unfinished replacement list.');
    const entries=result.data.map(checkIntent);
    if(entries.some(intent=>intent.status!=='pending'))throw new Error('The service returned a replacement that is no longer pending. Refresh the page before continuing.');
    return entries;
  }

  async function refreshPending() {
    if(destroyed)return false;
    const token=++refreshNumber;
    loading=true;
    listStatus.textContent='Checking unfinished replacements…';
    listStatus.dataset.error='';
    updateControls();
    try {
      const entries=await readPending();
      if(destroyed||token!==refreshNumber)return false;
      pending=new Map(entries.map(intent=>[intent.id,intent]));
      setupUnavailable=false;
      loaded=true;
      listStatus.textContent=pending.size?`${pending.size} unfinished ${pending.size===1?'replacement':'replacements'}.`:uncertain.size?'A previous server response still needs confirmation.':'No unfinished replacements.';
      renderPending();
      return true;
    }catch(error){
      if(destroyed||token!==refreshNumber)return false;
      const message=replacementErrorMessage(error);
      setupUnavailable=message===UPGRADE_HELP;
      listStatus.textContent=`Could not refresh the unfinished replacement list. ${message}`;
      listStatus.dataset.error='true';
      // Keep local recovery entries if a read fails. Never infer deletion.
      renderPending();
      return false;
    }finally{
      if(token===refreshNumber){loading=false;updateControls();}
    }
  }

  async function requireSession() {
    const result=await backend.client.auth.getUser();
    if(result.error)throw result.error;
    if(!result.data?.user?.id)throw new Error('Your session expired. Sign in again.');
  }

  async function publishIntent(intent) {
    // Retain the intent before sending: the server may commit even if its
    // response is lost. Publishing an existing intent is idempotent.
    uncertain.set(intent.id,intent);
    renderPending();
    const result=await backend.client.rpc('publish_claudrinth_file_replacement',{p_replacement_id:intent.id});
    if(result.error)throw result.error;
    const updated=result.data;
    if(!updated||updated.id!==currentRow.id||!validPath(updated.file_path)||!['published','hidden'].includes(updated.status))throw new Error('The service did not confirm the replacement.');
    const newerFileIsActive=updated.file_path!==intent.file_path;
    currentRow=updated;
    pending.delete(intent.id);
    uncertain.delete(intent.id);
    versionInput.value=updated.version||'';
    fileInput.value='';
    section.querySelector('[data-replacement-file-summary]').textContent='';
    renderCurrent();
    renderPending();
    const currentlyChecked=!!updated.security_checked_at&&updated.security_checked_file_path===updated.file_path;
    const savedMessage=newerFileIsActive?'This replacement was already completed; a newer file is now active. The current file is shown above.':currentlyChecked?'Replacement confirmed. A moderator check is recorded for the current file, and its current badge has been preserved.':'Mod file replaced. The previous virus-check badge was cleared. The new file needs a fresh check before the badge can be applied again.';
    showStatus(savedMessage,'success');
    try {
      await afterSave(updated,{kind:'file-replacement',replacementId:intent.id,newerFileIsActive});
    }catch(error){
      showStatus(`${savedMessage} The change is saved, but part of this page could not refresh. Reload the page to see its current details. ${replacementErrorMessage(error)}`,'warning');
    }
  }

  async function discardIntent(intent) {
    // Refresh the authoritative pending list before touching Storage. A lost
    // publish response may mean this path is active now. Storage policies also
    // lock/check pending state to protect against a concurrent publish.
    const entries=await readPending();
    pending=new Map(entries.map(entry=>[entry.id,entry]));
    const active=pending.get(intent.id);
    if(!active||active.file_path!==intent.file_path||active.file_path===currentRow.file_path) {
      uncertain.set(intent.id,intent);
      renderPending();
      throw new Error('This replacement is no longer safe to discard. No file was deleted. Select Finish replacement to confirm the current file.');
    }
    const removal=await backend.client.storage.from(MOD_BUCKET).remove([active.file_path]);
    if(removal.error)throw removal.error;
    const cancellation=await backend.client.rpc('cancel_claudrinth_file_replacement',{p_replacement_id:active.id});
    if(cancellation.error)throw cancellation.error;
    if(cancellation.data!==true)throw new Error('The server did not confirm the discarded replacement. Refresh the list before trying again.');
    pending.delete(active.id);
    uncertain.delete(active.id);
    renderPending();
    showStatus('Unfinished replacement discarded. Your current mod file is unchanged. You can choose a file and try again.','success');
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(busy||externalBusy||setupUnavailable||!form.reportValidity())return;
    const file=fileInput.files?.[0];
    const version=versionInput.value.trim();
    let intent=null;
    let finishAttempted=false;
    let reservationAttempted=false;
    let stage='file';
    setBusy(true);
    showStatus('Reading the selected file and checking its release version…');
    try {
      if(!version||version.length>40||/[\u0000-\u001f\u007f]/.test(version))throw new Error('Enter a release version containing 1–40 characters.');
      const prepared=await prepareReplacementFile(file);
      stage='session';
      await requireSession();
      stage='reserve';
      showStatus('Preparing a separate upload for the replacement…');
      reservationAttempted=true;
      const result=await backend.client.rpc('begin_claudrinth_file_replacement',{
        p_project_id:currentRow.id,
        p_file:{file_name:prepared.name,file_size:prepared.size,file_mime:prepared.mime,version,expected_file_path:currentRow.file_path}
      });
      if(result.error)throw result.error;
      intent=checkIntent(result.data);
      if(intent.file_path===currentRow.file_path)throw new Error('The service did not allocate a separate replacement path. Your current file has not been uploaded over.');
      pending.set(intent.id,intent);
      renderPending();
      stage='upload';
      showStatus(`Uploading ${prepared.name} (${readableBytes(prepared.size)})…`);
      const upload=await backend.client.storage.from(MOD_BUCKET).upload(intent.file_path,prepared.body,{contentType:prepared.mime,upsert:false,cacheControl:'3600'});
      if(upload.error)throw upload.error;
      stage='publish';
      showStatus('Upload complete. Waiting for the server to switch the download and clear the old check badge…');
      finishAttempted=true;
      await publishIntent(intent);
    }catch(error){
      const message=replacementErrorMessage(error);
      if(message===UPGRADE_HELP)setupUnavailable=true;
      if(error instanceof ReplacementFileReadError){
        fileInput.value='';
        section.querySelector('[data-replacement-file-summary]').textContent='';
      }
      const contexts={session:'Account check failed:',reserve:'Preparing the replacement failed:',upload:'Uploading the replacement failed:',publish:'Confirming the replacement failed:'};
      const contextual=contexts[stage]?`${contexts[stage]} ${message}`:message;
      if(intent&&finishAttempted) {
        uncertain.set(intent.id,intent);
        showStatus(`${contextual} The last server response was not confirmed. The upload has been kept. Use Finish replacement below to check safely; do not upload it again yet.`,'error');
      }else if(intent)showStatus(`${contextual} The unfinished replacement was kept for recovery. Your existing download was not replaced by this upload. You can finish it if the file reached the server, or discard it and choose the file again.`,'error');
      else showStatus(contextual,'error');
    }finally{
      // A local read failure has no server-side upload to recover. A lost
      // reservation response can still have created one, so refresh after any
      // attempted reservation even when no intent response reached this page.
      if(reservationAttempted||intent)await refreshPending();
      setBusy(false);
    }
  });

  fileInput.addEventListener('change',()=>{
    const file=fileInput.files?.[0];
    section.querySelector('[data-replacement-file-summary]').textContent=file?`${file.name} · ${readableBytes(file.size)}`:'';
    if(!busy)showStatus('');
  });

  list.addEventListener('click',async event=>{
    const button=event.target.closest('[data-replacement-action]');
    if(!button||button.disabled||busy||externalBusy)return;
    const intent=pending.get(button.dataset.replacementId)||uncertain.get(button.dataset.replacementId);
    if(!intent)return;
    const action=button.dataset.replacementAction;
    const card=button.closest('.replacement-pending');
    if(action==='discard') {
      card.querySelector('[data-discard-confirm]').hidden=false;
      card.querySelector('[data-replacement-action="confirm-discard"]').focus();
      return;
    }
    if(action==='cancel-discard') {
      card.querySelector('[data-discard-confirm]').hidden=true;
      card.querySelector('[data-replacement-action="discard"]').focus();
      return;
    }
    if(!['finish','confirm-discard'].includes(action))return;
    const discard=action==='confirm-discard';
    setBusy(true);
    showStatus(discard?'Discarding the unfinished replacement…':'Confirming this replacement with the server…');
    try {
      await requireSession();
      if(discard)await discardIntent(intent);
      else await publishIntent(intent);
    }catch(error){
      showStatus(`${replacementErrorMessage(error)}${discard?' The unfinished record has been kept. Refresh its status before trying again.':' The server result is not confirmed. The upload has been kept; Finish replacement can be retried safely.'}`,'error');
    }finally{
      await refreshPending();
      setBusy(false);
    }
  });

  refreshButton.addEventListener('click',()=>{if(!busy&&!externalBusy)refreshPending();});
  section.addEventListener('toggle',()=>{if(section.open&&!loaded&&!loading&&!busy)refreshPending();});
  renderCurrent();
  updateControls();

  return {
    element:section,
    updateRow(updated) {
      if(!updated||updated.id!==currentRow.id)return;
      const old=currentRow;
      currentRow=updated;
      if(updated.file_path!==old.file_path||versionInput.value.trim()===String(old.version||''))versionInput.value=updated.version||'';
      renderCurrent();
      renderPending();
    },
    setExternalBusy(value){externalBusy=!!value;updateControls();},
    refreshPending,
    get isBusy(){return busy;},
    destroy(){destroyed=true;refreshNumber++;section.remove();}
  };
}
