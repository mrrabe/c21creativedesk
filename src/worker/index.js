import bcrypt from "bcryptjs";

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });
const cookieName = "c21_session";
const enc = new TextEncoder();
const hex = (b) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const randomHex = (n=32) => hex(crypto.getRandomValues(new Uint8Array(n)));
async function sha256(s) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
function cookies(request) {
  return Object.fromEntries((request.headers.get("Cookie") || "").split(";").map(v => v.trim().split(/=(.*)/s).slice(0,2)).filter(x => x.length===2));
}
function setCookie(value, maxAge=86400*7) {
  return `${cookieName}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
async function sessionUser(request, env) {
  const token = cookies(request)[cookieName];
  if (!token) return null;
  const hash = await sha256(token);
  const row = await env.DB.prepare(`SELECT u.id,u.display_name,u.username,u.role,u.is_active,s.csrf_token
    FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=? AND s.expires_at > CURRENT_TIMESTAMP LIMIT 1`).bind(hash).first();
  if (!row || !row.is_active) return null;
  return { id: String(row.id), displayName: row.display_name, username: row.username, role: row.role, csrfToken: row.csrf_token };
}
function requireCsrf(request, user) {
  const token = request.headers.get("X-CSRF-Token") || "";
  return !!user?.csrfToken && token === user.csrfToken;
}
async function requireUser(request, env) {
  const user = await sessionUser(request, env);
  if (!user) return { error: json({ok:false,error:"Authentication required."},401) };
  return { user };
}
async function body(request) { try { return await request.json(); } catch { return null; } }
const adminOnly = u => u?.role === "Admin";
async function routeApi(request, env, url) {
  const action = url.searchParams.get("action") || "";
  const method = request.method;
  if (action === "health" && method === "GET") return json({ok:true,message:"C21 Creative Desk D1 connection successful"});
  if (action === "login" && method === "POST") {
    const data = await body(request);
    const username = String(data?.username || "").trim(), password = String(data?.password || "");
    if (!username || !password) return json({ok:false,error:"Enter your username and password."},422);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const key = await sha256(username.toLowerCase()+"|"+ip);
    const limit = await env.DB.prepare("SELECT attempts,locked_until FROM login_attempts WHERE attempt_key=?").bind(key).first();
    if (limit?.locked_until && Date.parse(limit.locked_until.replace(" ","T")+"Z") > Date.now())
      return json({ok:false,error:"Too many sign-in attempts. Please wait 15 minutes before trying again."},429);
    const user = await env.DB.prepare("SELECT id,display_name,username,password_hash,role,is_active FROM users WHERE username=? LIMIT 1").bind(username).first();
    const hash = user?.password_hash?.replace(/^\$2y\$/, "$2b$");
    const valid = !!user && !!user.is_active && await bcrypt.compare(password, hash);
    if (!valid) {
      const attempts = (limit?.attempts || 0) + 1;
      const locked = attempts >= 5 ? new Date(Date.now()+900000).toISOString().replace("T"," ").slice(0,19) : null;
      await env.DB.prepare(`INSERT INTO login_attempts(attempt_key,attempts,locked_until) VALUES(?,?,?)
        ON CONFLICT(attempt_key) DO UPDATE SET attempts=excluded.attempts,locked_until=excluded.locked_until`).bind(key,attempts,locked).run();
      return json({ok:false,error:"Incorrect username or password, or the account is inactive."},401);
    }
    await env.DB.prepare("DELETE FROM login_attempts WHERE attempt_key=?").bind(key).run();
    const token = randomHex(32), csrf = randomHex(32), tokenHash = await sha256(token);
    await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,csrf_token,expires_at) VALUES(?,?,?,datetime('now','+7 days'))").bind(tokenHash,user.id,csrf).run();
    return json({ok:true,user:{id:String(user.id),displayName:user.display_name,username:user.username,role:user.role},csrfToken:csrf},200,{"set-cookie":setCookie(token)});
  }
  if (action === "me" && method === "GET") {
    const user = await sessionUser(request,env);
    if (!user) return json({ok:true,authenticated:false});
    return json({ok:true,authenticated:true,user:{id:user.id,displayName:user.displayName,username:user.username,role:user.role},csrfToken:user.csrfToken});
  }
  if (action === "logout" && method === "POST") {
    const auth = await requireUser(request,env); if (auth.error) return auth.error;
    if (!requireCsrf(request,auth.user)) return json({ok:false,error:"Security token expired. Refresh the page and try again."},403);
    const token=cookies(request)[cookieName];
    if(token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256(token)).run();
    return json({ok:true},200,{"set-cookie":setCookie("",0)});
  }
  if (action === "state" && method === "GET") {
    const auth=await requireUser(request,env); if(auth.error)return auth.error; const u=auth.user;
    const taskRows = await env.DB.prepare(`SELECT t.*, group_concat(DISTINCT tt.type_name) AS type_names
      FROM tasks t LEFT JOIN task_task_types x ON x.task_id=t.id LEFT JOIN task_types tt ON tt.id=x.task_type_id
      ${adminOnly(u) ? "" : "WHERE t.assigned_designer_name=?"}
      GROUP BY t.id ORDER BY t.request_date DESC,t.created_at DESC`).bind(...(adminOnly(u)?[]:[u.displayName])).all();
    const tasks=(taskRows.results||[]).map(r=>({id:String(r.id),name:r.task_name,client:r.client_name||"",assigned:r.assigned_designer_name||"",requestChannel:r.request_source_name||"",requestDate:r.request_date,dueDate:r.due_date||"",completedDate:r.completed_date||"",status:r.status,priority:r.priority,printRequested:!!r.print_requested,pieces:r.print_pieces||0,payer:r.print_payer||"",printStatus:r.print_status,revisionCount:r.revision_count||0,notes:r.notes||"",createdAt:r.created_at,updatedAt:r.updated_at,types:r.type_names?r.type_names.split(","):[]}));
    const ds=await env.DB.prepare("SELECT id,display_name AS name,is_active AS active FROM designers ORDER BY display_name").all();
    const ts=await env.DB.prepare("SELECT type_name FROM task_types WHERE is_active=1 ORDER BY id").all();
    const sr=await env.DB.prepare("SELECT source_name,is_default FROM request_sources WHERE is_active=1 ORDER BY id").all();
    const act=await env.DB.prepare(`SELECT id,user_display_name,action_name,task_name,task_id,details,occurred_at FROM activity_logs ${adminOnly(u)?"":"WHERE user_id=?"} ORDER BY occurred_at DESC,id DESC LIMIT 5000`).bind(...(adminOnly(u)?[]:[Number(u.id)])).all();
    const ars=adminOnly(u)?await env.DB.prepare("SELECT id,period_start,period_end,report_data,generated_by_name,generated_at FROM weekly_reports ORDER BY period_start DESC").all():{results:[]};
    const archives=(ars.results||[]).map(r=>{let a={};try{a=JSON.parse(r.report_data)}catch{};return {...a,id:String(r.id),from:r.period_start,to:r.period_end,createdBy:r.generated_by_name,createdAt:r.generated_at,key:a.key||r.period_start+"_"+r.period_end}});
    return json({ok:true,user:{id:u.id,displayName:u.displayName,username:u.username,role:u.role},state:{tasks,settings:{designers:adminOnly(u)?(ds.results||[]).map(d=>({...d,id:String(d.id),active:!!d.active})): [{id:u.id,name:u.displayName,active:true}],requestSources:(sr.results||[]).map(x=>x.source_name),defaultRequestSource:(sr.results||[]).find(x=>x.is_default)?.source_name||"Asana",taskTypes:(ts.results||[]).map(x=>x.type_name)},activity:(act.results||[]).map(a=>({id:String(a.id),at:a.occurred_at,user:a.user_display_name,action:a.action_name,task:a.task_name||"—",taskId:a.task_id||"",details:a.details||""})),archives}});
  }
  if (action === "state" && method === "POST") {
    const auth=await requireUser(request,env); if(auth.error)return auth.error; const u=auth.user;
    if(!requireCsrf(request,u))return json({ok:false,error:"Security token expired. Refresh the page and try again."},403);
    const incoming=(await body(request))?.state;
    if(!incoming||!Array.isArray(incoming.tasks)||!incoming.settings||!Array.isArray(incoming.activity)||!Array.isArray(incoming.archives))return json({ok:false,error:"Invalid application data submitted."},422);
    const admin=adminOnly(u), stmts=[];
    if(!admin && incoming.tasks.some(t=>(t.assigned||"")!==u.displayName))return json({ok:false,error:"You may only save tasks assigned to your account."},403);
    if(admin){
      const designers=incoming.settings.designers||[];
      for(const d of designers){const name=String(d.name||"").trim();if(!name)continue;const linked=await env.DB.prepare("SELECT id FROM users WHERE display_name=? AND role='Designer' LIMIT 1").bind(name).first();stmts.push(env.DB.prepare(`INSERT INTO designers(user_id,display_name,is_active) VALUES(?,?,?) ON CONFLICT(display_name) DO UPDATE SET user_id=excluded.user_id,is_active=excluded.is_active`).bind(linked?.id||null,name,d.active===false?0:1));}
      const names=designers.map(d=>String(d.name||"").trim()).filter(Boolean);
      if(names.length)stmts.push(env.DB.prepare(`UPDATE designers SET is_active=0 WHERE display_name NOT IN (${names.map(()=>"?").join(",")})`).bind(...names));
      const types=[...new Set((incoming.settings.taskTypes||[]).map(x=>String(x).trim()).filter(Boolean))];
      if(!types.length||types.length>100)return json({ok:false,error:"At least one graphic task type must remain active; maximum 100."},422);
      stmts.push(env.DB.prepare("UPDATE task_types SET is_active=0"));
      for(const name of types)stmts.push(env.DB.prepare("INSERT INTO task_types(type_name,is_active) VALUES(?,1) ON CONFLICT(type_name) DO UPDATE SET is_active=1").bind(name));
      const sources=[...new Set((incoming.settings.requestSources||["Asana","Email","Chat"]).map(x=>String(x).trim()).filter(Boolean))];
      if(!sources.length)sources.push("Asana");
      const def=sources.includes(incoming.settings.defaultRequestSource)?incoming.settings.defaultRequestSource:sources[0];
      stmts.push(env.DB.prepare("UPDATE request_sources SET is_active=0,is_default=0"));
      for(const name of sources)stmts.push(env.DB.prepare("INSERT INTO request_sources(source_name,is_default,is_active) VALUES(?,?,1) ON CONFLICT(source_name) DO UPDATE SET is_default=excluded.is_default,is_active=1").bind(name,name===def?1:0));
    }
    if(!admin){
      const own=await env.DB.prepare("SELECT id FROM tasks WHERE assigned_designer_name=?").bind(u.displayName).all();
      const submitted=new Set(incoming.tasks.map(t=>String(t.id)));
      for(const row of own.results||[])if(!submitted.has(String(row.id)))stmts.push(env.DB.prepare("DELETE FROM tasks WHERE id=?").bind(row.id));
    }
    const ids=incoming.tasks.map(t=>String(t.id||"")).filter(Boolean);
    if(admin){if(ids.length)stmts.push(env.DB.prepare(`DELETE FROM tasks WHERE id NOT IN (${ids.map(()=>"?").join(",")})`).bind(...ids));else stmts.push(env.DB.prepare("DELETE FROM tasks"));}
    for(const t of incoming.tasks){
      const id=String(t.id||"").trim(),name=String(t.name||"").trim();if(!id||!name)continue;
      const assigned=String(t.assigned||"").trim();if(!admin&&assigned!==u.displayName)return json({ok:false,error:"You may only save tasks assigned to your account."},403);
      const requestDate=/^\d{4}-\d{2}-\d{2}$/.test(t.requestDate||"")?t.requestDate:new Date().toISOString().slice(0,10);
      stmts.push(env.DB.prepare(`INSERT INTO tasks(id,task_name,client_name,assigned_designer_name,request_source_name,request_date,due_date,completed_date,status,priority,print_requested,print_pieces,print_payer,print_status,revision_count,notes,created_by,updated_by,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET task_name=excluded.task_name,client_name=excluded.client_name,assigned_designer_name=excluded.assigned_designer_name,request_source_name=excluded.request_source_name,request_date=excluded.request_date,due_date=excluded.due_date,completed_date=excluded.completed_date,status=excluded.status,priority=excluded.priority,print_requested=excluded.print_requested,print_pieces=excluded.print_pieces,print_payer=excluded.print_payer,print_status=excluded.print_status,revision_count=excluded.revision_count,notes=excluded.notes,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
        .bind(id,name,t.client||null,assigned||null,t.requestChannel||null,requestDate,t.dueDate||null,t.completedDate||null,t.status||"Not Started",t.priority||"Normal",t.printRequested?1:0,Math.max(0,Number(t.pieces)||0),t.payer||null,t.printStatus||"N/A",Math.max(0,Number(t.revisionCount)||0),t.notes||null,Number(u.id),Number(u.id),t.createdAt||new Date().toISOString().replace("T"," ").slice(0,19),t.updatedAt||new Date().toISOString().replace("T"," ").slice(0,19)));
      stmts.push(env.DB.prepare("DELETE FROM task_task_types WHERE task_id=?").bind(id));
      for(const type of (t.types||[])){const n=String(type).trim();if(!n)continue;stmts.push(env.DB.prepare("INSERT INTO task_types(type_name,is_active) VALUES(?,1) ON CONFLICT(type_name) DO NOTHING").bind(n));}
      for(const type of (t.types||[])){const n=String(type).trim();if(n)stmts.push(env.DB.prepare("INSERT INTO task_task_types(task_id,task_type_id) SELECT ?,id FROM task_types WHERE type_name=? ON CONFLICT(task_id,task_type_id) DO NOTHING").bind(id,n));}
    }
    if(admin)stmts.push(env.DB.prepare("DELETE FROM activity_logs"));
    else stmts.push(env.DB.prepare("DELETE FROM activity_logs WHERE user_id=?").bind(Number(u.id)));
    for(const a of incoming.activity.slice(0,5000))stmts.push(env.DB.prepare("INSERT INTO activity_logs(user_id,user_display_name,action_name,task_id,task_name,details,occurred_at) VALUES(?,?,?,?,?,?,?)").bind(Number(u.id),a.user||u.displayName,a.action||"Activity",a.taskId||null,a.task||null,a.details||null,a.at||new Date().toISOString().replace("T"," ").slice(0,19)));
    if(admin){
      const keep=[];
      for(const a of incoming.archives){if(!/^\d{4}-\d{2}-\d{2}$/.test(a.from||"")||!/^\d{4}-\d{2}-\d{2}$/.test(a.to||""))continue;keep.push([a.from,a.to]);stmts.push(env.DB.prepare(`INSERT INTO weekly_reports(period_start,period_end,generated_by,generated_by_name,report_data) VALUES(?,?,?,?,?)
        ON CONFLICT(period_start,period_end) DO UPDATE SET report_data=excluded.report_data,generated_by=excluded.generated_by,generated_by_name=excluded.generated_by_name`).bind(a.from,a.to,Number(u.id),a.createdBy||u.displayName,JSON.stringify(a)));}
      const existing=await env.DB.prepare("SELECT period_start,period_end FROM weekly_reports").all();
      for(const r of existing.results||[])if(!keep.some(x=>x[0]===r.period_start&&x[1]===r.period_end))stmts.push(env.DB.prepare("DELETE FROM weekly_reports WHERE period_start=? AND period_end=?").bind(r.period_start,r.period_end));
    }
    try { for(let i=0;i<stmts.length;i+=80) await env.DB.batch(stmts.slice(i,i+80)); }
    catch(e){return json({ok:false,error:"Could not save application data to D1. "+(env.ENVIRONMENT==="development"?e.message:"")},500);}
    return json({ok:true,savedAt:new Date().toISOString(),storage:"cloudflare-d1"});
  }
  if (action === "users" && method === "GET") {
    const a=await requireUser(request,env);if(a.error)return a.error;if(!adminOnly(a.user))return json({ok:false,error:"Administrator permission required."},403);
    const rows=await env.DB.prepare("SELECT id,display_name AS displayName,username,role,is_active AS active FROM users ORDER BY display_name").all();
    return json({ok:true,users:(rows.results||[]).map(r=>({...r,id:String(r.id),active:!!r.active}))});
  }
  if (action === "users" && method === "POST") {
    const a=await requireUser(request,env);if(a.error)return a.error;if(!adminOnly(a.user))return json({ok:false,error:"Administrator permission required."},403);
    if(!requireCsrf(request,a.user))return json({ok:false,error:"Security token expired."},403);
    const d=await body(request),name=String(d?.displayName||"").trim(),username=String(d?.username||"").trim(),password=String(d?.password||""),role=d?.role||"Designer";
    if(!name||! /^[A-Za-z0-9._-]{3,40}$/.test(username)||password.length<12||!["Admin","Designer"].includes(role))return json({ok:false,error:"Provide a name, valid username, password of at least 12 characters, and valid role."},422);
    try{const hash=await bcrypt.hash(password,12);await env.DB.prepare("INSERT INTO users(display_name,username,password_hash,role,is_active) VALUES(?,?,?,?,1)").bind(name,username,hash,role).run();}
    catch{return json({ok:false,error:"Username already exists or account could not be created."},409);}
    return json({ok:true});
  }
  if(action==="user-status"&&method==="POST"){
    const a=await requireUser(request,env);if(a.error)return a.error;if(!adminOnly(a.user))return json({ok:false,error:"Administrator permission required."},403);
    if(!requireCsrf(request,a.user))return json({ok:false,error:"Security token expired."},403);
    const d=await body(request),id=Number(d?.id),active=d?.active?1:0;
    if(!id)return json({ok:false,error:"Invalid account."},422);
    if(String(id)===a.user.id&&!active)return json({ok:false,error:"You cannot deactivate your own account."},422);
    await env.DB.prepare("UPDATE users SET is_active=? WHERE id=?").bind(active,id).run();return json({ok:true});
  }
  return json({ok:false,error:"Unknown API action"},404);
}
export default {
  async fetch(request, env) {
    const url=new URL(request.url);
    if(url.pathname==="/api"||url.pathname==="/api/") return routeApi(request,env,url);
    if(url.pathname==="/dashboard"||url.pathname==="/dashboard/") {
      const user=await sessionUser(request,env);
      if(!user)return Response.redirect(new URL("/login",url),302);
      return env.ASSETS.fetch(new Request(new URL("/index.html",url),request));
    }
    if(url.pathname==="/login"||url.pathname==="/login/") {
      const user=await sessionUser(request,env);
      if(user)return Response.redirect(new URL("/dashboard",url),302);
      return env.ASSETS.fetch(new Request(new URL("/index.html",url),request));
    }
    if(url.pathname==="/")return Response.redirect(new URL("/login",url),302);
    return env.ASSETS.fetch(request);
  }
};
