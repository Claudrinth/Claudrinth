import {escapeHTML as e} from './shared.js?v=5.0.0';
import {mountFileReplacement} from './file-replacement.js?v=5.4.1';

const fields = [
  ['name','Mod name',80,'text'],['summary','Short description',280,'textarea'],['description','Full description',10000,'textarea'],
  ['author','Creator display name',60,'text'],['version','Displayed version',40,'text'],
  ['minecraft_versions','Minecraft versions (comma-separated)',1000,'text'],['loaders','Mod loaders (comma-separated)',400,'text'],
  ['environment','Environment',80,'text'],['license','Licence',120,'text'],
  ['tags','Tags (comma-separated)',450,'text'],['install','Installation steps (one per line)',6000,'textarea'],
  ['changelog','Release notes (one per line)',10000,'textarea'],['download_message','Download instructions',2000,'textarea']
];
const lists = new Set(['minecraft_versions','loaders','tags','install','changelog']);
const lines = new Set(['install','changelog']);
const val = (row,key) => lists.has(key) ? (Array.isArray(row[key]) ? row[key].join(lines.has(key)?'\n':', ') : '') : String(row[key] ?? '');

export function mountCreatorEditor(container,row,backend,afterSave=()=>{},onBusy=()=>{}) {
  let currentRow=row;
  let saving=false;
  let replacementBusy=false;
  let externalBusy=false;
  let reportedBusy=false;
  const details=document.createElement('details');
  details.className='creator-edit';
  details.innerHTML=`<summary>Edit mod page</summary><form class="creator-edit-form"><p class="small muted">Update this project's text and compatibility details. The displayed version must match your file. To upload a new JAR or ZIP, use the separate <strong>Replace mod file</strong> section below. “Made with AI” is a creator disclosure; security badges are reserved for moderators.</p><div class="creator-fields">${fields.map(([key,label,max,type])=>`<label>${e(label)}${type==='textarea'?`<textarea name="${key}" rows="${key==='description'?6:3}" maxlength="${max}">${e(val(row,key))}</textarea>`:`<input name="${key}" type="text" maxlength="${max}" value="${e(val(row,key))}">`}</label>`).join('')}</div><label class="ai-field"><input type="checkbox" name="made_with_ai" ${row.made_with_ai?'checked':''}> Made with AI (creator-declared)</label><div class="creator-edit-actions"><button type="submit" class="btn primary">Save page changes</button><span role="status" aria-live="polite" class="small" data-edit-status></span></div></form>`;
  container.append(details);
  const form=details.querySelector('form');
  const status=form.querySelector('[data-edit-status]');
  const replacement=mountFileReplacement(container,currentRow,backend,async(updated,context)=>{
    currentRow=updated;
    // Do not let a page edit made after a replacement restore its old version.
    // Other unsaved description fields are intentionally preserved.
    form.elements.version.value=updated.version||'';
    await afterSave(updated,context);
  },value=>{replacementBusy=value;syncBusy();});

  function syncBusy() {
    const internalBusy=saving||replacementBusy;
    const busy=internalBusy||externalBusy;
    for(const control of form.elements)control.disabled=busy;
    form.setAttribute('aria-busy',String(busy));
    replacement.setExternalBusy(saving||externalBusy);
    // The parent owns external writes. Only report this editor's own writes,
    // otherwise parent locks would feed back into its pending-write counter.
    if(internalBusy!==reportedBusy){reportedBusy=internalBusy;try{onBusy(internalBusy);}catch{/* Local duplicate guards still apply. */}}
  }

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(saving||replacementBusy||externalBusy||!form.reportValidity())return;
    saving=true;syncBusy();
    status.textContent='Saving changes…';
    status.dataset.state='';
    try{
      const changes={};
      for(const [key] of fields) {
        const value=form.elements[key].value.trim();
        if(lists.has(key)) changes[key]=value.split(lines.has(key)?/\r?\n/:/,/).map(v=>v.trim()).filter(Boolean);
        else changes[key]=value;
      }
      changes.made_with_ai=form.elements.made_with_ai.checked;
      const result=await backend.client.rpc('update_claudrinth_project',{p_project_id:currentRow.id,p_changes:changes});
      if(result.error)throw result.error;
      if(result.data?.id!==currentRow.id)throw new Error('The server did not confirm the edit.');
      currentRow=result.data;
      replacement.updateRow(currentRow);
      form.elements.version.value=currentRow.version||'';
      status.textContent='Page updated. Refresh the mod page to see your changes.';
      status.dataset.state='success';
      try{await afterSave(currentRow,{kind:'page-edit'});}
      catch(error){status.textContent='Page changes were saved, but this view could not refresh. Reload the page to see the saved changes. '+String(error?.message||error);status.dataset.state='warning';}
    }catch(error){status.textContent=String(error?.message||error);status.dataset.state='error';}
    finally{saving=false;syncBusy();}
  });
  details.updateRow=updated=>{
    if(!updated||updated.id!==currentRow.id)return;
    const previous=currentRow;
    currentRow=updated;
    if(updated.file_path!==previous.file_path||form.elements.version.value.trim()===String(previous.version||''))form.elements.version.value=updated.version||'';
    replacement.updateRow(updated);
  };
  details.replacement=replacement;
  details.setExternalBusy=value=>{externalBusy=!!value;syncBusy();};
  details.isBusy=()=>saving||replacementBusy||externalBusy;
  return details;
}
