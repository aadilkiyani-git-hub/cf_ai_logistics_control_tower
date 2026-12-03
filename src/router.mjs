import {json} from './session.mjs';
const cookieName='lt_session';
const sessionPattern=/^[a-f0-9]{64}$/;
const routes=new Map([['/api/state','GET'],['/api/chat','POST'],['/api/action','POST'],['/api/reset','POST']]);
function sessionId(request){return request.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);}
export const makeSessionId=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const securityHeaders={ 'x-content-type-options':'nosniff','x-frame-options':'DENY','referrer-policy':'no-referrer','permissions-policy':'camera=(), microphone=(), geolocation=()','content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"};
function secure(response, cookie){const headers=new Headers(response.headers);for(const [k,v] of Object.entries(securityHeaders))headers.set(k,v);if(cookie)headers.append('set-cookie',cookie);return new Response(response.body,{status:response.status,headers});}
export async function route(request, env){
  const url=new URL(request.url);
  // Only local development may use cleartext HTTP. Never create or transmit a
  // session cookie over HTTP on the public demo hostname.
  if(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname)){
    url.protocol='https:';
    return secure(Response.redirect(url.toString(),308));
  }
  if(!url.pathname.startsWith('/api/'))return secure(await env.ASSETS.fetch(request));
  if(!routes.has(url.pathname))return secure(json({error:'Unknown endpoint.'},404));
  if(routes.get(url.pathname)!==request.method)return secure(json({error:'Method not allowed.'},405));
  if(request.method==='POST'&&request.headers.get('origin')!==url.origin)return secure(json({error:'Same-origin request required.'},403));
  // A per-address limit adds friction to session rotation and API floods. This
  // Cloudflare binding is approximate and local to each location, so the
  // separate Durable Object model quota is still the global inference cap.
  try{
    const {success}=await env.API_LIMITER.limit({key:request.headers.get('cf-connecting-ip')||'unknown'});
    if(!success)return secure(json({error:'Too many requests. Try again shortly.'},429));
  }catch{return secure(json({error:'Rate limiter unavailable.'},503));}
  let id=sessionId(request), cookie;
  if(!sessionPattern.test(id||'')){
    if(request.method!=='GET')return secure(json({error:'Initialize the demo session first.'},401));
    id=makeSessionId();cookie=`${cookieName}=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${url.protocol==='https:'?'; Secure':''}`;
  }
  try{const stub=env.SESSIONS.get(env.SESSIONS.idFromName(id));return secure(await stub.fetch(request),cookie);}catch{return secure(json({error:'Session service unavailable.'},503));}
}
