const STAGES = new Set(['new','contact','proposal','negotiation','won','lost']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLS = 'id,created_at,name,company,email,phone,service,source,channel,stage,amount_cents,follow_up,message,notes';
const COOKIE = '__Secure-2type-crm';
function err(status,message) { return Object.assign(new Error(message),{status}); }
function field(body,key,max,required=false) {
  if (body[key]!=null && typeof body[key]!=='string') throw err(400,'Revise os campos preenchidos.');
  const v=(body[key]??'').trim();
  if(v.length>max || required && !v) throw err(400,'Revise os campos preenchidos.');
  return v;
}
function fields(body,capture=false) {
  const lead={name:field(body,'name',120,true),company:field(body,'company',160),email:field(body,'email',254,capture),service:field(body,'service',100),source:field(body,'source',100)};
  if(lead.email && !EMAIL.test(lead.email)) throw err(400,'Informe um e-mail válido.');
  if(capture) {
    if(!UUID.test(body.id??'')) throw err(400,'Solicitação inválida.');
    return {...lead,id:body.id,channel:'website',message:field(body,'message',2000,true)};
  }
  const stage=body.stage??'new', amount=body.amount_cents??null, date=body.follow_up||null;
  if(!STAGES.has(stage) || amount!==null && (!Number.isSafeInteger(amount)||amount<0||amount>2147483647)) throw err(400,'Confira a etapa e o valor.');
  if(date!==null && (typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)) throw err(400,'Confira a data do próximo contato.');
  return {...lead,phone:field(body,'phone',40),notes:field(body,'notes',4000),stage,amount_cents:amount,follow_up:date};
}
async function body(req) {
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']??'')) throw err(415,'Formato não aceito.');
  let data=req.body;
  if(data===undefined){
    const chunks=[];let size=0;
    for await(const chunk of req) { size+=Buffer.byteLength(chunk); if(size>16384) throw err(413,'Solicitação muito grande.'); chunks.push(Buffer.from(chunk)); }
    data=Buffer.concat(chunks).toString();
  }
  if(Buffer.isBuffer(data)) data=data.toString();
  if(typeof data==='string') { if(Buffer.byteLength(data)>16384) throw err(413,'Solicitação muito grande.'); try { data=JSON.parse(data); } catch { throw err(400,'Solicitação inválida.'); } }
  if(!data||typeof data!=='object'||Array.isArray(data)) throw err(400,'Solicitação inválida.');
  if(Buffer.byteLength(JSON.stringify(data))>16384) throw err(413,'Solicitação muito grande.');
  return data;
}
function taskStatus(value) {
  if(!['open','done'].includes(value)) throw err(400,'Situação inválida.');
  return value;
}
function taskFields(data) {
  if(typeof data.assignee_id!=='string'||!UUID.test(data.assignee_id)||!['task','appointment'].includes(data.kind)||
     typeof data.due_at!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(data.due_at)||isNaN(Date.parse(data.due_at)))
    throw err(400,'Confira o responsável, o tipo e a data.');
  return {assignee_id:data.assignee_id,kind:data.kind,title:field(data,'title',160,true),due_at:data.due_at,details:field(data,'details',2000),status:taskStatus(data.status??'open')};
}
function cookie(res,value='',age=0) {
  res.setHeader('Set-Cookie',COOKIE+'='+value+'; Max-Age='+age+'; Path=/api/crm; HttpOnly; Secure; SameSite=Strict');
}
function token(req) {
  const v=(req.headers.cookie??'').split(';').map(x=>x.trim()).find(x=>x.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  return /^[A-Za-z0-9._-]{20,4000}$/.test(v??'')?v:null;
}
function json(res,status,value) {
  res.statusCode=status;
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.end(JSON.stringify(value));
}
async function request(path,opts={}) {
  const url=(process.env.SUPABASE_URL??'').replace(/\/$/,'');
  const key=opts.secret?process.env.SUPABASE_SECRET_KEY:process.env.SUPABASE_PUBLISHABLE_KEY;
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) || !key) throw err(503,'O CRM ainda não foi configurado.');
  let response;
  try {
    response=await fetch(url+path,{method:opts.method??'GET',headers:{apikey:key,...(opts.token?{Authorization:'Bearer '+opts.token}:{}),...(opts.secret && !key.startsWith('sb_secret_')?{Authorization:'Bearer '+key}:{}),...(opts.prefer?{Prefer:opts.prefer}:{}),...(opts.data?{'Content-Type':'application/json'}:{})},body:opts.data?JSON.stringify(opts.data):undefined,signal:AbortSignal.timeout(7000)});
  } catch { throw err(503,'Banco temporariamente indisponível.'); }
  let value; try { value=await response.json(); } catch {}
  if(opts.secret && response.status===409 && value?.code==='23505') return null; // same submission retried
  if(!response.ok) {
    if(path.startsWith('/auth/')&&[400,401,403].includes(response.status)) throw err(401,'E-mail ou senha inválidos.');
    if(response.status===401) throw err(401,'Sua sessão expirou.');
    if(value?.code==='23503') throw err(400,'Responsável não encontrado. Atualize a página.');
    if(response.status===403) throw err(403,'Sem acesso ao CRM.');
    if(response.status===429) throw err(429,'Muitas tentativas. Tente novamente mais tarde.');
    throw err(503,'Não foi possível concluir. Tente novamente.');
  }
  return value;
}
async function member(access) {
  if(!access) throw err(401,'Entre para acessar o CRM.');
  const rows=await request('/rest/v1/crm_members?select=user_id,display_name,role&limit=1',{token:access});
  if(!rows?.length) throw err(403,'Sua conta não tem acesso à equipe da 2Type.');
  return rows[0];
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Robots-Tag','noindex, nofollow');
  try {
    const url=new URL(req.url,'https://local.invalid');
    const action=url.searchParams.get('action');
    if(req.method!=='GET') {
      const allowed=(process.env.CRM_ORIGINS??'').split(',').map(v=>v.trim()).filter(Boolean);
      if(!allowed.includes(req.headers.origin)) throw err(403,'Origem não permitida.');
    }
    if(req.method==='POST' && action==='capture') {
      if(process.env.CRM_CAPTURE_ENABLED!=='1') throw err(503,'Captação ainda não habilitada.');
      const data=await body(req);
      if(data.website) return json(res,202,{saved:true});
      await request('/rest/v1/crm_leads',{method:'POST',secret:true,prefer:'return=minimal',data:fields(data,true)});
      return json(res,201,{saved:true});
    }
    if(req.method==='POST' && action==='login') {
      const data=await body(req);
      const email=field(data,'email',254,true), password=data.password;
      if(typeof password!=='string'||!password||password.length>256) throw err(400,'Informe sua senha.');
      const auth=await request('/auth/v1/token?grant_type=password',{method:'POST',data:{email,password}});
      const access=auth?.access_token??'';
      if(!/^[A-Za-z0-9._-]{20,4000}$/.test(access)) throw err(503,'Não foi possível iniciar a sessão.');
      await member(access);
      cookie(res,access,Math.min(3600,Number(auth.expires_in)||3600));
      return json(res,200,{ok:true});
    }
    if(req.method==='POST' && action==='logout') { cookie(res); return json(res,200,{ok:true}); }
    const access=token(req);
    const profile=await member(access);
    if(req.method==='GET' && action==='profile') return json(res,200,{profile});
    if(req.method==='GET' && action==='team') {
      if(profile.role!=='admin') throw err(403,'Apenas administradores podem listar a equipe.');
      const team=await request('/rest/v1/crm_members?select=user_id,display_name,role&order=display_name.asc',{secret:true});
      return json(res,200,{team});
    }
    if(action==='tasks') {
      if(req.method==='GET') {
        const tasks=await request('/rest/v1/crm_tasks?select=*&order=due_at.asc,id.asc&limit=501',{token:access});
        return json(res,200,{tasks:tasks.slice(0,500),more:tasks.length>500});
      }
      if(req.method==='POST') {
        if(profile.role!=='admin') throw err(403,'Apenas administradores podem atribuir demandas.');
        const data=taskFields(await body(req));
        const rows=await request('/rest/v1/crm_tasks',{method:'POST',token:access,prefer:'return=representation',data});
        return json(res,201,{task:rows[0]});
      }
      if(req.method==='PATCH') {
        const id=url.searchParams.get('id')??'';
        if(!UUID.test(id)) throw err(400,'Demanda inválida.');
        const input=await body(req);
        if(profile.role!=='admin' && Object.keys(input).some(key=>key!=='status')) throw err(403,'Você só pode atualizar a situação.');
        const data=Object.keys(input).length===1 && 'status' in input ? {status:taskStatus(input.status)} : taskFields(input);
        const rows=await request('/rest/v1/crm_tasks?id=eq.'+id,{method:'PATCH',token:access,prefer:'return=representation',data});
        if(!rows?.length) throw err(404,'Demanda não encontrada.');
        return json(res,200,{task:rows[0]});
      }
    }
    if(profile.role!=='admin') throw err(403,'O funil comercial é restrito à administração.');
    if(req.method==='GET' && action===null) {
      const offset=Number(url.searchParams.get('offset')??0);
      if(!Number.isSafeInteger(offset)||offset<0||offset>100000) throw err(400,'Página inválida.');
      const rows=await request('/rest/v1/crm_leads?select='+COLS+'&order=created_at.desc,id.desc&limit=101&offset='+offset,{token:access});
      return json(res,200,{leads:rows.slice(0,100),more:rows.length>100});
    }
    if(req.method==='POST' && action===null) {
      const data=fields(await body(req));
      const rows=await request('/rest/v1/crm_leads',{method:'POST',token:access,prefer:'return=representation',data});
      return json(res,201,{lead:rows[0]});
    }
    if(req.method==='PATCH' && action===null) {
      const id=url.searchParams.get('id')??'';
      if(!UUID.test(id)) throw err(400,'Contato inválido.');
      const rows=await request('/rest/v1/crm_leads?id=eq.'+id,{method:'PATCH',token:access,prefer:'return=representation',data:fields(await body(req))});
      if(!rows?.length) throw err(404,'Contato não encontrado.');
      return json(res,200,{lead:rows[0]});
    }
    throw err(405,'Operação não disponível.');
  } catch(e) { return json(res,e.status??500,{error:e.status?e.message:'Não foi possível concluir a operação.'}); }
};
