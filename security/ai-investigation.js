import { parseLink, classify, decide, SIGNAL_LABELS } from './gatekeeper-policy.mjs';
// User-driven, single-purpose investigation. Never send raw QR images or custom prompts.
const $=id=>document.getElementById(id);
const panel=$('ai-investigation'),start=$('ai-start'),cancel=$('ai-cancel'),status=$('ai-status'),challenge=$('ai-challenge'),report=$('ai-report');
let current=null,generation=0,controller=null,widget=null,scriptPromise=null;
function cleanup(){generation++;controller?.abort();controller=null;if(widget!==null&&window.turnstile){try{window.turnstile.remove(widget);}catch{}}widget=null;challenge.replaceChildren();start.disabled=false;cancel.hidden=true;}
export function clearInvestigation(){cleanup();current=null;panel.hidden=true;report.hidden=true;status.textContent='';$('ai-evidence').replaceChildren();$('ai-explanation').textContent='';$('ai-meta').textContent='';start.hidden=false;$('ai-privacy').hidden=false;$('ai-mode').textContent='Optional';$('ai-intro').textContent='Investigate risk signals and get an AI explanation only when it adds value.';}
function localReport(parsed,flags,decision){const messages={recognised:['Recognised homepage; no AI required.','Exact HTTPS homepage matches '+flags.known+'. This is a recognition check, not a guarantee of safety.'],private:['Private-looking URL; online investigation skipped.','Do not send private, sign-in, payment or token-bearing links to online services. Verify through a known official channel.'],blocked_pattern:['Encoded control characters detected. Do not open.','This address contains encoded control characters. Opening is blocked.']};return {verdict:messages[decision][0],explanation:messages[decision][1],knownThreat:decision==='blocked_pattern',decision,aiStatus:'skipped',aiAvailable:false,aiCalled:false,source:'local',evidence:[{label:'Domain',value:parsed.host},{label:'URL signals',value:flags.signals.map(x=>SIGNAL_LABELS[x]).join('; ')||'No configured URL risk signals found'},{label:'Online checks',value:'Not performed'}]};}
export function setInvestigation(audit,onThreat){clearInvestigation();if(audit.kind!=='link'||!audit.href||!['review','caution'].includes(audit.severity))return;
  let parsed,flags;try{parsed=parseLink(audit.href);flags=classify(parsed);}catch{return;}
  current={href:audit.href,onThreat};panel.hidden=false;
  const decision=decide(flags,'not_checked','not_checked');
  if(['recognised','private','blocked_pattern'].includes(decision)){
    start.hidden=true;$('ai-privacy').hidden=true;$('ai-mode').textContent='Local check';$('ai-intro').textContent='The Gatekeeper has decided that AI is not required.';
    const data=localReport(parsed,flags,decision);render(data);if(data.knownThreat)onThreat(data);
  }
}
function loadTurnstile(){if(window.turnstile)return Promise.resolve();if(!scriptPromise)scriptPromise=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';script.async=true;script.onload=()=>window.turnstile?resolve():reject(Error('Verification could not load.'));script.onerror=()=>{script.remove();reject(Error('Verification could not load.'));};document.head.append(script);}).catch(e=>{scriptPromise=null;throw e;});return scriptPromise;}
function finishError(id,message){if(id!==generation)return;cleanup();status.textContent=message;}
function render(data){
  report.dataset.threat=String(data.knownThreat===true);$('ai-verdict').textContent=data.verdict;
  const parts=[];
  if(data.source==='local')parts.push('Local decision · no AI request');
  else if(data.source==='cache')parts.push('Reused investigation · no new AI request');
  else if(data.aiCalled)parts.push(data.aiStatus==='completed'?'AI explanation generated':'AI attempted; unavailable');
  else if(['budget_limit','session_limit'].includes(data.aiStatus))parts.push('AI allowance reached · no AI request');
  else parts.push('AI not required · no AI request');
  if(data.checkedAt)parts.push('Checked '+new Date(data.checkedAt).toLocaleString());
  if(data.cachedUntil)parts.push('Cache expires '+new Date(data.cachedUntil).toLocaleString());
  $('ai-meta').textContent=parts.join(' | ');
  $('ai-evidence').replaceChildren();for(const item of data.evidence){const row=document.createElement('div'),label=document.createElement('dt'),value=document.createElement('dd');label.textContent=item.label;value.textContent=item.value;row.append(label,value);$('ai-evidence').append(row);}
  $('ai-explanation-heading').textContent=data.aiAvailable?'AI interpretation':'Gatekeeper assessment';
  $('ai-explanation').textContent=data.explanation||'Review the evidence and verify independently.';report.hidden=false;
}
async function investigate(id,href,token){if(id!==generation)return;status.textContent='Collecting evidence…';try{
  const response=await fetch('/api/investigate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:href,token}),signal:controller.signal,cache:'no-store',credentials:'same-origin'});
  const data=await response.json();if(id!==generation)return;if(!response.ok)throw Error(data.error||'Investigation unavailable.');
  if(!Array.isArray(data.evidence)||typeof data.verdict!=='string')throw Error('Invalid investigation response.');
  render(data);if(data.knownThreat)current?.onThreat(data);cleanup();start.disabled=true;status.textContent='Investigation complete.';
}catch(e){if(id===generation)finishError(id,'Investigation unavailable. '+(e.message||'Try again later.'));}}
start.addEventListener('click',async()=>{if(!current||start.disabled)return;cleanup();const id=generation,href=current.href;controller=new AbortController();start.disabled=true;cancel.hidden=false;report.hidden=true;status.textContent='Preparing online investigation…';try{
  const response=await fetch('/api/investigate',{cache:'no-store',credentials:'same-origin',signal:controller.signal});const config=await response.json();if(id!==generation)return;if(!response.ok||!config.siteKey)throw Error('Online investigation is not configured yet.');
  await loadTurnstile();if(id!==generation)return;status.textContent='Complete the verification to continue.';let submitted=false;
  widget=window.turnstile.render(challenge,{sitekey:config.siteKey,action:'qr_investigate',size:'flexible',callback:token=>{if(!submitted&&id===generation){submitted=true;investigate(id,href,token);}},'error-callback':()=>{if(!submitted)finishError(id,'Verification failed. Try again.');},'expired-callback':()=>{if(!submitted)finishError(id,'Verification expired. Try again.');}});
}catch(e){if(id===generation)finishError(id,e.message||'Online investigation unavailable.');}});
cancel.addEventListener('click',()=>{cleanup();status.textContent='Investigation cancelled.';});
