import { DurableObject } from 'cloudflare:workers';
import { SessionService, QuotaService, json } from './session.mjs';
import { route } from './router.mjs';
export class LogisticsSession extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.service=new SessionService(ctx.storage,{ai:env.AI,model:env.AI_MODEL,quota:async()=>{const stub=env.QUOTA.get(env.QUOTA.idFromName('global-model-budget'));const response=await stub.fetch('https://quota.internal/reserve',{method:'POST'});return response.ok;}});}
  fetch(request){return this.service.run(request);}
  alarm(){return this.service.expire();}
}
export class ModelQuota extends DurableObject {
  constructor(ctx,env){super(ctx,env);const n=Number(env.DAILY_MODEL_LIMIT);this.service=new QuotaService(ctx.storage,{limit:Number.isSafeInteger(n)&&n>0?n:10});}
  async fetch(request){if(request.method!=='POST'||new URL(request.url).pathname!=='/reserve')return json({error:'Unknown endpoint.'},404);return (await this.service.reserve())?json({reserved:true}):json({reserved:false},429);}
}
export default {fetch:route};
