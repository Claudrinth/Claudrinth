import {escapeHTML as e} from './shared.js?v=5.0.0';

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

export function mountCreatorEditor(container,row,backend,afterSave=()=>{}) {
  const details=document.createElement('details');
  details.className='creator-edit';
  details.innerHTML=`<summary>Edit mod page</summary><form class="creator-edit-form"><p class="small muted">Update this project's text and compatibility details. The displayed version must match your file. This form does not replace the uploaded JAR/ZIP file. “Made with AI” is a creator disclosure; security badges are reserved for moderators.</p><div class="creator-fields">${fields.map(([key,label,max,type])=>`<label>${e(label)}${type==='textarea'?`<textarea name="${key}" rows="${key==='description'?6:3}" maxlength="${max}">${e(val(row,key))}</textarea>`:`<input name="${key}" type="text" maxlength="${max}" value="${e(val(row,key))}">`}</label>`).join('')}</div><label class="ai-field"><input type="checkbox" name="made_with_ai" ${row.made_with_ai?'checked':''}> Made with AI (creator-declared)</label><div class="creator-edit-actions"><button type="submit" class="btn primary">Save page changes</button><span role="status" class="small" data-edit-status></span></div></form>`;
  container.append(details);
  const form=details.querySelector('form');
  const status=form.querySelector('[data-edit-status]');
  form.addEventListener('submit',async event=>{
    event.preventDefault();const button=form.querySelector('[type=submit]');button.disabled=true;
    status.textContent='Saving changes…';
    try{
      const changes={};
      for(const [key] of fields) {
        const value=form.elements[key].value.trim();
        if(lists.has(key)) changes[key]=value.split(lines.has(key)?/\r?\n/:/,/).map(v=>v.trim()).filter(Boolean);
        else changes[key]=value;
      }
      changes.made_with_ai=form.elements.made_with_ai.checked;
      const result=await backend.client.rpc('update_claudrinth_project',{p_project_id:row.id,p_changes:changes});
      if(result.error)throw result.error;
      if(result.data?.id!==row.id)throw new Error('The server did not confirm the edit.');
      status.textContent='Page updated. Refresh the mod page to see your changes.';
      afterSave(result.data);
    }catch(error){status.textContent=String(error?.message||error);}
    finally{button.disabled=false;}
  });
  return details;
}
