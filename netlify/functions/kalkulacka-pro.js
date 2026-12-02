"use strict";
const {environment}=require("./_shared/calculator-environment");
const env=()=>environment();
const TERMS_VERSION="2026-12-01-v2";
async function termsAccepted(c,u){const rows=await db(c,"kalkulacka_terms_acceptance?select=version&auth_user_id=eq."+encodeURIComponent(u.id)+"&firma_id=eq."+encodeURIComponent(String(u.firm))+"&version=eq."+TERMS_VERSION+"&limit=1");return rows.length===1;}
const plans=()=>({monthly:{id:env().monthly,amount:799,interval:"month"},yearly:{id:env().yearly,amount:7900,interval:"year"}});
const json=(statusCode,data)=>({statusCode,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"},body:JSON.stringify(data)});
function config(){
 const e=env(),key=process.env.SUPABASE_SERVICE_ROLE_KEY,stripe=process.env.STRIPE_SECRET_KEY;
 if(!key||!stripe?.startsWith(e.live?"sk_live_":"sk_test_"))throw Error("PRO credentials mismatch");
 return {...e,key,stripe,plans:plans()};
}
async function db(c,path,method="GET",body,prefer){
 const res=await fetch(c.db+"/rest/v1/"+path,{method,headers:{apikey:c.key,Authorization:"Bearer "+c.key,"Content-Type":"application/json",...(prefer?{Prefer:prefer}:{})},...(body?{body:JSON.stringify(body)}:{})});
 if(!res.ok)throw Error("PRO DB HTTP "+res.status);
 const raw=await res.text();return raw?JSON.parse(raw):null;
}
async function stripe(c,path,params,idempotency){
 const res=await fetch("https://api.stripe.com/v1/"+path,{method:params?"POST":"GET",headers:{Authorization:"Bearer "+c.stripe,"Stripe-Version":"2025-03-31.basil",...(params?{"Content-Type":"application/x-www-form-urlencoded"}:{}),...(idempotency?{"Idempotency-Key":idempotency}:{})},...(params?{body:new URLSearchParams(params).toString()}:{})});
 const result=await res.json();
 if(!res.ok)throw Error("PRO Stripe HTTP "+res.status+" "+String(result.error?.code||""));
 if(typeof result.livemode==='boolean'&&result.livemode!==c.live)throw Error("Unexpected Stripe mode");
 return result;
}
async function identity(c,event){
 const token=/^Bearer\s+(.+)$/i.exec(event.headers?.authorization||event.headers?.Authorization||"")?.[1];
 if(!token)return null;
 const res=await fetch(c.db+"/auth/v1/user",{headers:{apikey:c.key,Authorization:"Bearer "+token}});
 if(!res.ok)return null;
 const user=await res.json();if(!user.id)return null;
 const firms=await db(c,"firmy?select=id,stav&auth_user_id=eq."+encodeURIComponent(user.id)+"&limit=2");
 if(firms.length!==1||firms[0].stav!=="aktivna")return null;
 return {id:user.id,firm:firms[0].id};
}
async function mapping(c,u,create=false){
 const query="kalkulacka_pro_customers?auth_user_id=eq."+encodeURIComponent(u.id)+"&select=*&limit=1";
 let rows=await db(c,query);
 if(!rows.length&&create){
  const customer=await stripe(c,"customers",{"metadata[dopytai_pro_user]":u.id,"metadata[firma_id]":String(u.firm)},"dopytai-pro-customer-"+u.id);
  await db(c,"kalkulacka_pro_customers?on_conflict=auth_user_id","POST",{auth_user_id:u.id,firma_id:u.firm,stripe_customer_id:customer.id},"resolution=ignore-duplicates,return=minimal");
  rows=await db(c,query);
 }
 if(rows.length&&String(rows[0].firma_id)!==String(u.firm))throw Error("PRO identity mismatch");
 return rows[0]||null;
}
async function subscriptions(c,m){
 if(!m)return [];
 const out=[];let cursor="";
 do{
  const data=await stripe(c,"subscriptions?status=all&limit=100&customer="+encodeURIComponent(m.stripe_customer_id)+(cursor?"&starting_after="+encodeURIComponent(cursor):""));
  if(!Array.isArray(data.data))throw Error("Invalid Stripe subscriptions");
  out.push(...data.data);
  cursor=data.has_more?data.data.at(-1)?.id:"";
  if(data.has_more&&!cursor)throw Error("Invalid Stripe pagination");
 }while(cursor);
 return out.filter(s=>s.livemode===c.live&&s.customer===m.stripe_customer_id&&s.metadata?.dopytai_pro_user===m.auth_user_id&&s.items?.data?.some(i=>Object.values(plans()).some(p=>p.id===i.price?.id)));
}
function active(subs){
 const now=Math.floor(Date.now()/1000);
 return subs.some(s=>s.status==="active"&&!s.pause_collection&&s.items.data.some(i=>Object.values(plans()).some(p=>p.id===i.price?.id)&&Number(i.current_period_end||s.current_period_end)>now));
}
async function hasPro(event){const c=config();const u=await identity(c,event);return u&&await termsAccepted(c,u)&&active(await subscriptions(c,await mapping(c,u)))?u:null;}

async function calculatorData(c,u,b){
 const firm=encodeURIComponent(String(u.firm));
 const id=v=>{if(!/^[1-9][0-9]{0,18}$/.test(String(v)))throw Error("Invalid record ID");return String(v)};
 const clean=(v,keys)=>{if(!v||typeof v!=="object"||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error("Invalid fields");return Object.fromEntries(keys.filter(k=>Object.hasOwn(v,k)).map(k=>[k,v[k]]))};
 const priceKeys=["typ","nazov","jednotka","cena"],offerKeys=["cislo_ponuky","dodavatel_nazov","dodavatel_ico","dodavatel_kontakt","zakaznik","miesto_realizacie","predmet","poznamky","datum_vystavenia","platnost_do","stav","sadzba_dph","zlava_percent"],lineKeys=["typ","nazov","mnozstvo","jednotka","jednotkova_cena","poradie"];
 const owned=async v=>{const q=await db(c,"kalkulacka_ponuky?select=id&id=eq."+id(v)+"&firma_id=eq."+firm+"&limit=1");if(q.length!==1)throw Error("Offer unavailable");return id(v)};
 switch(b.operation){
 case "prices":return db(c,"kalkulacka_cennik?select=id,typ,nazov,jednotka,cena&firma_id=eq."+firm+"&order=id.asc&limit=301");
 case "priceCreate":return db(c,"kalkulacka_cennik","POST",{...clean(b.data,priceKeys),firma_id:u.firm});
 case "priceUpdate":return db(c,"kalkulacka_cennik?id=eq."+id(b.id)+"&firma_id=eq."+firm,"PATCH",clean(b.data,priceKeys));
 case "priceDelete":return db(c,"kalkulacka_cennik?id=eq."+id(b.id)+"&firma_id=eq."+firm,"DELETE");
 case "schema":return db(c,"kalkulacka_ponuky?select=dodavatel_nazov,dodavatel_ico,dodavatel_kontakt&firma_id=eq."+firm+"&limit=0");
 case "offers":return db(c,"kalkulacka_ponuky?select=id,cislo_ponuky,zakaznik,stav,datum_vystavenia&firma_id=eq."+firm+"&order=id.desc&limit=100");
 case "offer":return db(c,"kalkulacka_ponuky?select=*&id=eq."+id(b.id)+"&firma_id=eq."+firm+"&limit=1");
 case "lines":return db(c,"kalkulacka_polozky?select=typ,nazov,mnozstvo,jednotka,jednotkova_cena&ponuka_id=eq."+await owned(b.id)+"&order=poradie.asc");
 case "offerSave":{
 if(!Array.isArray(b.lines)||!b.lines.length||b.lines.length>500)throw Error("Invalid lines");
 return db(c,"rpc/kalkulacka_pro_save_offer","POST",{p_firma:u.firm,p_offer:{...clean(b.data,offerKeys),cislo_ponuky:null},p_lines:b.lines.map(v=>clean(v,lineKeys))});
 }
 default:throw Error("Invalid calculator operation");
 }
}


 // Replay the original idempotent request, never invent a second session for the same attempt.
 // Keep these parameters stable for reservations made before the checkout-switch update.
async function checkoutSession(c,u,m,a){
 const expiry=Math.floor(Date.parse(a.expires_at)/1000);
 if(!c.plans[a.plan]||!Number.isFinite(expiry)||!a.attempt_id)throw Error("Invalid checkout reservation");
 const session=await stripe(c,"checkout/sessions",{mode:"subscription",customer:m.stripe_customer_id,"payment_method_types[0]":"card","line_items[0][price]":c.plans[a.plan].id,"line_items[0][quantity]":"1",client_reference_id:u.id,"metadata[dopytai_pro_user]":u.id,"subscription_data[metadata][dopytai_pro_user]":u.id,"subscription_data[metadata][firma_id]":String(u.firm),success_url:c.host+"/kalkulacka.html?pro=success",cancel_url:c.host+"/kalkulacka.html?pro=cancel",expires_at:String(expiry)},"dopytai-pro-checkout-"+a.attempt_id);
 if(typeof session.id!=="string"||!session.id.startsWith(c.live?"cs_live_":"cs_test_"))throw Error("Invalid checkout ID");
 return getCheckout(c,u,m,session.id);
}
async function getCheckout(c,u,m,id){
 const session=await stripe(c,"checkout/sessions/"+encodeURIComponent(id));
 if(session.id!==id||session.livemode!==c.live||session.mode!=="subscription"||session.customer!==m.stripe_customer_id||session.client_reference_id!==u.id||session.metadata?.dopytai_pro_user!==u.id)throw Error("Checkout identity mismatch");
 return session;
}
async function expireCheckout(c,u,m,a,session){
 if(session.payment_status!=="unpaid")return false;
 if(session.status==="expired")return true;
 if(session.status!=="open")return false;
 try{
  await stripe(c,"checkout/sessions/"+encodeURIComponent(session.id)+"/expire",{},"dopytai-pro-expire-"+a.attempt_id);
 }catch(e){
  // A concurrent request may have expired or completed the session. Trust only a fresh GET.
  console.warn("DopytAI checkout expiration:",e.message);
 }
 const current=await getCheckout(c,u,m,session.id);
 return current.status==="expired"&&current.payment_status==="unpaid";
}
async function replaceCheckout(c,u,a,plan){
 // Compare-and-swap: only one concurrent request can replace this exact reservation.
 const next={attempt_id:require("node:crypto").randomUUID(),plan,expires_at:new Date((Math.floor(Date.now()/1000)+3600)*1000).toISOString()};
 const rows=await db(c,"kalkulacka_pro_checkout?auth_user_id=eq."+encodeURIComponent(u.id)+"&attempt_id=eq."+encodeURIComponent(a.attempt_id),"PATCH",next,"return=representation");
 if(!Array.isArray(rows)||rows.length!==1)return null;
 if(rows[0].attempt_id!==next.attempt_id||rows[0].plan!==plan||rows[0].auth_user_id!==u.id)throw Error("Checkout reservation mismatch");
 return rows[0];
}

exports.hasPro=hasPro;
exports.handler=async event=>{
 if(event.httpMethod!=="POST")return json(405,{error:"Method not allowed"});
 try{
  const c=config();let b;try{if((event.body||"").length>500000)throw Error();b=JSON.parse(event.body||"{}")}catch{return json(400,{error:"Neplatná požiadavka"})}
  const u=await identity(c,event);if(!u)return json(401,{error:"Prihláste sa do aktívneho firemného účtu."});
  if(b.action==="acceptTerms"){if(b.termsVersion!==TERMS_VERSION)return json(400,{error:"Neplatná verzia podmienok."});await db(c,"kalkulacka_terms_acceptance?on_conflict=auth_user_id,firma_id,version","POST",{auth_user_id:u.id,firma_id:u.firm,version:TERMS_VERSION},"resolution=ignore-duplicates,return=minimal");return json(200,{ok:true});}
  if(b.action==="data"){if(!await termsAccepted(c,u))return json(428,{error:"Najprv prijmite podmienky kalkulačky."});if(!active(await subscriptions(c,await mapping(c,u))))return json(403,{error:"Táto funkcia vyžaduje aktívne PRO."});return json(200,{data:await calculatorData(c,u,b)})}
  if(b.action==="companyLogo"){
   const path="kalkulacka_firemne_logo?firma_id=eq."+encodeURIComponent(String(u.firm));
   if(b.operation==="get"){const rows=await db(c,path+"&select=logo_data&limit=1");return json(200,{logo:rows[0]?.logo_data||""})}
   if(b.operation==="remove"){await db(c,path,"DELETE");return json(200,{ok:true})}
   if(b.operation==="save"){if(!await termsAccepted(c,u))return json(428,{error:"Najprv prijmite podmienky kalkulačky."});
    const value=b.logo;
    if(typeof value!=="string"||value.length>80000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))return json(400,{error:"Neplatné logo."});
    const bytes=Buffer.from(value.split(",")[1],"base64");
    if(bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)return json(400,{error:"Neplatný JPEG."});
    await db(c,"kalkulacka_firemne_logo?on_conflict=firma_id","POST",{firma_id:u.firm,logo_data:value,updated_at:new Date().toISOString()},"resolution=merge-duplicates,return=minimal");
    return json(200,{ok:true});
   }
   return json(400,{error:"Neplatná operácia."});
  }
  if(b.action==="status"){const m=await mapping(c,u);return json(200,{active:active(await subscriptions(c,m)),termsAccepted:await termsAccepted(c,u)})}
  if(b.action==="portal"){const m=await mapping(c,u);if(!m)return json(404,{error:"Predplatné ešte nemáte."});const portal=await stripe(c,"billing_portal/sessions",{customer:m.stripe_customer_id,return_url:c.host+"/kalkulacka.html"});return json(200,{url:portal.url})}
  if(b.action!=="checkout"||!Object.prototype.hasOwnProperty.call(c.plans,b.plan))return json(400,{error:"Neplatný plán."});
  if(!await termsAccepted(c,u))return json(428,{error:"Najprv prijmite podmienky kalkulačky."});
  const selected=c.plans[b.plan],price=await stripe(c,"prices/"+selected.id);
  if(price.livemode!==c.live||!price.active||price.product!==c.product||price.currency!=="eur"||price.unit_amount!==selected.amount||price.recurring?.interval!==selected.interval||price.recurring?.interval_count!==1)throw Error("PRO price mismatch");
  const m=await mapping(c,u,true);
  const blocked=s=>!["canceled","incomplete_expired"].includes(s.status);
  // Set invoice language on the mapped customer, without changing checkout idempotency.
  const customer=await stripe(c,"customers/"+encodeURIComponent(m.stripe_customer_id));
  if(customer.id!==m.stripe_customer_id||customer.deleted||customer.metadata?.dopytai_pro_user!==u.id||String(customer.metadata?.firma_id)!==String(u.firm))throw Error("PRO customer identity mismatch");
  if(customer.preferred_locales?.[0]!=="sk")await stripe(c,"customers/"+encodeURIComponent(customer.id),{"preferred_locales[0]":"sk"});
  if((await subscriptions(c,m)).some(blocked))return json(409,{error:"Predplatné už existuje. Spravujte ho v zákazníckom portáli."});
  // Copy the verified firm's existing billing details before the first invoice is created.
  const firms=await db(c,"firmy?select="+encodeURIComponent("názov,ico,fakturacna_ulica,fakturacne_psc,fakturacne_mesto")+"&id=eq."+encodeURIComponent(String(u.firm))+"&auth_user_id=eq."+encodeURIComponent(u.id)+"&limit=2");
  if(firms.length!==1)throw Error("Billing identity mismatch");
  const f=firms[0], clean=v=>String(v??"").trim();
  const name=clean(f["názov"]),ico=clean(f.ico),street=clean(f.fakturacna_ulica),postal=clean(f.fakturacne_psc),city=clean(f.fakturacne_mesto);
  const billing={};
  if(name)billing.name=name;
  if(street&&city&&/^\d{3}\s?\d{2}$/.test(postal)){
   Object.assign(billing,{"address[line1]":street,"address[city]":city,"address[postal_code]":postal,"address[country]":"SK"});
  }
  if(/^\d{8}$/.test(ico)){
   const fields=(customer.invoice_settings?.custom_fields||[]).filter(v=>v.name!=="IČO");
   if(fields.length<4){
    fields.push({name:"IČO",value:ico});
    fields.forEach((v,i)=>{billing["invoice_settings[custom_fields]["+i+"][name]"]=v.name;billing["invoice_settings[custom_fields]["+i+"][value]"]=v.value});
   }
  }
  if(Object.keys(billing).length)await stripe(c,"customers/"+encodeURIComponent(customer.id),billing);
  let a=await db(c,"rpc/kalkulacka_pro_reserve_checkout","POST",{p_user:u.id,p_plan:b.plan});
  const expiry=Math.floor(Date.parse(a.expires_at)/1000);
  // A new Stripe Checkout needs at least 30 minutes remaining. Fail closed near expiry.
  if(expiry-Math.floor(Date.now()/1000)<1805)return json(409,{error:"Rozpracovaná platba čoskoro vyprší. Skúste neskôr."});
  if((await subscriptions(c,m)).some(blocked))return json(409,{error:"Predplatné už existuje."});
  let session=await checkoutSession(c,u,m,a);
  if(session.status==="complete"||session.payment_status!=="unpaid")return json(409,{error:"Platba už bola dokončená alebo sa spracúva. Overte stav predplatného."});
  if(a.plan!==b.plan||session.status==="expired"){
   if(!await expireCheckout(c,u,m,a,session))return json(409,{error:"Pôvodnú platbu sa nepodarilo bezpečne ukončiť. Overte stav predplatného a skúste znova."});
   if((await subscriptions(c,m)).some(blocked))return json(409,{error:"Predplatné už existuje."});
   a=await replaceCheckout(c,u,a,b.plan);
   if(!a)return json(409,{error:"Výber predplatného sa medzitým zmenil. Skúste znova."});
   if((await subscriptions(c,m)).some(blocked))return json(409,{error:"Predplatné už existuje."});
   session=await checkoutSession(c,u,m,a);
  }
  if(session.status!=="open"||session.payment_status!=="unpaid"||!session.url)return json(409,{error:"Platobná relácia už nie je otvorená. Overte stav predplatného a skúste znova."});
  return json(200,{url:session.url});
 }catch(e){console.error("DopytAI PRO:",e.message);return json(502,{error:"Predplatné sa nepodarilo overiť alebo pripraviť."})}
};
