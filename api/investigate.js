'use strict';
// Same-origin Vercel gateway. The Worker is protected by a shared secret.
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');
const COOKIE='__Host-scanme-investigation';
const mac=(secret,text)=>createHmac('sha256',secret).update(text).digest('hex');
const safeEqual=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function settings(){
  const secret=process.env.SCANME_GATEWAY_SECRET;
  const siteKey=process.env.TURNSTILE_SITE_KEY;
  let endpoint;
  try {const u=new URL(process.env.SCANME_WORKER_URL);if(u.protocol!=='https:'||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash||!u.hostname.endsWith('.workers.dev'))throw Error();endpoint=new URL('/investigate',u).href;}catch{return null;}
  if(!secret||secret.length<32||secret.length>128||!siteKey)return null;
  return {secret,siteKey,endpoint};
}
function issueSession(secret){const id=randomBytes(24).toString('hex'),day=Math.floor(Date.now()/86400000),payload=id+'.'+day;return payload+'.'+mac(secret,'cookie:'+payload);}
function validSession(cookie,secret){
  const value=String(cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if(!value||!/^[a-f0-9]{48}\.\d{1,8}\.[a-f0-9]{64}$/.test(value))return null;
  const [id,day,sig]=value.split('.');
  if(Number(day)!==Math.floor(Date.now()/86400000)||!safeEqual(sig,mac(secret,'cookie:'+id+'.'+day)))return null;
  return id;
}
function originHostname(req){
  const origin=new URL(String(req.headers.origin||''));
  const host=String(req.headers.host||'').toLowerCase();
  if(origin.protocol!=='https:'||origin.host.toLowerCase()!==host||origin.pathname!=='/'||origin.search||origin.hash||origin.username||origin.password)throw Error('Origin');
  const configured=String(process.env.SCANME_ALLOWED_HOSTS||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
  if(configured.length&&!configured.includes(origin.hostname))throw Error('Hostname');
  return origin.hostname.toLowerCase();
}
function clientIP(req){
  // Vercel overwrites X-Forwarded-For on its edge. Do not accept a browser-supplied custom IP.
  const ip=String(req.headers['x-forwarded-for']||'').split(',')[0].trim();
  return isIP(ip)?ip:'unknown';
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
  const send=(code,body)=>res.status(code).json(body);
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return send(405,{error:'Method not allowed'});}
  const config=settings();if(!config)return send(503,{error:'Online investigation is not configured yet.'});
  if(req.method==='GET'){
    if(String(req.headers['sec-fetch-site']||'same-origin')==='cross-site')return send(403,{error:'Forbidden'});
    if(!validSession(req.headers.cookie,config.secret))res.setHeader('Set-Cookie',COOKIE+'='+issueSession(config.secret)+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=86400');
    return send(200,{siteKey:config.siteKey});
  }
  let hostname;try{hostname=originHostname(req);}catch{return send(403,{error:'Origin not allowed.'});}
  const sid=validSession(req.headers.cookie,config.secret);if(!sid)return send(403,{error:'Investigation session expired. Start again.'});
  if(!/^application\/json(?:;|$)/i.test(String(req.headers['content-type']||'')))return send(415,{error:'JSON required.'});
  if(Number(req.headers['content-length']||0)>10000)return send(413,{error:'Request too large.'});
  let body=req.body;
  try{if(typeof body==='string'){if(body.length>10000)throw Error();body=JSON.parse(body);}if(!body||typeof body.url!=='string'||body.url.length>2048||typeof body.token!=='string'||!body.token||body.token.length>2048||Object.keys(body).some(k=>!['url','token'].includes(k)))throw Error();}catch{return send(400,{error:'Invalid request.'});}
  // Independent validation at gateway and Worker; do not forward fragments or private-looking links.
  try{const {parseLink,classify}=await import('../security/gatekeeper-policy.mjs');const parsed=parseLink(body.url);if(classify(parsed).privateLink)return send(400,{error:'Private-looking links are not sent for online investigation.'});body={url:parsed.url.href,token:body.token};}catch{return send(400,{error:'Invalid or blocked URL.'});}
  const payload={url:body.url,token:body.token,hostname,ipKey:mac(config.secret,'ip:'+clientIP(req)),sessionKey:mac(config.secret,'session:'+sid)};
  try{
    const response=await fetch(config.endpoint,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+config.secret},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(28000)});
    const data=await response.json();return send(response.status,data);
  }catch{return send(503,{error:'Online investigation unavailable. Local scanning still works.'});}
};
