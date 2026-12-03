// Test harness only: no Cloudflare runtime and no live inference. Never deploy this file.
import {createServer} from 'node:http';
import {Readable} from 'node:stream';
import {readFile} from 'node:fs/promises';
import {route} from '../src/router.mjs';
import {SessionService,QuotaService} from '../src/session.mjs';
class MemoryStore{map=new Map();async get(k){return structuredClone(this.map.get(k));}async put(k,v){this.map.set(k,structuredClone(v));}}
const sessions=new Map(), quota=new QuotaService(new MemoryStore(),{limit:1000});
const files={'/':'index.html','/app.js':'app.js','/styles.css':'styles.css'};
const types={'index.html':'text/html','app.js':'text/javascript','styles.css':'text/css'};
const env={API_LIMITER:{async limit(){return {success:true};}},SESSIONS:{idFromName:x=>x,get(id){if(!sessions.has(id))sessions.set(id,new SessionService(new MemoryStore(),{quota:()=>quota.reserve(),ai:{async run(_model,{messages}){return {response:'[TEST DOUBLE — NOT LIVE AI]\nReceived: '+messages.at(-1).content};}}}));return {fetch:r=>sessions.get(id).run(r)};}},ASSETS:{async fetch(req){const file=files[new URL(req.url).pathname];if(!file)return new Response('Not found',{status:404});return new Response(await readFile(new URL('../public/'+file,import.meta.url)),{headers:{'content-type':types[file]}});}}};
const server=createServer(async (req,res)=>{try{const opts={method:req.method,headers:req.headers};if(!['GET','HEAD'].includes(req.method)){opts.body=Readable.toWeb(req);opts.duplex='half';}const response=await route(new Request('http://'+req.headers.host+req.url,opts),env);res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch(e){res.writeHead(500);res.end('Local test harness error');console.error(e);}});
server.listen(Number(process.env.PORT||8788),'127.0.0.1',()=>console.log('Local test harness ready (mock AI only).'));
