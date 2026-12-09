'use strict';
const $=id=>document.getElementById(id);
const stages={new:'Entrada',contact:'Em contato',proposal:'Proposta enviada',negotiation:'Negociação',won:'Fechado',lost:'Perdido'};
const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const stamp=new Intl.DateTimeFormat('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Sao_Paulo'});
const day=new Intl.DateTimeFormat('fr-CA',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'America/Sao_Paulo'});
let leads=[],tasks=[],team=[],profile=null,editing=null,editingTask=null,offset=0;
let epoch=0;
function element(tag,text,cls) {const el=document.createElement(tag);if(text!=null)el.textContent=text;if(cls)el.className=cls;return el;}
function options(select,items){select.replaceChildren(...items.map(([v,t])=>new Option(t,v)));}
options($('stage'),Object.entries(stages)); options($('filter'),[['','Todas'],...Object.entries(stages)]);
function status(message=''){$('status').textContent=message;}
async function api(action='',method='GET',data,params={}) {
 const query=new URLSearchParams(params);if(action)query.set('action',action);
 const res=await fetch('/api/crm?'+query,{method,headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data),cache:'no-store'});
 let value;try{value=await res.json();}catch{throw new Error('O serviço do CRM não respondeu.');}
 if(!res.ok) throw Object.assign(new Error(value.error??'Não foi possível continuar.'),{status:res.status});
 return value;
}
function locked(message=''){
 epoch++;profile=null;leads=[];tasks=[];team=[];offset=0;editing=null;editingTask=null;
 $('board').replaceChildren();$('tasks').replaceChildren();$('login').reset();$('lead-form').reset();$('task-form').reset();
 $('message').textContent='';$('editor-status').textContent='';$('task-status').textContent='';
 for(const id of ['workspace','agenda','logout','assignee-filter-wrap','add-task','more']) $(id).hidden=true;
 for(const id of ['editor','task-editor']) if($(id).open)$(id).close();
 $('entry').hidden=false;status(message);
}
function handle(e,target='status'){
 if(e.status===401 && profile){locked('Sua sessão expirou. Entre novamente.');return;}
 if(target==='status')status(e.message);else $(target).textContent=e.message;
}
function renderLeads(){
 const dayNow=day.format(new Date()), active=leads.filter(l=>!['won','lost'].includes(l.stage));
 $('active').textContent=active.length;$('due').textContent=active.filter(l=>l.follow_up&&l.follow_up<=dayNow).length;
 $('total').textContent=currency.format(active.reduce((n,l)=>n+(l.amount_cents??0),0)/100);
 const search=$('search').value.trim().toLocaleLowerCase('pt-BR'),filter=$('filter').value;
 const matching=leads.filter(l=>[l.name,l.company,l.service,l.email].join(' ').toLocaleLowerCase('pt-BR').includes(search));
 const board=$('board');board.dataset.filtered=Boolean(filter);board.replaceChildren();
 for(const [key,label] of Object.entries(stages)){
  if(filter&&key!==filter)continue;
  const col=element('section',null,'column'), header=element('h2',label), list=matching.filter(l=>l.stage===key);
  header.append(element('span',list.length));col.append(header);
  if(!list.length)col.append(element('p','Nenhum contato','empty'));
  for(const l of list){
   const card=element('button',null,'lead');card.type='button';
   card.append(element('strong',l.name));
   const info=[l.company,l.service,l.channel==='website'?'Veio pelo site':''].filter(Boolean).join(' · ');
   if(info)card.append(element('small',info));
   if(l.amount_cents!=null)card.append(element('small',currency.format(l.amount_cents/100)));
   if(l.follow_up)card.append(element('small','Retorno: '+l.follow_up.split('-').reverse().join('/'),active.includes(l)&&l.follow_up<=dayNow?'late':''));
   card.addEventListener('click',()=>editLead(l));col.append(card);
  }
  board.append(col);
 }
}
function editLead(lead){
 editing=lead?.id??null;const form=$('lead-form');form.reset();$('editor-title').textContent=editing?'Editar contato':'Novo contato';
 for(const name of ['name','company','email','phone','service','source','stage','follow_up','notes']) if(lead?.[name]!=null)form.elements.namedItem(name).value=lead[name];
 if(lead?.amount_cents!=null)form.elements.namedItem('amount').value=(lead.amount_cents/100).toFixed(2);
 $('received').hidden=!lead?.message;$('message').textContent=lead?.message??'';$('editor-status').textContent='';$('editor').showModal();
}
function localValue(value){
 if(!value)return '';
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).formatToParts(new Date(value));
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}
function editTask(task){
 editingTask=task?.id??null;const form=$('task-form');form.reset();$('task-editor-title').textContent=editingTask?'Editar demanda ou compromisso':'Atribuir demanda ou compromisso';
 for(const name of ['title','assignee_id','kind','status','details']) if(task?.[name]!=null)form.elements.namedItem(name).value=task[name];
 if(task)form.elements.namedItem('due_at').value=localValue(task.due_at);
 $('task-status').textContent='';$('task-editor').showModal();
}
function renderTasks(){
 const container=$('tasks');container.replaceChildren();
 const wanted=$('task-filter').value, owner=$('assignee-filter').value;
 const selected=tasks.filter(t=>(wanted==='all'||t.status===wanted)&&(!owner||owner===t.assignee_id));
 if(!selected.length){container.append(element('p','Nenhum item nesta visão.','empty'));return;}
 for(const t of selected){
  const view=element('article',null,'task'),label=t.kind==='appointment'?'Compromisso':'Demanda';
  view.append(element('small',label+' · '+(t.status==='done'?'Concluído':'Em aberto')),element('h2',t.title),element('p',stamp.format(new Date(t.due_at))+' • horário de Brasília'));
  const member=team.find(m=>m.user_id===t.assignee_id);
  if(member)view.append(element('p','Responsável: '+member.display_name));
  if(t.details)view.append(element('p',t.details));
  const actions=element('div',null,'task-actions'), toggle=element('button',t.status==='done'?'Reabrir':'Marcar como concluído','quiet');
  toggle.type='button';toggle.addEventListener('click',async()=>{
   toggle.disabled=true;const run=epoch;
   try{const {task}=await api('tasks','PATCH',{status:t.status==='done'?'open':'done'},{id:t.id});if(run===epoch){status('Situação atualizada.');tasks=tasks.map(v=>v.id===task.id?task:v);renderTasks();}}
   catch(e){if(run===epoch)handle(e);}finally{toggle.disabled=false;}
  });actions.append(toggle);
  if(profile?.role==='admin'){const edit=element('button','Editar','quiet');edit.type='button';edit.addEventListener('click',()=>editTask(t));actions.append(edit);}
  view.append(actions);container.append(view);
 }
}
async function loadLeads(reset=false){
 const run=epoch;if(reset){leads=[];offset=0;}
 const result=await api('','GET',undefined,{offset});
 if(run!==epoch)return;
 leads=leads.concat(result.leads);offset+=result.leads.length;$('more').hidden=!result.more;renderLeads();
}
async function load(){
 const run=++epoch;
 try{
  const user=(await api('profile')).profile;
  if(run!==epoch)return;
  profile=user;
  const taskResult=await api('tasks');
  if(run!==epoch)return;
  tasks=taskResult.tasks;
  if(taskResult.more)status('Mostrando os primeiros 500 itens da agenda.');
  if(user.role==='admin'){
   const {team:members}=await api('team');
   if(run!==epoch)return;
   team=members;options($('assignee'),[['','Selecione'],...team.map(m=>[m.user_id,m.display_name])]);
   options($('assignee-filter'),[['','Todos'],...team.map(m=>[m.user_id,m.display_name])]);
   await loadLeads(true);if(run!==epoch)return;
   $('workspace').hidden=false;$('add-task').hidden=false;$('assignee-filter-wrap').hidden=false;
  }else{
   options($('assignee-filter'),[['','Meus itens']]);
  }
  $('agenda-sub').textContent=user.role==='admin'?'Distribua o trabalho e acompanhe a agenda da equipe.':'Olá, '+user.display_name+'. Aqui estão os itens atribuídos a você.';
  $('entry').hidden=true;$('logout').hidden=false;$('agenda').hidden=false;renderTasks();
 }catch(e){if(run===epoch)locked(e.status===401?'':e.message);}
}
$('login').addEventListener('submit',async ev=>{
 ev.preventDefault();const button=ev.target.querySelector('button');button.disabled=true;status('');
 try{await api('login','POST',Object.fromEntries(new FormData(ev.target)));ev.target.reset();await load();}
 catch(e){handle(e);}finally{button.disabled=false;}
});
$('logout').addEventListener('click',async()=>{
 const b=$('logout');b.disabled=true;
 try{await api('logout','POST');locked('Você saiu do CRM.');}catch(e){handle(e);}finally{b.disabled=false;}
});
$('add').addEventListener('click',()=>editLead());
$('close').addEventListener('click',()=>$('editor').close());
$('add-task').addEventListener('click',()=>editTask());
$('close-task').addEventListener('click',()=>$('task-editor').close());
$('filter').addEventListener('change',renderLeads);$('search').addEventListener('input',renderLeads);
$('task-filter').addEventListener('change',renderTasks);$('assignee-filter').addEventListener('change',renderTasks);
$('more').addEventListener('click',async()=>{const b=$('more');b.disabled=true;try{await loadLeads();}catch(e){handle(e);}finally{b.disabled=false;}});
$('lead-form').addEventListener('submit',async ev=>{
 ev.preventDefault();const button=ev.target.querySelector('button');button.disabled=true;$('editor-status').textContent='';
 const data=Object.fromEntries(new FormData(ev.target)), id=editing, run=epoch;
 data.amount_cents=data.amount===''?null:Math.round(Number(data.amount)*100);delete data.amount;
 try{
  const {lead}=await api('',id?'PATCH':'POST',data,id?{id}:{});
  if(run!==epoch)return;
  $('editor').close();status('Contato salvo.');if(id){leads=leads.map(l=>l.id===id?lead:l);renderLeads();}else await loadLeads(true);
 }catch(e){if(run===epoch)handle(e,$('editor').open?'editor-status':'status');}finally{button.disabled=false;}
});
$('task-form').addEventListener('submit',async ev=>{
 ev.preventDefault();const button=ev.target.querySelector('button');button.disabled=true;$('task-status').textContent='';
 const data=Object.fromEntries(new FormData(ev.target)), id=editingTask, run=epoch;
 try{
  const local=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(data.due_at);
  if(!local)throw new Error('Informe a data e o horário de Brasília.');
  data.due_at=new Date(data.due_at+':00-03:00').toISOString();
  const {task}=await api('tasks',id?'PATCH':'POST',data,id?{id}:{});
  if(run!==epoch)return;
  tasks=(id?tasks.map(t=>t.id===id?task:t):[...tasks,task]).sort((a,b)=>Date.parse(a.due_at)-Date.parse(b.due_at));
  $('task-editor').close();renderTasks();status('Item salvo.');
 }catch(e){if(run===epoch)handle(e,'task-status');}finally{button.disabled=false;}
});
load();
