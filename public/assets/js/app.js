const KEY='creativeDeskTasks_v1', SETTINGS_KEY='c21CreativeDeskSettings_v1', USERS_KEY='c21CreativeDeskUsers_v1', SESSION_KEY='c21CreativeDeskSession_v1', ACTIVITY_KEY='c21CreativeDeskActivity_v1', ARCHIVE_KEY='c21CreativeDeskWeeklyArchive_v1';
let tasks=[],settings={designers:[],taskTypes:['Open House Flyer','Just Listed Flyer','Business Card','Postcard','Brochures','Open House Sign','For Sale Sign','Custom Marketing Materials'],requestSources:['Asana','Email','Chat'],defaultRequestSource:'Asana'},users=[],activity=[],archives=[],currentUser=null,reportText='';const $=id=>document.getElementById(id);
let notesEditor=null;
if(window.Quill){notesEditor=new Quill('#notesEditor',{theme:'snow',modules:{toolbar:'#notesToolbar'},placeholder:'Add task specifications, progress updates, revision notes, handoff details and clickable links...'});}
function setNotesEditor(value=''){
 if(!notesEditor)return;
 const raw=String(value??'');
 if(/<\/?[a-z][\s\S]*>/i.test(raw)){
  // Preserve legacy rich text only after sanitizing it through an allow-list.
  notesEditor.clipboard.dangerouslyPasteHTML(sanitizeNotesHtml(raw));
 }else{notesEditor.setText(raw);}
}
function getNotesEditorHtml(){return notesEditor?notesEditor.root.innerHTML:'';}
function sanitizeNotesHtml(input){
 const parsed=new DOMParser().parseFromString(String(input??''),'text/html');
 const allowed=new Set(['P','BR','STRONG','B','EM','I','U','S','DEL','UL','OL','LI','H1','H2','H3','BLOCKQUOTE','A','SPAN','SUB','SUP']);
 parsed.body.querySelectorAll('*').forEach(el=>{
  if(!allowed.has(el.tagName)){el.replaceWith(...el.childNodes);return;}
  [...el.attributes].forEach(attr=>{
   if(el.tagName==='A'&&attr.name==='href'){
    try{const u=new URL(attr.value,location.href);if(!['http:','https:','mailto:'].includes(u.protocol))el.removeAttribute('href');else el.setAttribute('href',u.href)}catch(_){el.removeAttribute('href')}
   }else if(el.tagName==='A'&&attr.name==='target'&&attr.value==='_blank'){}else el.removeAttribute(attr.name);
  });
  if(el.tagName==='A'&&el.hasAttribute('href')){el.setAttribute('target','_blank');el.setAttribute('rel','noopener noreferrer')}
 });
 return parsed.body.innerHTML;
}
settings.designers=settings.designers||[];
settings.requestSources=Array.isArray(settings.requestSources)&&settings.requestSources.length?settings.requestSources:['Asana','Email','Chat'];
settings.defaultRequestSource=settings.defaultRequestSource||'Asana';
if(!settings.requestSources.includes(settings.defaultRequestSource))settings.defaultRequestSource='Asana';

