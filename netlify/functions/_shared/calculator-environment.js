"use strict";
const TEST={live:false,host:"https://deploy-preview-16--sparkly-choux-e2b050.netlify.app",db:"https://pwtvquyefpucjufvwnxp.supabase.co",product:"prod_Vh7Mahv3IGqyLt",monthly:"price_1Ufj87KFSmmgtcDgO5480WMu",yearly:"price_1UfjBKKFSmmgtcDgmKVWsb1q"};
const LIVE={live:true,host:"https://dopytai24.sk",db:"https://unwoolvttaljwbkgwmuy.supabase.co",product:"prod_VizkVUixnfx3u4",monthly:"price_1UhXkdGuIpRs2gTufCuIpLBy",yearly:"price_1UhXoWGuIpRs2gTuVIOWsipg"};
function environment(env=process.env){
 const mode=env.DOPYTAI_PAYMENT_ENV;
 const cfg=mode==="live"?LIVE:mode==="test"?TEST:null;
 if(!cfg||String(env.SUPABASE_URL||"").replace(/\/$/,"")!==cfg.db)throw Error("Calculator environment mismatch");
 if(env.CONTEXT&&env.CONTEXT!==(cfg.live?"production":"deploy-preview"))throw Error("Calculator context mismatch");
 if(env.BRANCH&&env.BRANCH!==(cfg.live?"main":"fix/pro-invoice-billing-details"))throw Error("Calculator branch mismatch");
 if(env.REVIEW_ID&&(cfg.live||String(env.REVIEW_ID)!=="16"))throw Error("Calculator review mismatch");
 if(env.DEPLOY_PRIME_URL){
  const host=new URL(env.DEPLOY_PRIME_URL).hostname;
  if(!(cfg.live?["dopytai24.sk","www.dopytai24.sk","sparkly-choux-e2b050.netlify.app"]:[new URL(cfg.host).hostname]).includes(host))throw Error("Calculator host mismatch");
 }
 return cfg;
}
module.exports={environment};
