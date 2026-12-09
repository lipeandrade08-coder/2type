const {test}=require('node:test');
const assert=require('node:assert/strict');
const handler=require('../api/crm.js');
const uid='00000000-0000-0000-0000-000000000001';
const id='00000000-0000-0000-0000-000000000002';
const origin='https://crm.example.test';
const jwt='tokentest.tokentest.tokentest';
const cookie='__Secure-2type-crm='+jwt;
async function run(method,url,opts={}){
 const headers={'content-type':'application/json',origin,...opts.headers};
 if(opts.auth)headers.cookie=cookie;
 const res={headers:{},setHeader(k,v){this.headers[k]=v;},end(v){this.payload=JSON.parse(v);}};
 await handler({method,url,headers,body:opts.body},res);
 return res;
}
test('CRM API: acesso, autorização e captação',async()=>{
 Object.assign(process.env,{SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',SUPABASE_SECRET_KEY:'sb_secret_test',CRM_ORIGINS:origin,CRM_CAPTURE_ENABLED:'1'});
 let role='employee';const calls=[];
 const original=global.fetch;
 global.fetch=async (uri,opts)=>{
  const u=new URL(uri);calls.push({u,opts});const data=opts.body?JSON.parse(opts.body):{};
  if(u.pathname.includes('/auth/')) {assert.equal(data.password,' senha ');return Response.json({access_token:jwt,expires_in:3600});}
  if(u.pathname.endsWith('/crm_members'))return Response.json(role?[{user_id:uid,role,display_name:'Pessoa teste'}]:[]);
  if(u.pathname.endsWith('/crm_tasks'))return Response.json(u.searchParams.get('id')==='eq.'+id?[]:[{id,...data}]);
  if(u.pathname.endsWith('/crm_leads'))return opts.headers.apikey==='sb_secret_test'?new Response(null,{status:201}):Response.json([{id,...data}]);
  throw new Error('unexpected path');
 };
 try{
  let r=await run('GET','/api/crm');assert.equal(r.statusCode,401);assert.equal(calls.length,0);
  r=await run('POST','/api/crm?action=login',{body:{email:'a@b.cc',password:' senha '}});assert.equal(r.statusCode,200);
  assert.match(r.headers['Set-Cookie'],/HttpOnly; Secure; SameSite=Strict/);
  assert.equal(r.payload.access_token,undefined);
  r=await run('GET','/api/crm',{auth:true});assert.equal(r.statusCode,403);
  r=await run('GET','/api/crm?action=team',{auth:true});assert.equal(r.statusCode,403);
  r=await run('GET','/api/crm?action=tasks',{auth:true});assert.equal(r.statusCode,200);assert.equal(calls.at(-1).opts.headers.Authorization,'Bearer '+jwt);
  r=await run('PATCH','/api/crm?action=tasks&id='+id,{auth:true,body:{status:'done',assignee_id:id}});assert.equal(r.statusCode,403);
  r=await run('PATCH','/api/crm?action=tasks&id='+id,{auth:true,body:{status:'done'}});assert.equal(r.statusCode,404);
  const draft={title:'Compromisso fictício',assignee_id:uid,kind:'appointment',due_at:'2026-12-10T15:00:00.000Z',status:'open'};
  r=await run('POST','/api/crm?action=tasks',{auth:true,body:draft});assert.equal(r.statusCode,403);
  role='admin';
  r=await run('POST','/api/crm?action=tasks',{auth:true,body:draft});assert.equal(r.statusCode,201);assert.equal(r.payload.task.kind,'appointment');
  r=await run('GET','/api/crm',{auth:true});assert.equal(r.statusCode,200);
  r=await run('POST','/api/crm',{auth:true,body:{name:'Contato',stage:'proposal',amount_cents:150000,follow_up:'2026-12-14'}});assert.equal(r.statusCode,201);
  r=await run('POST','/api/crm',{auth:true,body:{name:'Contato',follow_up:'2026-02-30'}});assert.equal(r.statusCode,400);
  role=null;
  r=await run('GET','/api/crm?action=tasks',{auth:true});assert.equal(r.statusCode,403);
  const input={id,name:'Contato teste',email:'a@b.cc',source:'Teste',message:'Mensagem fictícia'};
  r=await run('POST','/api/crm?action=capture',{headers:{origin:'https://outro.example.test'},body:input});assert.equal(r.statusCode,403);
  r=await run('POST','/api/crm?action=capture',{body:{...input,email:'invalid'}});assert.equal(r.statusCode,400);
  r=await run('POST','/api/crm?action=capture',{body:{...input,stage:'won'}});assert.equal(r.statusCode,201);
  assert.equal(r.payload.saved,true);
  const db=JSON.parse(calls.at(-1).opts.body);
  assert.equal(db.channel,'website');assert.equal(db.stage,undefined);assert.equal(db.id,id);
  process.env.CRM_CAPTURE_ENABLED='0';
  r=await run('POST','/api/crm?action=capture',{body:input});assert.equal(r.statusCode,503);
 } finally {global.fetch=original;}
});
