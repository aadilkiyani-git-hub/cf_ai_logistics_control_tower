import test from 'node:test';import assert from 'node:assert/strict';
import {SessionService,QuotaService,reserveModelQuota} from '../src/session.mjs';import {route} from '../src/router.mjs';
class Store{map=new Map();alarm=null;async get(k){return structuredClone(this.map.get(k));}async put(k,v){this.map.set(k,structuredClone(v));}async setAlarm(t){this.alarm=t;}async getAlarm(){return this.alarm;}async deleteAll(){this.map.clear();}}
let now=Date.parse('2026-12-03T12:00:00Z');
const clock=()=>now;
const req=(p,b)=>new Request('https://example.test'+p,{method:b===undefined?'GET':'POST',headers:b===undefined?{}:{'content-type':'application/json',origin:'https://example.test'},body:b===undefined?undefined:JSON.stringify(b)});
const ai={async run(model,input){return {response:`Test double for ${model}: ${input.messages.at(-1).content}`};}};
const create=(storage=new Store(),extra={})=>new SessionService(storage,{clock,ai,quota:async()=>true,...extra});
test('chat, note and acknowledgement survive service reconstruction',async()=>{const store=new Store();let svc=create(store);await svc.run(req('/api/action',{type:'note',text:'Toronto first'}));await svc.run(req('/api/action',{type:'review',id:'SHP-101',reviewed:true}));const result=await svc.run(req('/api/chat',{message:'Review SHP-101'}));assert.equal(result.status,200);const first=await result.json();assert.equal(first.messages.length,2);assert.match(first.messages[1].content,/llama-3.3/);svc=create(store);const saved=await (await svc.run(req('/api/state'))).json();assert.equal(saved.notes[0].text,'Toronto first');assert.equal(saved.reviews['SHP-101'],true);assert.equal(saved.messages[0].content,'Review SHP-101');});
test('LLM receives real context and previous turns; no fake production responses',async()=>{let sent;const svc=create(new Store(),{ai:{async run(model,input){sent={model,input};return{response:'Mock response'};}}});await svc.run(req('/api/chat',{message:'first'}));await svc.run(req('/api/chat',{message:'follow up'}));assert.match(sent.model,/llama-3.3/);assert.ok(sent.input.messages.some(m=>m.content==='first'));assert.match(sent.input.messages[1].content,/SHP-101/);});
test('inference failure does not write fabricated turns',async()=>{const svc=create(new Store(),{ai:{async run(){throw Error('offline');}}});assert.equal((await svc.run(req('/api/chat',{message:'hello'}))).status,502);assert.equal((await (await svc.run(req('/api/state'))).json()).messages.length,0);});
test('global budget denial blocks inference',async()=>{let calls=0;const svc=create(new Store(),{quota:async()=>false,ai:{async run(){calls++;}}});assert.equal((await svc.run(req('/api/chat',{message:'hello'}))).status,429);assert.equal(calls,0);});
test('session rate limit survives reset',async()=>{const svc=create();for(let i=0;i<4;i++)assert.equal((await svc.run(req('/api/chat',{message:'hello'}))).status,200);await svc.run(req('/api/reset',{}));assert.equal((await svc.run(req('/api/chat',{message:'hello'}))).status,429);assert.equal((await (await svc.run(req('/api/state'))).json()).messages.length,0);});
test('concurrent mutations serialize without lost updates',async()=>{const svc=create();await Promise.all(Array.from({length:5},(_,i)=>svc.run(req('/api/action',{type:'note',text:`note ${i}`}))));assert.equal((await (await svc.run(req('/api/state'))).json()).notes.length,5);});
test('global quota atomically enforces cap, resets next UTC day',async()=>{let local=now;const store=new Store();const q=new QuotaService(store,{limit:2,clock:()=>local});assert.deepEqual(await Promise.all([q.reserve(),q.reserve(),q.reserve()]),[true,true,false]);const q2=new QuotaService(store,{limit:2,clock:()=>local});assert.equal(await q2.reserve(),false);local+=86400000;assert.equal(await q2.reserve(),true);});
test('network quota is keyed, changes daily, expires, and never stores the address',async()=>{
  let time=now;const store=new Store();let q=new QuotaService(store,{clock:()=>time});
  const [a,b]=await Promise.all([q.addressKey('192.0.2.1'),q.addressKey('192.0.2.1')]);
  assert.equal(a,b);assert.match(a,/^[a-f0-9]{64}$/);assert.notEqual(a,await q.addressKey('192.0.2.2'));
  assert.ok(!JSON.stringify([...store.map]).includes('192.0.2.1'));
  q=new QuotaService(store,{clock:()=>time});assert.equal(a,await q.addressKey('192.0.2.1'));
  time+=86400000;assert.notEqual(a,await q.addressKey('192.0.2.1'));
  store.alarm=null;await q.expire();assert.equal(store.map.size,0);
});
test('network quota survives cookie rotation and is checked before global quota',async()=>{
  const counters=new Map(),names=[],globalCounts={reservations:0};
  const globalStore=new Store(),globalQuota=new QuotaService(globalStore,{clock});
  const namespace={idFromName(name){names.push(name);return name;},get(name){return {async fetch(url,options){
    const path=new URL(url).pathname;
    if(path==='/available')return new Response(null,{status:200});
    if(path==='/pseudonym')return Response.json({key:await globalQuota.addressKey(JSON.parse(options.body).address)});
    if(path==='/reserve'){globalCounts.reservations++;return new Response(null,{status:200});}
    const count=counters.get(name)||0;counters.set(name,count+1);return new Response(null,{status:count<3?200:429});
  }};}};
  const request=()=>new Request('https://example.test/api/chat',{headers:{'cf-connecting-ip':'192.0.2.1',cookie:'lt_session='+crypto.randomUUID()}});
  assert.deepEqual(await Promise.all([reserveModelQuota(namespace,request()),reserveModelQuota(namespace,request()),reserveModelQuota(namespace,request()),reserveModelQuota(namespace,request())]),[true,true,true,false]);
  assert.equal(globalCounts.reservations,3);assert.ok(names.every(name=>!name.includes('192.0.2.1')));
});
test('exhausted global quota blocks creation of network quota objects',async()=>{
  const names=[];const namespace={idFromName(name){names.push(name);return name;},get(){return {fetch:async()=>new Response(null,{status:429})};}};
  assert.equal(await reserveModelQuota(namespace,req('/api/state')),false);assert.deepEqual(names,['global-model-budget']);
  const store=new Store(),quota=new QuotaService(store,{limit:1,clock});assert.equal(await quota.available(),true);await quota.reserve();assert.equal(await quota.available(),false);
});
test('quota service errors fail closed without model inference',async()=>{
  let calls=0;const svc=create(new Store(),{quota:async()=>{throw Error('unavailable');},ai:{async run(){calls++;}}});
  assert.equal((await svc.run(req('/api/chat',{message:'hello'}))).status,503);assert.equal(calls,0);
  const broken=new Store();broken.setAlarm=async()=>{throw Error('unavailable');};
  await assert.rejects(new QuotaService(broken,{clock}).addressKey('192.0.2.1'));assert.equal(broken.map.size,0);
});
test('malformed, oversized and invalid inputs rejected',async()=>{const svc=create();assert.equal((await svc.run(req('/api/chat',{message:'x'.repeat(5000)}))).status,413);assert.equal((await svc.run(req('/api/chat',{message:1}))).status,400);assert.equal((await svc.run(new Request('https://example.test/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:'{'}))).status,400);});
test('worker router issues opaque cookie, keeps sessions isolated and enforces same origin',async()=>{const sessions=new Map();const env={API_LIMITER:{limit:async()=>({success:true})},SESSIONS:{idFromName:x=>x,get(id){if(!sessions.has(id))sessions.set(id,create());return {fetch:r=>sessions.get(id).run(r)};}},ASSETS:{fetch:async()=>new Response('html')}};const a=await route(req('/api/state'),env),b=await route(req('/api/state'),env);const ca=a.headers.get('set-cookie'),cb=b.headers.get('set-cookie');assert.match(ca,/lt_session=[a-f0-9]{64}; HttpOnly; SameSite=Strict/);assert.match(ca,/Secure/);assert.notEqual(ca,cb);const cookie=ca.split(';')[0];const mutate=new Request('https://example.test/api/action',{method:'POST',headers:{'content-type':'application/json',origin:'https://example.test',cookie},body:JSON.stringify({type:'note',text:'private to session A'})});assert.equal((await route(mutate,env)).status,200);const get=async c=>(await (await route(new Request('https://example.test/api/state',{headers:{cookie:c}}),env)).json());assert.equal((await get(cookie)).notes.length,1);assert.equal((await get(cb.split(';')[0])).notes.length,0);const forged=new Request('https://example.test/api/reset',{method:'POST',headers:{origin:'https://elsewhere.test',cookie}});assert.equal((await route(forged,env)).status,403);assert.equal((await route(req('/api/reset',{}),env)).status,401);assert.equal((await route(req('/api/unknown'),env)).status,404);assert.equal((await route(req('/api/chat'),env)).status,405);const page=await route(req('/'),env);assert.match(page.headers.get('content-security-policy'),/frame-ancestors 'none'/);});
test('API limiter rejects traffic and fails closed on binding errors',async()=>{
  let called=false;
  const env={API_LIMITER:{limit:async({key})=>{assert.equal(key,'unknown');return {success:false};}},SESSIONS:{get(){called=true;}}};
  assert.equal((await route(req('/api/state'),env)).status,429);assert.equal(called,false);
  env.API_LIMITER.limit=async()=>{throw Error('unavailable');};
  assert.equal((await route(req('/api/state'),env)).status,503);assert.equal(called,false);
});
test('public HTTP redirects to HTTPS while loopback development remains available',async()=>{
  const env={API_LIMITER:{limit:async()=>({success:true})},SESSIONS:{idFromName:x=>x,get(){return {fetch:async()=>new Response('local')};}}};
  const publicResponse=await route(new Request('http://demo.example/api/state?test=1'),env);
  assert.equal(publicResponse.status,308);assert.equal(publicResponse.headers.get('location'),'https://demo.example/api/state?test=1');assert.equal(publicResponse.headers.get('set-cookie'),null);
  const localResponse=await route(new Request('http://127.0.0.1:8787/api/state'),env);
  assert.equal(localResponse.status,200);assert.match(localResponse.headers.get('set-cookie'),/lt_session=/);
});
test('idle session expiry survives reconstruction and respects a renewed alarm',async()=>{
  const store=new Store();let time=now;let svc=create(store,{clock:()=>time});
  await svc.run(req('/api/action',{type:'note',text:'temporary'}));assert.equal(store.alarm,time+7*86400000);
  time+=7*86400000;svc=create(store,{clock:()=>time});store.alarm=null;await svc.expire();assert.equal(await store.get('state'),undefined);
  await svc.run(req('/api/action',{type:'note',text:'renewed'}));await svc.expire();assert.equal((await store.get('state')).notes[0].text,'renewed');
});
test('invalid requests still schedule expiry; alarm failure prevents state writes',async()=>{
  const store=new Store();const svc=create(store);
  assert.equal((await svc.run(req('/api/chat',{message:''}))).status,400);
  assert.equal(store.alarm,now+7*86400000);assert.ok(await store.get('state'));
  const broken=new Store();broken.setAlarm=async()=>{throw Error('storage unavailable');};
  assert.equal((await create(broken).run(req('/api/state'))).status,500);
  assert.equal(await broken.get('state'),undefined);
});
test('session queue rejects excess pending work instead of accumulating unbounded requests',async()=>{
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const svc=create(new Store(),{ai:{async run(){await gate;return {response:'done'};}}});
  const first=svc.run(req('/api/chat',{message:'hello'}));
  const waiting=Array.from({length:7},()=>svc.run(req('/api/state')));
  assert.equal((await svc.run(req('/api/state'))).status,429);release();
  assert.equal((await first).status,200);assert.ok((await Promise.all(waiting)).every(r=>r.status===200));
});