const now=()=>new Date().toISOString(),today=()=>dateKey(new Date()),dateKey=d=>{let x=new Date(d);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0')};
// MySQL DATETIME values are returned without a timezone but represent the UTC instant originally saved by the app. Parse those values as UTC so synchronization cannot age NEW tags by the user's local UTC offset.
const taskCreatedTimestamp=value=>{if(!value)return NaN;const raw=String(value).trim();let normalized=raw;if(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(raw))normalized=raw.replace(' ','T')+'Z';else if(/^\d{4}-\d{2}-\d{2}T/.test(raw)&&!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw))normalized=raw+'Z';return Date.parse(normalized)};
const fmt=v=>v?new Date(v).toLocaleString(undefined,{year:'numeric',month:'short',day:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';

const shortDate=v=>v?new Date(v+'T12:00:00').toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'}):'—';
function saveServerState(){if(!currentUser)return;const state={tasks,settings,activity,archives};apiRequest('state',{method:'POST',body:JSON.stringify({state})}).then(()=>{activeTaskSyncSignature=JSON.stringify(tasks);}).catch(err=>{console.error(err);alert('Database save failed: '+err.message);});}
function logActivity(action,task,details=''){activity.unshift({id:crypto.randomUUID(),at:now(),user:currentUser?.displayName||'System',action,task:task?.name||'—',taskId:task?.id||'',details});if(activity.length>5000)activity=activity.slice(0,5000);}

function activeTaskTypes(){return Array.isArray(settings.taskTypes)&&settings.taskTypes.length?settings.taskTypes:['Open House Flyer','Just Listed Flyer','Business Card','Postcard','Brochures','Open House Sign','For Sale Sign','Custom Marketing Materials']}
function renderTaskTypeChecks(selected=[]){const el=$('typeChecks');if(!el)return;const chosen=selected.length?selected:[...el.querySelectorAll('input:checked')].map(x=>x.value);el.innerHTML=activeTaskTypes().map(x=>`<label class="check"><input type="checkbox" value="${esc(x)}" ${chosen.includes(x)?'checked':''}> ${esc(x)}</label>`).join('')}
function renderTaskTypes(){const el=$('taskTypeRows');if(!el)return;el.innerHTML=activeTaskTypes().map((x,i)=>`<tr><td>${esc(x)}</td><td><button class="btn light small" onclick="editTaskType(${i})">Edit</button> <button class="btn danger small" onclick="removeTaskType(${i})">Remove</button></td></tr>`).join('')||'<tr><td colspan="2" class="empty">No task types configured.</td></tr>'}
function addTaskType(){const name=$('newTaskType').value.trim();if(!name)return alert('Enter a graphic task type.');if(activeTaskTypes().some(x=>x.toLowerCase()===name.toLowerCase()))return alert('That graphic task type already exists.');settings.taskTypes=[...activeTaskTypes(),name];$('newTaskType').value='';renderTaskTypes();renderTaskTypeChecks();populateTaskLogTypeFilter();saveServerState()}
function editTaskType(i){const old=activeTaskTypes()[i];if(!old)return;const name=prompt('Edit graphic task type:',old);if(name===null)return;const next=name.trim();if(!next)return alert('Task type cannot be blank.');if(activeTaskTypes().some((x,j)=>j!==i&&x.toLowerCase()===next.toLowerCase()))return alert('That graphic task type already exists.');settings.taskTypes=activeTaskTypes().map((x,j)=>j===i?next:x);tasks.forEach(t=>{t.types=(t.types||[]).map(x=>x===old?next:x)});logActivity('Graphic task type renamed',null,old+' → '+next);renderTaskTypes();renderTaskTypeChecks();populateTaskLogTypeFilter();saveServerState()}
function removeTaskType(i){const name=activeTaskTypes()[i];if(!name)return;if(activeTaskTypes().length===1)return alert('At least one graphic task type must remain.');if(!confirm('Are you sure you want to remove “'+name+'” from available Graphic Task Types? Existing task history will be preserved.'))return;settings.taskTypes=activeTaskTypes().filter((x,j)=>j!==i);logActivity('Graphic task type removed',null,name);renderTaskTypes();renderTaskTypeChecks();populateTaskLogTypeFilter();saveServerState()}
function activeRequestSources(){return settings.requestSources||['Asana','Email','Chat']}
function populateRequestSourceSelect(selected){let el=$('requestChannel');if(!el)return;let value=selected===undefined?(el.value||settings.defaultRequestSource):selected;el.innerHTML='<option value="">Select request source</option>'+activeRequestSources().map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');if(value&&!activeRequestSources().includes(value))el.insertAdjacentHTML('beforeend',`<option value="${esc(value)}">${esc(value)} (previous record)</option>`);el.value=value||''}
function renderRequestSources(){if(!$('requestSourceRows'))return;$('requestSourceRows').innerHTML=activeRequestSources().map(x=>`<tr><td>${esc(x)}</td><td>${x===settings.defaultRequestSource?'<span class="pill done">Default</span>':'—'}</td><td>${x===settings.defaultRequestSource?'<span class="hint">Default option</span>':`<button class="btn light small" onclick="setDefaultRequestSource('${esc(x)}')">Set Default</button>`} ${activeRequestSources().length>1?`<button class="btn danger small" onclick="removeRequestSource('${esc(x)}')">Remove</button>`:''}</td></tr>`).join('')}
function addRequestSource(){let name=$('newRequestSource').value.trim();if(!name)return alert('Enter a request source.');if(activeRequestSources().some(x=>x.toLowerCase()===name.toLowerCase()))return alert('That request source already exists.');settings.requestSources.push(name);$('newRequestSource').value='';saveServerState();renderRequestSources();populateRequestSourceSelect()}
function setDefaultRequestSource(name){if(!activeRequestSources().includes(name))return;settings.defaultRequestSource=name;saveServerState();renderRequestSources();$('defaultRequestSource').value=name;populateRequestSourceSelect(name)}
function removeRequestSource(name){if(name===settings.defaultRequestSource)return alert('Choose another default before removing this source.');if(tasks.some(t=>t.requestChannel===name))return alert('This source is used by existing tasks. Keep it to preserve reporting history.');if(!confirm('Are you sure you want to remove “'+name+'” from Request Source options?'))return;settings.requestSources=settings.requestSources.filter(x=>x!==name);saveServerState();renderRequestSources();populateRequestSourceSelect()}
function renderRequestSourceSettings(){renderRequestSources();let el=$('defaultRequestSource');if(el){el.innerHTML=activeRequestSources().map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');el.value=settings.defaultRequestSource}}
function activeDesigners(){return (settings.designers||[]).filter(x=>x.active!==false)}
function populateDesignerSelect(selected=''){let el=$('assigned');if(!el)return;el.innerHTML='<option value="">Select designer / staff</option>'+activeDesigners().map(x=>`<option>${esc(x.name)}</option>`).join('');if(selected&&!activeDesigners().some(x=>x.name===selected))el.insertAdjacentHTML('beforeend',`<option>${esc(selected)}</option>`);el.value=selected}
function renderDesignerDirectory(){if(!$('designerDirectoryRows'))return;$('designerDirectoryRows').innerHTML=settings.designers.length?settings.designers.map(x=>`<tr><td>${esc(x.name)}</td><td>${x.active===false?'Inactive':'Active'}</td><td><button class="btn light small" onclick="renameDesigner('${x.id}')">Rename</button> <button class="btn light small" onclick="toggleDesigner('${x.id}')">${x.active===false?'Activate':'Deactivate'}</button></td></tr>`).join(''):'<tr><td colspan="3" class="empty">No designers added.</td></tr>'}
function addDesigner(){let name=$('newDesigner').value.trim();if(!name)return;if(settings.designers.some(x=>x.name.toLowerCase()===name.toLowerCase()))return alert('Name already exists.');settings.designers.push({id:crypto.randomUUID(),name,active:true});$('newDesigner').value='';saveServerState();renderDesignerDirectory();populateDesignerSelect()}
function renameDesigner(id){let x=settings.designers.find(v=>v.id===id);if(!x)return;let n=prompt('Rename designer:',x.name);if(!n||!n.trim())return;let old=x.name;x.name=n.trim();tasks.forEach(t=>{if(t.assigned===old)t.assigned=x.name});logActivity('Designer renamed',null,old+' → '+x.name);saveServerState();renderDesignerDirectory();populateDesignerSelect()}
function toggleDesigner(id){let x=settings.designers.find(v=>v.id===id);if(x){x.active=x.active===false;saveServerState();renderDesignerDirectory();populateDesignerSelect()}}
function renderUsers(){if(!$('userRows'))return;$('userRows').innerHTML=users.map(u=>`<tr><td>${esc(u.displayName)}</td><td>${esc(u.username)}</td><td>${u.role}</td><td>${u.active?'Active':'Inactive'}</td><td><button class="btn light small" onclick="toggleUser('${u.id}')">${u.active?'Deactivate':'Activate'}</button></td></tr>`).join('')||'<tr><td colspan="5" class="empty">No accounts.</td></tr>'}
async function addUser(){let displayName=$('userDisplayName').value.trim(),username=$('userUsername').value.trim(),password=$('userPassword').value,role=$('userRole').value;if(!displayName||!username||password.length<12)return alert('Enter a name, username and password of at least 12 characters.');try{await apiRequest('users',{method:'POST',body:JSON.stringify({displayName,username,password,role})});users=(await apiRequest('users')).users||[];if(role==='Designer'&&!settings.designers.some(x=>x.name.toLowerCase()===displayName.toLowerCase()))settings.designers.push({id:crypto.randomUUID(),name:displayName,active:true});logActivity('Account created',null,username+' ('+role+')');saveServerState();renderUsers();renderDesignerDirectory();populateDesignerSelect();$('userDisplayName').value=$('userUsername').value=$('userPassword').value=''}catch(e){alert(e.message)}}
async function toggleUser(id){let u=users.find(x=>x.id===id);if(!u)return;if(u.id===currentUser.id)return alert('You cannot deactivate your own active session.');try{await apiRequest('user-status',{method:'POST',body:JSON.stringify({id,active:!u.active})});users=(await apiRequest('users')).users||[];renderUsers()}catch(e){alert(e.message)}}
function isAdmin(){return currentUser?.role==='Admin'}
function applyRoleUI(){document.querySelectorAll('[data-page="settings"]').forEach(x=>x.classList.toggle('hidden',!isAdmin()));populateDesignerSelect(isAdmin()?'':currentUser?.displayName||'');if(!isAdmin()&&currentUser){let el=$('assigned');el.innerHTML=`<option>${esc(currentUser.displayName)}</option>`;el.value=currentUser.displayName}}
const API_URL='/api';let csrfToken='';
// jQuery AJAX client for the Cloudflare Worker API.
async function apiRequest(action,options={}){
 const method=(options.method||'GET').toUpperCase();
 const headers={...(options.headers||{})};
 if(method!=='GET'&&csrfToken)headers['X-CSRF-Token']=csrfToken;
 try{
  const data=await $.ajax({url:API_URL+'?action='+encodeURIComponent(action),dataType:'json',method,cache:false,timeout:30000,contentType:'application/json; charset=utf-8',headers,data:options.body===undefined?undefined:options.body,xhrFields:{withCredentials:true}});
  if(data?.ok===false)throw new Error(data.error||'Unable to contact the server.');
  return data;
 }catch(xhr){if(xhr instanceof Error)throw xhr;throw new Error(xhr?.responseJSON?.error||xhr?.statusText||'Unable to contact the server.');}
}
function authenticate(){ $('authTitle').textContent='Creative Desk Sign In';$('authHelp').textContent='Sign in with your assigned Creative Desk account.';$('authSubmit').textContent='Sign In';$('authGate').classList.remove('hidden'); }
async function loadServerState(){const result=await apiRequest('state');const state=result.state||{};tasks=Array.isArray(state.tasks)?state.tasks:[];settings=state.settings||settings;activity=Array.isArray(state.activity)?state.activity:[];archives=Array.isArray(state.archives)?state.archives:[];if(isAdmin()){try{const u=await apiRequest('users');users=u.users||[]}catch(e){users=[]}}else{users=[]}settings.designers=Array.isArray(settings.designers)?settings.designers:[];settings.taskTypes=Array.isArray(settings.taskTypes)&&settings.taskTypes.length?settings.taskTypes:['Open House Flyer','Just Listed Flyer','Business Card','Postcard','Brochures','Open House Sign','For Sale Sign','Custom Marketing Materials'];renderTaskTypeChecks();settings.requestSources=Array.isArray(settings.requestSources)&&settings.requestSources.length?settings.requestSources:['Asana','Email','Chat'];settings.defaultRequestSource=settings.defaultRequestSource||'Asana';}
async function authSubmit(){const button=$('authSubmit');button.disabled=true;$('authError').textContent='';try{const result=await apiRequest('login',{method:'POST',body:JSON.stringify({username:$('loginUser').value.trim(),password:$('loginPass').value})});currentUser=result.user;csrfToken=result.csrfToken||'';if($('reportPreparedBy')&&!$('reportPreparedBy').value)$('reportPreparedBy').value=currentUser.displayName||'';await loadServerState();$('authGate').classList.add('hidden');$('clock').textContent='Signed in: '+currentUser.displayName+' · '+currentUser.role;applyRoleUI();populateDesignerSelect();renderAll();runWeeklyAutomation();}catch(error){$('authError').textContent=error.message||'Sign in failed.';}finally{button.disabled=false;}}
async function signOut(){try{await apiRequest('logout',{method:'POST',body:'{}'});}catch(e){}currentUser=null;location.replace('/login');}
function requireAdmin(){if(!isAdmin()){alert('Admin access required.');showPage('dashboard');return false}return true}
function renderActivity(){let q=($('activitySearch')?.value||'').toLowerCase();$('activityRows').innerHTML=activity.filter(a=>(a.user+' '+a.action+' '+a.task+' '+a.details).toLowerCase().includes(q)).slice(0,300).map(a=>`<tr><td>${fmt(a.at)}</td><td>${esc(a.user)}</td><td>${esc(a.action)}</td><td>${esc(a.task)}</td><td>${esc(a.details)}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No activity recorded.</td></tr>'}
function mondayOf(d){let x=new Date(d);x.setHours(12,0,0,0);x.setDate(x.getDate()-((x.getDay()+6)%7));return x}
function weekKey(d){return dateKey(mondayOf(d))}
function buildArchive(from,to,automatic=false){let key=from+'_'+to;if(archives.some(a=>a.key===key))return false;let list=rangeTasks(from,to),done=list.filter(t=>t.status==='Completed').length,prints=list.filter(t=>t.printRequested),pieces=prints.reduce((n,t)=>n+(+t.pieces||0),0);let record={key,from,to,createdAt:now(),automatic,createdBy:currentUser?.displayName||'System',total:list.length,completed:done,open:list.length-done,printRequests:prints.length,printed:prints.filter(t=>['Printed','Delivered / Picked Up'].includes(t.printStatus)).length,pieces,taskIds:list.map(t=>t.id),tasksSnapshot:list.map(t=>({...t})),summary:`${list.length} tasks received; ${done} completed; ${list.length-done} open; ${prints.length} print requests; ${pieces} print pieces.`};archives.unshift(record);logActivity('Weekly report archived',null,`${from} to ${to} · ${record.summary}`);saveServerState();renderArchives();return true}
function runWeeklyAutomation(){let todayDate=new Date(),thisMonday=mondayOf(todayDate),targetMonday=new Date(thisMonday);if(todayDate.getDay()!==5)targetMonday.setDate(targetMonday.getDate()-7);let targetFriday=new Date(targetMonday);targetFriday.setDate(targetFriday.getDate()+4);buildArchive(dateKey(targetMonday),dateKey(targetFriday),true)}
function renderArchives(){if(!$('archiveRows'))return;$('archiveRows').innerHTML=archives.length?`<table><thead><tr><th>Week</th><th>Tasks</th><th>Completed</th><th>Print Requests</th><th>Pieces</th><th>Archived</th><th>Type</th></tr></thead><tbody>${archives.map(a=>`<tr><td>${shortDate(a.from)} – ${shortDate(a.to)}</td><td>${a.total}</td><td>${a.completed}</td><td>${a.printRequests}</td><td>${a.pieces.toLocaleString()}</td><td>${fmt(a.createdAt)}</td><td>${a.automatic?'Automatic':'Manual'}</td></tr>`).join('')}</tbody></table>`:'<div class="empty">No weekly reports archived yet.</div>'}
function renderAdmin(){if(!isAdmin())return;renderDesignerDirectory();renderTaskTypes();renderRequestSourceSettings();renderUsers();renderArchives();renderActivity()}

function persist(){saveServerState();renderAll()}
function showPage(p){document.querySelectorAll('.page').forEach(x=>x.classList.toggle('active',x.id===p));document.querySelectorAll('.nav button').forEach(x=>x.classList.toggle('active',x.dataset.page===p));$('pageTitle').textContent=({dashboard:'Overview & Summary',tasks:'Task Register',newtask:$('editId').value?'Edit Task':'New Task',reports:'Weekly Reports',settings:'Admin Settings'})[p];if(p==='tasks'){populateTaskLogTypeFilter();renderTasks();}if(p==='settings'){if(!requireAdmin())return;renderAdmin()}window.scrollTo(0,0)}
document.querySelectorAll('.nav button').forEach(b=>b.onclick=()=>showPage(b.dataset.page));
function clock(){
 const now=new Date();
 $('clock').textContent=now.toLocaleString(undefined,{weekday:'long',year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
 const zones=[{id:'cal',tz:'America/Los_Angeles'},{id:'ph',tz:'Asia/Manila'}];
 const getParts=(date,tz)=>{const parts=new Intl.DateTimeFormat('en-US',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(date);return Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));};
 const offset=(date,tz)=>{const p=getParts(date,tz);return Math.round((Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)-date.getTime())/60000);};
 zones.forEach(({id,tz})=>{
  const time=$(`${id}Time`),date=$(`${id}Date`),off=$(`${id}Offset`);
  const parts=getParts(now,tz);
  const display=new Intl.DateTimeFormat('en-US',{timeZone:tz,hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:true}).format(now).split(' ');
  time.innerHTML=display[0]+' <small>'+display[1]+'</small>';
  date.textContent=new Intl.DateTimeFormat('en-US',{timeZone:tz,weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(now);
  const mins=offset(now,tz),sign=mins>=0?'+':'−',abs=Math.abs(mins);
  off.textContent='UTC'+sign+String(Math.floor(abs/60)).padStart(2,'0')+':'+String(abs%60).padStart(2,'0');
  if(id==='cal')$('calZone').textContent=new Intl.DateTimeFormat('en-US',{timeZone:tz,timeZoneName:'short'}).formatToParts(now).find(p=>p.type==='timeZoneName')?.value||'PT';
 });
 const diff=offset(now,'Asia/Manila')-offset(now,'America/Los_Angeles'),hours=Math.floor(Math.abs(diff)/60),minutes=Math.abs(diff)%60;
 const direction=diff>=0?'ahead of':'behind';
 $('timeDifference').textContent='Philippines is '+hours+(hours===1?' hour':' hours')+(minutes?' '+minutes+' minutes':'')+' '+direction+' California';
 $('differenceDetail').textContent='When it is '+new Intl.DateTimeFormat('en-US',{timeZone:'America/Los_Angeles',hour:'numeric',minute:'2-digit',hour12:true}).format(now)+' in California, it is '+new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Manila',hour:'numeric',minute:'2-digit',hour12:true}).format(now)+' in the Philippines.';
}
clock();setInterval(clock,1000);
function setWeek(fromId,toId,offset=0){let d=new Date();let day=(d.getDay()+6)%7;d.setDate(d.getDate()-day+offset*7);let a=dateKey(d);d.setDate(d.getDate()+6);$(fromId).value=a;$(toId).value=dateKey(d)}
$('thisWeek').onclick=()=>{setWeek('dateFrom','dateTo');applyDates()};$('allDates').onclick=()=>{$('dateFrom').value='';$('dateTo').value='';applyDates()};$('applyDates').onclick=applyDates;
function rangeTasks(from,to){return tasks.filter(t=>{let d=t.requestDate||dateKey(t.createdAt);return(!from||d>=from)&&(!to||d<=to)})}
function applyDates(){let a=$('dateFrom').value,b=$('dateTo').value;if(a&&b&&a>b){alert('Start date must be on or before end date.');return}let list=rangeTasks(a,b);$('rangeLabel').textContent=a||b?`Showing tasks requested ${a?'from '+shortDate(a):'up to'} ${b?(a?'through ':'')+shortDate(b):''}.`:'Showing all tasks.';renderDashboard(list)}
function bar(label,n,max){return `<div class="barrow"><span>${esc(label)}</span><div class="track"><div class="fill" style="width:${max?Math.max(0,n/max*100):0}%"></div></div><b>${n}</b></div>`}
function countBy(list,key){let m={};list.forEach(t=>{let k=key(t)||'Not specified';m[k]=(m[k]||0)+1});return Object.entries(m).sort((a,b)=>b[1]-a[1])}
function renderDashboard(list=rangeTasks($('dateFrom').value,$('dateTo').value)){
 const from=$('dateFrom').value,to=$('dateTo').value;
 const inPeriod=d=>(!from||d>=from)&&(!to||d<=to);
 const completedInPeriod=tasks.filter(t=>t.status==='Completed'&&t.completedDate&&inPeriod(t.completedDate));
 const openNow=tasks.filter(t=>t.status!=='Completed');
 const overdueNow=openNow.filter(t=>t.dueDate&&t.dueDate<today());
 const reviewNow=openNow.filter(t=>t.status==='For Review');
 const turnaround=completedInPeriod.map(t=>{let a=t.requestDate||dateKey(t.createdAt),b=t.completedDate;if(!a||!b)return null;let n=Math.round((new Date(b+'T12:00:00')-new Date(a+'T12:00:00'))/86400000);return n>=0?n:null}).filter(x=>x!==null);
 const dueCompleted=completedInPeriod.filter(t=>t.dueDate),onTime=dueCompleted.filter(t=>t.completedDate<=t.dueDate).length;
 const revisions=list.reduce((n,t)=>n+(Number(t.revisionCount)||0),0);
 let total=list.length,completed=list.filter(t=>t.status==='Completed').length,printed=list.filter(t=>t.printRequested&&['Printed','Delivered / Picked Up'].includes(t.printStatus)).length,printReq=list.filter(t=>t.printRequested).length,pieces=list.reduce((n,t)=>n+(t.printRequested?Number(t.pieces)||0:0),0),overdue=list.filter(t=>t.dueDate&&t.dueDate<today()&&t.status!=='Completed').length;
 $('kTotal').textContent=total;$('kProgress').textContent=list.filter(t=>t.status==='In Progress').length;$('kComplete').textContent=completed;$('kRate').textContent=(total?Math.round(completed/total*100):0)+'%';$('kPrint').textContent=printReq;$('kPrinted').textContent=printed;$('kPieces').textContent=pieces.toLocaleString();$('kOverdue').textContent=overdue;$('statusCount').textContent=total+' tasks';
 $('kReceived').textContent=total;$('kCompletedPeriod').textContent=completedInPeriod.length;$('kOpenNow').textContent=openNow.length;
 $('kTurnaround').textContent=turnaround.length?(turnaround.reduce((a,b)=>a+b,0)/turnaround.length).toFixed(1)+' days':'—';
 $('kOnTime').textContent=dueCompleted.length?Math.round(onTime/dueCompleted.length*100)+'%':'—';
 $('kReview').textContent=reviewNow.length;$('kOverdueExec').textContent=overdueNow.length;$('kRevisions').textContent=revisions;
 let statuses=['Not Started','In Progress','For Review','Completed'];$('statusBars').innerHTML=statuses.map(x=>bar(x,list.filter(t=>t.status===x).length,total)).join('')||'<div class="empty">No tasks in this period.</div>';
 let cm={};list.forEach(t=>(t.types||[]).forEach(x=>cm[x]=(cm[x]||0)+1));let cvals=Object.entries(cm).sort((a,b)=>b[1]-a[1]);$('categoryBars').innerHTML=cvals.length?cvals.map(([k,v])=>bar(k,v,Math.max(...cvals.map(x=>x[1])))).join(''):'<div class="empty">No category data.</div>';
 let days=[];if(from&&to){let d=new Date(from+'T12:00:00'),end=new Date(to+'T12:00:00');let diff=Math.round((end-d)/86400000);if(diff<=30){for(;d<=end;d.setDate(d.getDate()+1)){let k=dateKey(d);days.push({key:k,label:d.toLocaleDateString(undefined,{month:'numeric',day:'numeric'})})}}}
 if(!days.length){for(let i=6;i>=0;i--){let d=new Date();d.setDate(d.getDate()-i);let k=dateKey(d);days.push({key:k,label:d.toLocaleDateString(undefined,{weekday:'short'})})}}
 let maxFlow=Math.max(1,...days.map(x=>Math.max(list.filter(t=>(t.requestDate||dateKey(t.createdAt))===x.key).length,completedInPeriod.filter(t=>t.completedDate===x.key).length)));
 $('flowBars').innerHTML=days.map(x=>{let r=list.filter(t=>(t.requestDate||dateKey(t.createdAt))===x.key).length,c=completedInPeriod.filter(t=>t.completedDate===x.key).length;return `<div style="display:grid;grid-template-columns:42px 1fr 1fr 24px;gap:7px;align-items:center;margin:9px 0;font-size:10px"><span>${x.label}</span><div class="track"><div class="fill" style="width:${r/maxFlow*100}%"></div></div><div class="track"><div class="fill" style="width:${c/maxFlow*100}%;background:#45464a"></div></div><b>${r}/${c}</b></div>`}).join('')+`<div class="hint">Gold = received · Charcoal = completed</div>`;
 let staff=[...new Set([...list.map(t=>t.assigned),...completedInPeriod.map(t=>t.assigned)].filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 $('designerPerformance').innerHTML=staff.length?staff.map(name=>{let assigned=list.filter(t=>t.assigned===name).length,done=completedInPeriod.filter(t=>t.assigned===name).length,open=tasks.filter(t=>t.assigned===name&&t.status!=='Completed').length;return `<div style="margin:10px 0"><div style="display:flex;justify-content:space-between;gap:8px;font-size:11px"><b>${esc(name)}</b><span>${assigned} received · ${done} completed · ${open} open now</span></div>${bar('Assigned',assigned,Math.max(1,...staff.map(n=>list.filter(t=>t.assigned===n).length)))}</div>`}).join(''):'<div class="empty">No designer assignments in this period.</div>';
 let company=list.filter(t=>t.printRequested&&t.payer==='Company').length,agent=list.filter(t=>t.printRequested&&t.payer==='Agent').length,awaiting=list.filter(t=>t.printRequested&&!['Printed','Delivered / Picked Up'].includes(t.printStatus)).length;
 $('printBars').innerHTML=bar('Print requests',printReq,total)+bar('Printed / delivered',printed,printReq)+bar('Awaiting print',awaiting,printReq)+bar('Company-paid',company,printReq)+bar('Agent-paid',agent,printReq)+`<div class="hint" style="margin-top:10px">Total print pieces: <b>${pieces.toLocaleString()}</b></div>`;
 let staffCounts=countBy(list,t=>t.assigned);$('designerBars').innerHTML=staffCounts.length?staffCounts.map(([k,v])=>bar(k,v,total)).join(''):'<div class="empty">No designer assignments yet.</div>';
 let agents=countBy(list,t=>t.client);$('agentBars').innerHTML=agents.length?agents.slice(0,8).map(([k,v])=>bar(k,v,total)).join(''):'<div class="empty">No agent/client records yet.</div>';
 const insights=[];
 if(total===0)insights.push(['No requests in period','No tasks were received during the selected period. Confirm the reporting dates or review another period.']);
 else {insights.push(['Incoming demand',`${total} requests were received during the selected period. ${completedInPeriod.length} tasks were completed based on their completion dates.`]);}
 if(overdueNow.length)insights.push(['Overdue attention',`${overdueNow.length} open task(s) are past their due date. Review owners and revised delivery commitments.`]);
 if(reviewNow.length)insights.push(['Review bottleneck',`${reviewNow.length} task(s) are awaiting review. Follow up on approvals and client feedback.`]);
 if(dueCompleted.length)insights.push(['Delivery reliability',`${Math.round(onTime/dueCompleted.length*100)}% of completed tasks with due dates were delivered on time (${onTime}/${dueCompleted.length}).`]);
 if(turnaround.length)insights.push(['Turnaround',`Average request-to-completion time was ${(turnaround.reduce((a,b)=>a+b,0)/turnaround.length).toFixed(1)} calendar days for ${turnaround.length} completed task(s) with valid dates.`]);
 if(awaiting)insights.push(['Print follow-up',`${awaiting} print request(s) have not reached Printed or Delivered / Picked Up status.`]);
 if(!insights.length)insights.push(['Next step','Add task records with request dates, due dates, completion dates, and designer assignments to build management insights.']);
 $('managementInsights').innerHTML=insights.map(([h,d])=>`<div class="insight"><strong>${esc(h)}</strong>${esc(d)}</div>`).join('');
 $('recentRows').innerHTML=list.slice().sort((a,b)=>(b.updatedAt||'').localeCompare(a.updatedAt||'')).slice(0,8).map(t=>`<tr><td>${esc(t.name)}</td><td>${esc(t.client||'—')}</td><td>${esc((t.types||[]).join(', '))}</td><td>${pill(t.status)}</td><td>${fmt(t.updatedAt)}</td></tr>`).join('')||'<tr><td colspan="5" class="empty">No tasks recorded for this period.</td></tr>';
}
function pill(s){const cls=s==='Completed'?'done':s==='In Progress'?'work':s==='For Review'?'review':s==='Cancelled'?'cancelled':s==='Not Started'?'notstarted':'';return `<span class="pill ${cls}">${esc(s||'—')}</span>`}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
$('printRequested').onchange=e=>document.querySelectorAll('.printFields').forEach(x=>x.classList.toggle('hidden',!e.target.checked));
function resetForm(){$('taskForm').reset();setNotesEditor('');$('editId').value='';$('requestDate').value=today();populateRequestSourceSelect(settings.defaultRequestSource);$('formTitle').textContent='Create Task Record';$('saveBtn').textContent='Save Task';$('editBackBtn').hidden=true;document.querySelectorAll('.printFields').forEach(x=>x.classList.add('hidden'))}
$('taskForm').onsubmit=e=>{e.preventDefault();if(!isAdmin())$('assigned').value=currentUser.displayName;let types=[...document.querySelectorAll('#typeChecks input:checked')].map(x=>x.value);if(!types.length){alert('Select at least one graphic task type.');return}let id=$('editId').value,old=tasks.find(t=>t.id===id),pr=$('printRequested').checked;if(pr&&(!Number($('pieces').value)||Number($('pieces').value)<1)){alert('Enter the number of print pieces.');return}if(pr&&!$('payer').value){alert('Select the printing payer.');return}
let rec={id:id||crypto.randomUUID(),name:$('taskName').value.trim(),client:$('client').value.trim(),assigned:$('assigned').value.trim(),requestDate:$('requestDate').value||today(),dueDate:$('dueDate').value,completedDate:$('completedDate').value,types,printRequested:pr,pieces:pr?Number($('pieces').value):0,payer:pr?$('payer').value:'',printStatus:pr?$('printStatus').value:'N/A',status:$('status').value,priority:$('priority').value,requestChannel:$('requestChannel').value,revisionCount:Number($('revisionCount').value)||0,notes:getNotesEditorHtml(),createdAt:old?.createdAt||now(),updatedAt:now()};if(rec.status==='Completed'&&!rec.completedDate)rec.completedDate=today();if(old){tasks=tasks.map(t=>t.id===id?rec:t);logActivity('Task updated',rec,`Status: ${old.status} → ${rec.status}; designer: ${old.assigned||'Unassigned'} → ${rec.assigned||'Unassigned'}; print: ${old.printStatus||'N/A'} → ${rec.printStatus||'N/A'}; revisions: ${rec.revisionCount}`)}else{tasks.unshift(rec);logActivity('Task created',rec,`Assigned to ${rec.assigned||'Unassigned'}; status ${rec.status}`)}persist();resetForm();showPage('tasks')};
function editTask(id){let t=tasks.find(x=>x.id===id);if(!t)return;if(!isAdmin()&&t.assigned!==currentUser?.displayName)return alert('You can only update tasks assigned to your account.');showPage('newtask');$('editId').value=t.id;$('formTitle').textContent='Edit Task Record';$('saveBtn').textContent='Update Task';$('editBackBtn').hidden=false;populateDesignerSelect(t.assigned||'');populateRequestSourceSelect(t.requestChannel||'');['taskName:name','client:client','assigned:assigned','requestDate:requestDate','dueDate:dueDate','completedDate:completedDate','status:status','priority:priority','requestChannel:requestChannel','revisionCount:revisionCount'].forEach(pair=>{let [a,b]=pair.split(':');$(a).value=t[b]??''});setNotesEditor(t.notes||'');document.querySelectorAll('#typeChecks input').forEach(x=>x.checked=(t.types||[]).includes(x.value));$('printRequested').checked=!!t.printRequested;document.querySelectorAll('.printFields').forEach(x=>x.classList.toggle('hidden',!t.printRequested));$('pieces').value=t.pieces||'';$('payer').value=t.payer||'';$('printStatus').value=t.printStatus==='N/A'?'Not Started':t.printStatus}
function deleteTask(id){let t=tasks.find(x=>x.id===id);if(!t)return;if(confirm('Are you sure you want to permanently delete the task “'+(t.name||'Untitled Task')+'”? This action cannot be undone.')){logActivity('Task deleted',t,'Task record removed');tasks=tasks.filter(t=>t.id!==id);persist()}}
function taskNoteHtml(value){
 const raw=String(value??'');
 if(!raw.trim())return '<span class="muted">No task details or progress notes have been added.</span>';
 if(/<\/?[a-z][\s\S]*>/i.test(raw)){
  const safe=sanitizeNotesHtml(raw),doc=new DOMParser().parseFromString(safe,'text/html');
  const walker=doc.createTreeWalker(doc.body,NodeFilter.SHOW_TEXT);const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
  nodes.forEach(node=>{if(node.parentElement?.closest('a'))return;const text=node.nodeValue||'',re=/(https?:\/\/[^\s<]+)/gi;let match,last=0,frag=document.createDocumentFragment();while((match=re.exec(text))){frag.append(document.createTextNode(text.slice(last,match.index)));let url=match[0],clean=url.replace(/[),.;!?]+$/,''),tail=url.slice(clean.length);try{const parsed=new URL(clean);if(!['http:','https:'].includes(parsed.protocol))throw new Error('scheme');const a=document.createElement('a');a.href=parsed.href;a.target='_blank';a.rel='noopener noreferrer';a.textContent=clean;frag.append(a);if(tail)frag.append(document.createTextNode(tail));last=match.index+url.length}catch(_){frag.append(document.createTextNode(url));last=match.index+url.length}}if(last){frag.append(document.createTextNode(text.slice(last)));node.replaceWith(frag)}});
  return doc.body.innerHTML;
 }
 const escaped=esc(raw);
 const linked=escaped.replace(/(https?:\/\/[^\s<]+)/gi,(url)=>{const clean=url.replace(/[),.;!?]+$/,'');const suffix=url.slice(clean.length);return `<a href="${clean}" target="_blank" rel="noopener noreferrer">${clean}</a>${suffix}`;});
 return linked.replace(/\r\n|\r|\n/g,'<br>');
}
function viewTaskDetails(id){
 const t=tasks.find(x=>String(x.id)===String(id));if(!t)return;
 $('taskDetailTitle').textContent=t.name||'Untitled Task';
 const fields=[
 ['Agent / Client',t.client],['Assigned Designer',t.assigned],['Graphic Type(s)',(t.types||[]).join(', ')],
 ['Status',t.status],['Priority',t.priority||'Normal'],['Request Date',t.requestDate],
 ['Due Date',t.dueDate],['Completed Date',t.completedDate],['Request Source',t.requestChannel],
 ['Print Requested',t.printRequested?'Yes':'No'],
 ...(t.printRequested?[['Print Quantity',t.pieces||'—'],['Payer',t.payer||'—'],['Print Status',t.printStatus||'—']]:[]),
 ['Revision Count',t.revisionCount??0],['Created',t.createdAt],['Last Updated',t.updatedAt]
 ];
 $('taskDetailFields').innerHTML=fields.map(([label,value])=>`<div class="task-detail-item"><label>${esc(label)}</label><div>${esc(value===undefined||value===null||value===''?'—':String(value))}</div></div>`).join('');
 $('taskDetailNotes').innerHTML=taskNoteHtml(t.notes);
 const modal=$('taskDetailBackdrop');modal.classList.add('open');modal.setAttribute('aria-hidden','false');document.body.style.overflow='hidden';
 const close=modal.querySelector('.task-modal-close');if(close)close.focus();
}
function closeTaskDetails(){
 const modal=$('taskDetailBackdrop');if(!modal)return;modal.classList.remove('open');modal.setAttribute('aria-hidden','true');document.body.style.overflow='';
}
// Close Task Details only when the backdrop itself is clicked; clicks inside the dialog do nothing.
document.addEventListener('click',event=>{
 const backdrop=$('taskDetailBackdrop');
 if(backdrop && backdrop.classList.contains('open') && event.target===backdrop){
  closeTaskDetails();
 }
});
function renderTasks(){
 const q=$('search').value.trim().toLowerCase(),st=$('filterStatus').value,pr=$('filterPrint').value,d=$('filterDesigner').value.trim().toLowerCase(),ty=$('filterType').value,priority=$('filterPriority').value,from=$('filterFrom').value,to=$('filterTo').value,sort=$('taskSort').value;
 let rows=tasks.filter(t=>(isAdmin()||t.assigned===currentUser?.displayName))
 .filter(t=>(!q||(t.name+' '+t.client+' '+t.assigned+' '+(t.types||[]).join(' ')).toLowerCase().includes(q))&&(!st||t.status===st)&&(!d||(t.assigned||'').toLowerCase().includes(d))&&(!ty||(t.types||[]).includes(ty))&&(!priority||(t.priority||'Normal')===priority)&&(!(t.requestDate||'')||(!from||(t.requestDate||'')>=from)&&(!to||(t.requestDate||'')<=to))&&(!pr||(pr==='requested'&&t.printRequested)||(pr==='none'&&!t.printRequested)||(pr!=='requested'&&pr!=='none'&&t.printStatus===pr)));
 const rank={Urgent:0,High:1,Normal:2},statusRank={'Not Started':0,'In Progress':1,'For Review':2,'Completed':3,'Cancelled':4};
 rows.sort((a,b)=>{const ad=a.dueDate||'9999-12-31',bd=b.dueDate||'9999-12-31',as=statusRank[a.status]??99,bs=statusRank[b.status]??99;switch(sort){case'workflow':return (as-bs)||(rank[a.priority||'Normal']-rank[b.priority||'Normal'])||ad.localeCompare(bd);case'due_asc':return ad.localeCompare(bd);case'due_desc':return bd.localeCompare(ad);case'newest':return (b.requestDate||b.createdAt||'').localeCompare(a.requestDate||a.createdAt||'');case'oldest':return (a.requestDate||a.createdAt||'').localeCompare(b.requestDate||b.createdAt||'');case'updated':return (b.updatedAt||'').localeCompare(a.updatedAt||'');case'status':return (as-bs)||(a.status||'').localeCompare(b.status||'');case'status_desc':return (bs-as)||(b.status||'').localeCompare(a.status||'');default:return (rank[a.priority||'Normal']-rank[b.priority||'Normal'])||ad.localeCompare(bd)||(a.requestDate||'').localeCompare(b.requestDate||'')}});
 $('taskMatchCount').textContent=rows.length;$('taskActiveCount').textContent=rows.filter(t=>!['Completed','Cancelled'].includes(t.status)).length;$('taskReviewCount').textContent=rows.filter(t=>t.status==='For Review').length;$('taskOverdueCount').textContent=rows.filter(t=>!['Completed','Cancelled'].includes(t.status)&&t.dueDate&&t.dueDate<today()).length;
 const statusControl=t=>`<select class="inline-status-select" aria-label="Change status for ${esc(t.name)}" onclick="event.stopPropagation()" onchange="event.stopPropagation();changeTaskStatus('${t.id}',this.value)"><option value="Not Started" ${t.status==='Not Started'?'selected':''}>⚪ Not Started</option><option value="In Progress" ${t.status==='In Progress'?'selected':''}>🔵 In Progress</option><option value="For Review" ${t.status==='For Review'?'selected':''}>🟠 For Review</option><option value="Completed" ${t.status==='Completed'?'selected':''}>🟢 Completed</option><option value="Cancelled" ${t.status==='Cancelled'?'selected':''}>🔴 Cancelled</option></select>`;
 const rowHtml=(t,editable=false)=>{const createdMs=taskCreatedTimestamp(t.createdAt);const isNewTask=Number.isFinite(createdMs)&&createdMs<=Date.now()&&(Date.now()-createdMs)<8*60*60*1000;return `<tr data-task-row onclick="viewTaskDetails('${t.id}')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();viewTaskDetails('${t.id}')}" tabindex="0" aria-label="View task: ${esc(t.name)}"><td><b>${esc(t.name)}</b>${isNewTask?'<span class="new-task-tag">New</span>':''}<br><span class="muted">${esc(t.client||'No agent/client')}</span></td><td>${esc((t.types||[]).join(', '))}</td><td>${esc(t.assigned||'—')}</td><td>${editable?statusControl(t):pill(t.status)}</td><td>${esc(t.priority||'Normal')}</td><td>${shortDate(t.dueDate)}</td>${editable?'':`<td>${fmt(t.updatedAt)}</td>`}<td><button class="btn gold small" onclick="event.stopPropagation();viewTaskDetails('${t.id}')">View</button> <button class="btn light small" onclick="event.stopPropagation();editTask('${t.id}')">Edit</button> ${isAdmin()?`<button class="btn danger small" onclick="event.stopPropagation();deleteTask('${t.id}')">Delete</button>`:''}</td></tr>`};
 const completed=rows.filter(t=>t.status==='Completed'),active=rows.filter(t=>t.status!=='Completed');
 $('taskRows').innerHTML=active.length?active.map(t=>rowHtml(t,true)).join(''):'<tr><td colspan="7" class="empty">No active task records match your filters.</td></tr>';
 $('completedTaskRows').innerHTML=completed.length?completed.map(t=>rowHtml(t,false)).join(''):'<tr><td colspan="8" class="empty">No completed tasks match your filters.</td></tr>';
}
async function changeTaskStatus(id,nextStatus){
 const allowed=['Not Started','In Progress','For Review','Completed','Cancelled'];
 if(!allowed.includes(nextStatus))return;
 const task=tasks.find(t=>t.id===id);if(!task)return;
 const previous=task.status;if(previous===nextStatus)return;
 const previousCompletedDate=task.completedDate||'';
 task.status=nextStatus;task.updatedAt=now();
 if(nextStatus==='Completed'){if(!task.completedDate)task.completedDate=today();}
 else if(previous==='Completed'){task.completedDate='';}
 logActivity('Task status changed',task,previous+' → '+nextStatus);
 persist();
}
// Expire New tags in-place at the eight-hour mark while the page remains open.
setInterval(()=>{document.querySelectorAll('.new-task-tag').forEach(tag=>{const row=tag.closest('tr');const taskId=row?.getAttribute('onclick')?.match(/viewTaskDetails\('([^']+)'\)/)?.[1];const task=tasks.find(item=>item.id===taskId);const created=taskCreatedTimestamp(task?.createdAt);if(!Number.isFinite(created)||Date.now()-created>=8*60*60*1000)tag.remove()})},60000);
function toggleStatusSort(){const el=$('taskSort');el.value=el.value==='status'?'status_desc':'status';renderTasks()}
function resetTaskFilters(){['search','filterStatus','filterPrint','filterDesigner','filterType','filterPriority','filterFrom','filterTo'].forEach(id=>$(id).value='');$('taskSort').value='workflow';renderTasks()}
function populateTaskLogTypeFilter(){const el=$('filterType');if(!el)return;const selected=el.value,types=[...new Set([...(settings.taskTypes||[]).filter(x=>typeof x==='string'&&x.trim()),...tasks.flatMap(t=>t.types||[])])].sort((a,b)=>a.localeCompare(b));el.innerHTML='<option value="">All categories</option>'+types.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');if(types.includes(selected))el.value=selected}
['search','filterStatus','filterPrint','filterDesigner','filterType','filterPriority','filterFrom','filterTo','taskSort'].forEach(id=>$(id).addEventListener(id==='search'||id==='filterDesigner'?'input':'change',renderTasks));
function exportCSV(){let h=['Task Name','Agent / Client','Assigned To','Request Date','Due Date','Completion Date','Graphic Types','Task Status','Priority','Print Requested','Print Pieces','Payer','Print Status','Request Source','Revision Count','Notes','Created At','Updated At'];let rows=tasks.map(t=>[t.name,t.client,t.assigned,t.requestDate,t.dueDate,t.completedDate,(t.types||[]).join('; '),t.status,t.priority,t.printRequested?'Yes':'No',t.pieces,t.payer,t.printStatus,t.requestChannel,t.revisionCount,t.notes,t.createdAt,t.updatedAt]);let csv=[h,...rows].map(r=>r.map(v=>'"'+String(v??'').replace(/"/g,'""')+'"').join(',')).join('\r\n'),a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='C21-Masters-Creative-Desk-Tasks.csv';a.click();URL.revokeObjectURL(a.href)}
function generateReport(from,to){
 if(from&&to&&from>to){alert('Start date must be on or before end date.');return}
 const list=rangeTasks(from,to), total=list.length, todayKey=today();
 const completed=list.filter(t=>t.status==='Completed');
 const completedInPeriod=list.filter(t=>t.status==='Completed'&&t.completedDate&&t.completedDate>=from&&t.completedDate<=to);
 const open=list.filter(t=>!['Completed','Cancelled'].includes(t.status));
 const cancelled=list.filter(t=>t.status==='Cancelled');
 const inProgress=list.filter(t=>t.status==='In Progress');
 const review=list.filter(t=>t.status==='For Review');
 const notStarted=list.filter(t=>t.status==='Not Started');
 const overdue=open.filter(t=>t.dueDate&&t.dueDate<todayKey);
 const dueSoon=open.filter(t=>t.dueDate&&t.dueDate>=todayKey&&t.dueDate<=dateKey(new Date(Date.now()+3*86400000)));
 const highPriority=open.filter(t=>['High','Urgent','Critical'].includes(String(t.priority||'').trim()));
 const eligible=completed.filter(t=>t.dueDate&&t.completedDate);
 const onTime=eligible.filter(t=>t.completedDate<=t.dueDate);
 const late=eligible.length-onTime.length;
 const onTimeRate=eligible.length?Math.round(onTime.length/eligible.length*100):null;
 const pr=list.filter(t=>t.printRequested), printed=pr.filter(t=>['Printed','Delivered / Picked Up'].includes(t.printStatus));
 const awaiting=pr.filter(t=>!['Printed','Delivered / Picked Up'].includes(t.printStatus));
 const pieces=pr.reduce((n,t)=>n+(Number(t.pieces)||0),0);
 const company=pr.filter(t=>t.payer==='Company'), agent=pr.filter(t=>t.payer==='Agent');
 const types={};list.forEach(t=>(t.types||[]).forEach(x=>types[x]=(types[x]||0)+1));
 const topTypes=Object.entries(types).sort((a,b)=>b[1]-a[1]);
 const staff=countBy(list,t=>t.assigned);
 const completedByStaff=countBy(completed,t=>t.assigned);
 const prepared=$('reportPreparedBy').value.trim()||(currentUser&&currentUser.displayName)||'Not specified';
 const submitted=$('reportSubmittedTo').value.trim()||'Team Leader & Management';
 const periodLabel=`${shortDate(from)} — ${shortDate(to)}`;
 $('reportPeriod').textContent=`${periodLabel} · Generated ${new Date().toLocaleString()}`;
 $('reportMeta').innerHTML=`<div><b>SUBMITTED TO</b><span>${esc(submitted)}</span></div><div><b>PREPARED BY</b><span>${esc(prepared)}</span></div><div><b>REPORTING PERIOD</b><span>${esc(periodLabel)}</span></div><div><b>REPORT STATUS</b><span>Management Review</span></div>`;
 $('rReceived').textContent=total;$('rCompleted').textContent=completedInPeriod.length;$('rOpen').textContent=open.length;$('rRate').textContent=(total?Math.round(completed.length/total*100):0)+'%';
 const completionRate=total?Math.round(completed.length/total*100):0;
 const highlights=`During the reporting period, the team received ${total} request(s). ${completedInPeriod.length} task(s) were recorded as completed within the period. At report generation, ${open.length} task(s) remain active and ${cancelled.length} are cancelled. The current completed share of the reporting-period request cohort is ${completionRate}%. ${overdue.length?overdue.length+' overdue task(s) require follow-up.':'No overdue active tasks are recorded.'}`;
 $('reportHighlights').textContent=highlights;
 $('reportDelivery').innerHTML=`<ul><li><b>On-time completion:</b> ${onTimeRate===null?'Not available — no completed tasks have both due and completion dates.':onTimeRate+'% ('+onTime.length+' of '+eligible.length+' eligible completed tasks)'}</li><li><b>Completed after due date:</b> ${late}</li><li><b>Completed in period:</b> ${completedInPeriod.length}</li><li><b>Overdue active tasks:</b> ${overdue.length}</li><li><b>Due within 3 days:</b> ${dueSoon.length}</li></ul>`;
 $('reportStatus').innerHTML=`<ul><li><b>Not Started:</b> ${notStarted.length}</li><li><b>In Progress:</b> ${inProgress.length}</li><li><b>For Review:</b> ${review.length}</li><li><b>Completed:</b> ${completed.length}</li><li><b>Cancelled:</b> ${cancelled.length}</li><li><b>High / urgent active priority:</b> ${highPriority.length}</li></ul>`;
 const riskItems=[...overdue.map(t=>`OVERDUE · ${t.name} — due ${shortDate(t.dueDate)} · ${t.assigned||'Unassigned'}`),...highPriority.map(t=>`PRIORITY · ${t.name} — ${t.priority} · ${t.status}`),...dueSoon.map(t=>`DUE SOON · ${t.name} — due ${shortDate(t.dueDate)}`)];
 $('reportRisks').innerHTML=riskItems.length?'<ul>'+riskItems.map(x=>`<li>${esc(x)}</li>`).join('')+'</ul>':'<p>No overdue, high-priority or near-term deadline items were identified from the recorded task data.</p>';
 $('reportPrint').innerHTML=`<ul><li><b>Print requests:</b> ${pr.length}</li><li><b>Total pieces:</b> ${pieces.toLocaleString()}</li><li><b>Printed / delivered:</b> ${printed.length}</li><li><b>Awaiting print completion:</b> ${awaiting.length}</li><li><b>Company-paid requests:</b> ${company.length} (${company.reduce((n,t)=>n+(Number(t.pieces)||0),0).toLocaleString()} pcs)</li><li><b>Agent-paid requests:</b> ${agent.length} (${agent.reduce((n,t)=>n+(Number(t.pieces)||0),0).toLocaleString()} pcs)</li></ul>`;
 $('reportRows').innerHTML=list.length?list.map(t=>`<tr><td>${esc(t.name)}</td><td>${esc(t.client||'—')}</td><td>${esc((t.types||[]).join(', '))}</td><td>${esc(t.assigned||'—')}</td><td>${esc(t.status)}</td><td>${esc(t.priority||'Normal')}</td><td>${shortDate(t.requestDate||dateKey(t.createdAt))}</td><td>${shortDate(t.dueDate)}</td><td>${shortDate(t.completedDate)}</td><td>${t.printRequested?Number(t.pieces||0).toLocaleString():'—'}</td></tr>`).join(''):'<tr><td colspan="10" class="empty">No tasks in this reporting period.</td></tr>';
 $('reportCategories').innerHTML=topTypes.map(([k,v])=>bar(k,v,Math.max(1,...topTypes.map(x=>x[1])))).join('')||'<div class="hint">No category data.</div>';
 $('reportStaff').innerHTML=staff.length?'<div class="tablewrap"><table><thead><tr><th>Designer / Staff</th><th>Assigned Requests</th><th>Completed</th><th>Active</th></tr></thead><tbody>'+staff.map(([name,n])=>{const d=completedByStaff.find(x=>x[0]===name);const active=list.filter(t=>(t.assigned||'Not specified')===name&&!['Completed','Cancelled'].includes(t.status)).length;return `<tr><td>${esc(name)}</td><td>${n}</td><td>${d?d[1]:0}</td><td>${active}</td></tr>`}).join('')+'</tbody></table></div>':'<div class="hint">No designer assignment data.</div>';
 reportText=`C21 MASTERS — CREATIVE DESK\nWEEKLY MANAGEMENT & OPERATIONS REPORT\nReporting Period: ${periodLabel}\nSubmitted To: ${submitted}\nPrepared By: ${prepared}\nGenerated: ${new Date().toLocaleString()}\n\n1. EXECUTIVE SUMMARY\n${highlights}\n\n2. DELIVERY PERFORMANCE\nCompleted in period: ${completedInPeriod.length}\nOn-time completion: ${onTimeRate===null?'Not available':onTimeRate+'% ('+onTime.length+'/'+eligible.length+')'}\nCompleted late: ${late}\nOverdue active: ${overdue.length}\nDue within 3 days: ${dueSoon.length}\n\n3. WORKLOAD & STATUS\nNot Started: ${notStarted.length}\nIn Progress: ${inProgress.length}\nFor Review: ${review.length}\nCompleted: ${completed.length}\nCancelled: ${cancelled.length}\nHigh / urgent active: ${highPriority.length}\n\n4. MANAGEMENT ATTENTION\n${riskItems.join('\n')||'No flagged risks based on recorded task data.'}\n\n5. PRINT PRODUCTION\nPrint requests: ${pr.length}\nTotal pieces: ${pieces}\nPrinted / delivered: ${printed.length}\nAwaiting print: ${awaiting.length}\nCompany-paid: ${company.length}\nAgent-paid: ${agent.length}\n\n6. STAFF WORKLOAD\n${staff.map(([name,n])=>`${name}: ${n} assigned; ${(completedByStaff.find(x=>x[0]===name)||[name,0])[1]} completed`).join('\n')||'No assignments recorded.'}\n\n7. REQUEST CATEGORY BREAKDOWN\n${topTypes.map(([name,n])=>`${name}: ${n}`).join('\n')||'No categories recorded.'}\n\n8. TASK DETAIL\n${list.map(t=>`${t.name} | ${t.client||'—'} | ${(t.types||[]).join(', ')} | ${t.assigned||'Unassigned'} | ${t.status} | ${t.priority||'Normal'} | Due ${t.dueDate||'—'} | Completed ${t.completedDate||'—'}`).join('\n')||'No tasks.'}\n\nMETHODOLOGY\nRequests are grouped by request date. Completed-in-period uses recorded completion dates. On-time rate includes completed tasks with both due and completion dates.`;
}
$('buildReport').onclick=()=>generateReport($('reportFrom').value,$('reportTo').value);$('reportThisWeek').onclick=()=>{setWeek('reportFrom','reportTo');generateReport($('reportFrom').value,$('reportTo').value)};$('reportLastWeek').onclick=()=>{setWeek('reportFrom','reportTo',-1);generateReport($('reportFrom').value,$('reportTo').value)};$('copyReport').onclick=async()=>{if(!reportText){alert('Generate a report first.');return}try{await navigator.clipboard.writeText(reportText);alert('Report summary copied.')}catch(e){alert('Clipboard access is unavailable in this browser.')}}; 
$('addDesigner').onclick=()=>{if(requireAdmin())addDesigner()};$('addTaskType').onclick=()=>{if(requireAdmin())addTaskType()};$('addRequestSource').onclick=()=>{if(requireAdmin())addRequestSource()};$('saveDefaultRequestSource').onclick=()=>{if(requireAdmin())setDefaultRequestSource($('defaultRequestSource').value)};$('addUser').onclick=()=>{if(requireAdmin())addUser()};$('activitySearch').addEventListener('input',renderActivity);$('archiveNow').onclick=()=>{if(!requireAdmin())return;let a=mondayOf(new Date()),b=new Date(a);b.setDate(b.getDate()+4);if(buildArchive(dateKey(a),dateKey(b),false))alert('Current week archived.');else alert('This week already has an archived report.')};
$('backupJson').onclick=()=>{if(!requireAdmin())return;let data={app:'C21 Masters Creative Desk',version:4,exportedAt:now(),tasks,settings,users,activity,archives};let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.download='C21-Masters-Creative-Desk-Backup-'+today()+'.json';a.click();URL.revokeObjectURL(a.href)};
$('importJsonBtn').onclick=()=>{if(requireAdmin())$('importJsonFile').click()};
$('importJsonFile').onchange=async e=>{try{let d=JSON.parse(await e.target.files[0].text());if(!Array.isArray(d.tasks)||!d.settings||!Array.isArray(d.users))throw Error();if(!confirm('Replace all local tasks, accounts, settings, activity and report archives?'))return;tasks=d.tasks;settings=d.settings;users=d.users;activity=d.activity||[];archives=d.archives||[];saveServerState();renderAll();renderAdmin();alert('Backup restored. Please sign in again if needed.')}catch(err){alert('Invalid backup file.')}e.target.value=''};
function applyTheme(mode){const light=mode==='light';document.documentElement.dataset.theme=light?'light':'dark';const b=$('themeToggleBtn');if(b){b.textContent=light?'☾ Dark Mode':'☼ Light Mode';b.setAttribute('aria-pressed',String(light));b.title=light?'Switch to the dark luxury appearance':'Switch to the warm light appearance';}try{localStorage.setItem('c21CreativeDeskTheme',light?'light':'dark')}catch(e){}}
let savedTheme='dark';try{savedTheme=localStorage.getItem('c21CreativeDeskTheme')||'dark'}catch(e){}applyTheme(savedTheme);
$('themeToggleBtn').onclick=()=>applyTheme(document.documentElement.dataset.theme==='light'?'dark':'light');
$('authSubmit').onclick=authSubmit;$('signOutBtn').onclick=signOut;$('loginPass').addEventListener('keydown',e=>{if(e.key==='Enter')authSubmit()});$('loginUser').addEventListener('keydown',e=>{if(e.key==='Enter')$('loginPass').focus()});

let activeTaskSyncTimer=null,activeTaskSyncBusy=false,activeTaskSyncSignature='';
function setTaskSyncState(state){const el=$('taskLiveSync');if(!el)return;el.className='task-live-sync '+(state==='offline'?'offline':state==='syncing'?'syncing':'');el.innerHTML=state==='offline'?'<i></i> OFFLINE':state==='syncing'?'<i></i> SYNCING':'<i></i> LIVE';}
async function syncActiveTaskRegister(){
 if(!currentUser||activeTaskSyncBusy||document.hidden)return;
 activeTaskSyncBusy=true;setTaskSyncState('syncing');
 try{
  const result=await apiRequest('state');
  const remoteTasks=Array.isArray(result.state?.tasks)?result.state.tasks:[];
  const signature=JSON.stringify(remoteTasks);
  if(!activeTaskSyncSignature){activeTaskSyncSignature=signature;}
  else if(signature!==activeTaskSyncSignature){
   tasks=remoteTasks;
   activeTaskSyncSignature=signature;
   if($('tasks').classList.contains('active'))renderTasks();
  }
  setTaskSyncState('online');
 }catch(error){console.warn('Active Task Register synchronization failed:',error);setTaskSyncState('offline');}
 finally{activeTaskSyncBusy=false;}
}
function startActiveTaskRegisterSync(){
 if(activeTaskSyncTimer)clearInterval(activeTaskSyncTimer);
 activeTaskSyncSignature=JSON.stringify(tasks);
 setTaskSyncState('online');
 activeTaskSyncTimer=setInterval(syncActiveTaskRegister,5000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&$('tasks').classList.contains('active'))syncActiveTaskRegister();});
}
function renderAll(){populateDesignerSelect();populateRequestSourceSelect();applyDates();if($('tasks').classList.contains('active'))renderTasks();if($('settings').classList.contains('active'))renderAdmin()}
$('requestDate').value=today();setWeek('dateFrom','dateTo');applyDates();setWeek('reportFrom','reportTo');generateReport($('reportFrom').value,$('reportTo').value);apiRequest('me').then(async result=>{if(result.authenticated&&result.user){currentUser=result.user;csrfToken=result.csrfToken||'';await loadServerState();$('clock').textContent='Signed in: '+currentUser.displayName+' · '+currentUser.role;applyRoleUI();populateDesignerSelect();renderAll();startActiveTaskRegisterSync();runWeeklyAutomation();}else{location.replace('/login');}}).catch(()=>location.replace('/login'));renderDesignerDirectory();renderUsers();renderArchives();
