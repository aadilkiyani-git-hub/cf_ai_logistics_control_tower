import {DAY, HttpError, MODEL, applyAction, cleanText, modelMessages, publicState, seed, isoDay} from './domain.mjs';
export const json=(value,status=200)=>Response.json(value,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export async function readJson(request,limit=4096){
  if(!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new HttpError(415,'Use application/json.');
  if(!request.body) throw new HttpError(400,'Invalid JSON.');
  const reader=request.body.getReader(), decoder=new TextDecoder();let size=0,body='';
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit){await reader.cancel();throw new HttpError(413,'Request too large.');}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();}finally{reader.releaseLock();}
  try{return JSON.parse(body);}catch{throw new HttpError(400,'Invalid JSON.');}
}
export function failure(error){return json({error:error instanceof HttpError?error.message:'Unexpected service error.'},error instanceof HttpError?error.status:500);}
export class SessionService {
  constructor(storage,{ai,quota,model=MODEL,clock=Date.now}={}){this.storage=storage;this.ai=ai;this.quota=quota;this.model=model;this.clock=clock;this.tail=Promise.resolve();this.pending=0;}
  run(request){
    if(this.pending>=8)return Promise.resolve(json({error:'Session busy. Try again shortly.'},429));
    this.pending++;
    const result=this.tail.then(async()=>{
      // Schedule before any state access, so even invalid requests that seed
      // a new object cannot leave data behind indefinitely. Fail closed if
      // the runtime cannot persist the retention alarm.
      if(this.storage.setAlarm)await this.storage.setAlarm(this.clock()+7*DAY);
      return this.handle(request);
    });
    this.tail=result.catch(()=>{});
    return result.catch(failure).finally(()=>{this.pending--;});
  }
  expire(){
    const result=this.tail.then(async()=>{
      // A request may have renewed the alarm before this handler ran.
      const alarm=await this.storage.getAlarm();
      if(alarm===null||alarm<=this.clock())await this.storage.deleteAll();
    });
    this.tail=result.catch(()=>{});return result;
  }
  async handle(request){
    const now=this.clock(), path=new URL(request.url).pathname;
    let state=await this.storage.get('state');
    if(!state){state=seed(isoDay(now));await this.storage.put('state',state);}
    if(path==='/api/state'&&request.method==='GET')return json(publicState(state,now));
    if(path==='/api/reset'&&request.method==='POST'){
      await readJson(request);const fresh=seed(isoDay(now));fresh.calls=state.calls;await this.storage.put('state',fresh);return json(publicState(fresh,now));
    }
    if(path==='/api/action'&&request.method==='POST'){
      applyAction(state,await readJson(request),now);await this.storage.put('state',state);return json(publicState(state,now));
    }
    if(path==='/api/chat'&&request.method==='POST'){
      const body=await readJson(request);const question=cleanText(body?.message);
      state.calls=state.calls.filter(t=>t>now-DAY);
      if(state.calls.length>=25||state.calls.filter(t=>t>now-60000).length>=4) throw new HttpError(429,'Session model limit reached. Try again later.');
      if(!this.ai||!this.quota) throw new HttpError(503,'Workers AI is not configured.');
      // Reserve a request before inference. Failed calls consume quota to bound costs.
      state.calls.push(now);await this.storage.put('state',state);
      if(!(await this.quota()))throw new HttpError(429,'Demo-wide model budget reached. Try again tomorrow.');
      let result;
      try{result=await this.ai.run(this.model,{messages:modelMessages(state,question,now),temperature:0.2,max_tokens:512});}catch{throw new HttpError(502,'Workers AI inference failed. No conversation turn was saved.');}
      if(typeof result?.response!=='string'||!result.response.trim())throw new HttpError(502,'Workers AI returned no text. No conversation turn was saved.');
      const at=new Date(now).toISOString();
      state.messages=[...state.messages,{role:'user',content:question,at},{role:'assistant',content:result.response.trim().slice(0,6000),at:new Date(this.clock()).toISOString()}].slice(-40);
      await this.storage.put('state',state);return json(publicState(state,this.clock()));
    }
    throw new HttpError(404,'Unknown endpoint.');
  }
}
export class QuotaService {
  constructor(storage,{limit=10,clock=Date.now}={}){this.storage=storage;this.limit=limit;this.clock=clock;this.tail=Promise.resolve();}
  reserve(){const result=this.tail.then(async()=>{const day=isoDay(this.clock());let q=await this.storage.get('quota');if(!q||q.day!==day)q={day,count:0};if(q.count>=this.limit)return false;q.count++;await this.storage.put('quota',q);return true;});this.tail=result.catch(()=>{});return result;}
}
