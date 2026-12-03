import { DurableObject } from 'cloudflare:workers';
import { SessionService, QuotaService, json, readJson, reserveModelQuota } from './session.mjs';
import { route } from './router.mjs';
export class LogisticsSession extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.service=new SessionService(ctx.storage,{ai:env.AI,model:env.AI_MODEL,quota:request=>reserveModelQuota(env.QUOTA,request)});}
  fetch(request){return this.service.run(request);}
  alarm(){return this.service.expire();}
}
export class ModelQuota extends DurableObject {
  constructor(ctx,env){super(ctx,env);const n=Number(env.DAILY_MODEL_LIMIT),a=Number(env.DAILY_ADDRESS_LIMIT);this.service=new QuotaService(ctx.storage,{limit:Number.isSafeInteger(n)&&n>0?n:10});this.addressLimit=Number.isSafeInteger(a)&&a>0?a:3;}
  async fetch(request){const path=new URL(request.url).pathname;if(request.method!=='POST'||!['/reserve','/reserve-address','/pseudonym','/available'].includes(path))return json({error:'Unknown endpoint.'},404);if(path==='/available')return (await this.service.available())?json({available:true}):json({available:false},429);if(path==='/pseudonym'){const {address}=await readJson(request);if(typeof address!=='string'||!(/^[a-f0-9:.]{1,45}$/i.test(address)||address==='unknown'))return json({error:'Invalid address.'},400);return json({key:await this.service.addressKey(address)});}return (await this.service.reserve(path==='/reserve-address'?this.addressLimit:undefined))?json({reserved:true}):json({reserved:false},429);}
  alarm(){return this.service.expire();}
}
export default {fetch:route};
