import http from 'node:http';import fs from 'node:fs/promises';import path from 'node:path';import {fileURLToPath} from 'node:url';import {timingSafeEqual} from 'node:crypto';
const E=process.env,root=path.join(path.dirname(fileURLToPath(import.meta.url)),'public');const cfg={naver:!!(E.NAVER_CLIENT_ID&&E.NAVER_CLIENT_SECRET),ebay:!!(E.EBAY_CLIENT_ID&&E.EBAY_CLIENT_SECRET),shopping:!!E.SERPAPI_KEY,local:!!E.KAKAO_REST_API_KEY,ai:!!E.OPENAI_API_KEY,epc:!!E.EPC_FEED_URL,tecdoc:!!E.TECDOC_FEED_URL,usedKR:!!E.USED_KR_FEED_URL,tradeKR:!!E.TRADE_KR_FEED_URL,diagrams:!!E.DIAGRAM_FEED_URL,localData:!!E.DATA_FILE};const token=E.APP_TOKEN;if(!token||token.length<16){console.error('APP_TOKEN (minimum 16 characters) required');process.exit(1)}
const safe=s=>{try{let u=new URL(s);return u.protocol==='https:'?u.href:''}catch{return''}},num=s=>s!=null&&s!==''&&Number.isFinite(+s)?+s:null,url=(u,p)=>u+'?'+new URLSearchParams(p);async function get(u,o={}){let r=await fetch(u,{...o,signal:AbortSignal.timeout(18000)});if(!r.ok)throw Error('HTTP '+r.status);let d=await r.json();if(d.error)throw Error('provider error');return d}const clean=s=>String(s||'').replace(/<[^>]*>/g,'').replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>');let et='',expiry=0;async function ebayToken(){if(et&&Date.now()<expiry)return et;let d=await get('https://api.ebay.com/identity/v1/oauth2/token',{method:'POST',headers:{Authorization:'Basic '+Buffer.from(E.EBAY_CLIENT_ID+':'+E.EBAY_CLIENT_SECRET).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'client_credentials',scope:'https://api.ebay.com/oauth/api_scope'})});et=d.access_token;expiry=Date.now()+Math.max(0,d.expires_in-60)*1000;return et}
async function naver(q){let d=await get(url('https://openapi.naver.com/v1/search/shop.json',{query:q,display:30}),{headers:{'X-Naver-Client-Id':E.NAVER_CLIENT_ID,'X-Naver-Client-Secret':E.NAVER_CLIENT_SECRET}});return(d.items||[]).map(x=>({source:'네이버 쇼핑',title:clean(x.title),seller:x.mallName,brand:x.brand,displayPrice:x.lprice?Number(x.lprice).toLocaleString('ko-KR')+'원':'',amount:num(x.lprice),currency:'KRW',image:safe(x.image),url:safe(x.link),condition:''}))}
async function ebay(q,used){let t=await ebayToken(),d=await get(url('https://api.ebay.com/buy/browse/v1/item_summary/search',{q:q.slice(0,100),limit:30,...(used?{filter:'conditionIds:{3000|4000|5000|6000}'}:{})}),{headers:{Authorization:'Bearer '+t,'X-EBAY-C-MARKETPLACE-ID':'EBAY_US','X-EBAY-C-ENDUSERCTX':'contextualLocation=country%3DKR'}});return(d.itemSummaries||[]).map(x=>({source:'eBay',title:x.title,seller:x.seller?.username,displayPrice:[x.price?.currency,x.price?.value].filter(Boolean).join(' '),amount:num(x.price?.value),currency:x.price?.currency||'',condition:x.condition||'',shipCountry:x.itemLocation?.country||'',shippingAmount:num(x.shippingOptions?.[0]?.shippingCost?.value),shippingCurrency:x.shippingOptions?.[0]?.shippingCost?.currency||'',shippingText:x.shippingOptions?.[0]?.shippingCost?[x.shippingOptions[0].shippingCost.currency,x.shippingOptions[0].shippingCost.value].join(' '):'',image:safe(x.image?.imageUrl),url:safe(x.itemWebUrl)}))}
const shoppingCache=new Map();
async function shopping(q,market='kr'){
 const k=market+'|'+q.toLowerCase();let hit=shoppingCache.get(k);if(hit&&Date.now()-hit.t<900000)return hit.items;
 let d;try{d=await get(url('https://serpapi.com/search.json',{engine:'google_shopping',q,gl:market,hl:market==='kr'?'ko':market==='de'?'de':'en',google_domain:'google.com',api_key:E.SERPAPI_KEY}));}catch(e){if(/HTTP (401|403|429)/.test(e.message))throw e;throw Error('shopping unavailable')}
 const raw=[...(d.shopping_results||[]),...(d.inline_shopping_results||[])],when=new Date().toISOString();
 let items=raw.slice(0,60).map(x=>({source:'Google Shopping',title:clean(x.title),seller:x.source,...parseMoney(x.price,market,x.currency||x.price_currency,x.extracted_price,x.product_link||x.link,true),condition:x.second_hand_condition||'',shippingText:x.delivery||'',image:safe(x.thumbnail),url:safe(x.product_link||x.link),updatedAt:when,market,productId:x.product_id||''})).filter(x=>x.title);
 if(shoppingCache.size>=150)shoppingCache.delete(shoppingCache.keys().next().value);
 shoppingCache.set(k,{t:Date.now(),items});return items
}
function partNorm(x){return String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,'')}
function pnMatch(text,p){const n=partNorm(p);return n.length>=5&&/\d/.test(n)&&new RegExp('(^|[^A-Z0-9])'+n.split('').join('[\\s.\\-_/]*')+'(?![A-Z0-9])','i').test(String(text||''))}
function partProfile(c){
 const v=c.vehicle||{},cat=String(c.category||''),main=cat==='water'&&/^(워터펌프|메인 워터펌프|엔진 워터펌프|water pump|engine water pump)$/i.test(String(c.part||'').trim())&&partNorm(v.make)==='AUDI'&&partNorm(v.model)==='A8'&&partNorm(v.engine)==='CTEC'&&+v.year>=2013&&+v.year<=2018;
 return main?{oe:['057121011P','057121011R'],alt:['P697-TH'],sources:[{title:'Winparts HEPU P697-TH: A8 4.2 TDI CTEC',url:'https://www.winparts.ie/cooling-system-heating/car-cooling-system/water-pump/c650/water-pump-engine-cooling/p1629220.html'},{title:'AUTODOC A8 4.2 TDI 385 hp CTEC application',url:'https://www.autodoc.parts/car-parts/water-pump-10191/audi/a8/a8-4h/53315-4-2-tdi-quattro'}]}:null
}
function partKind(c,t){
 t=String(t||'').toLowerCase();const cat=c.category;
 if(/수중\s*펌프|공사용|양수기|농업용|어항|분수|정수기|세탁기|가정용|워터펌프\s*플라이어|플라이어|수공구|렌치|펜치|\b(?:submersible|sump pump|aquarium|pond pump|fountain pump|garden pump|water pump pliers|pliers|wrench|spanner|washing machine|pressure washer|bilge pump)\b/i.test(t))return false;
 const groups={water:/워터\s*펌프|냉각수\s*펌프|물펌프|water\s*pump|coolant\s*pump|wasserpumpe|pompe à eau/i,oil:/오일\s*필터|oil\s*filter|ölfilter/i,air:/에어\s*필터|흡기\s*필터|공기\s*필터|air\s*filter|luftfilter/i,cabin:/캐빈\s*필터|에어컨\s*필터|실내\s*필터|항균\s*필터|cabin\s*(?:air\s*)?filter|pollen\s*filter|innenraumfilter/i};
 if(cat==='water'&&(!groups.water.test(t)||/\b(?:auxiliary|aux|electric|secondary|additional|circulation)\s+(?:water|coolant|pump)|보조\s*(?:워터|냉각수)?\s*펌프|전동\s*(?:워터|냉각수)?\s*펌프|전기\s*워터펌프/i.test(t)))return false;
 if(groups[cat])return groups[cat].test(t);
 let clean=x=>String(x||'').toLowerCase().replace(/[^a-z0-9가-힣]+/g,'').trim(),z=clean(t),k=clean(c.part),en=clean(c.english);return (k.length>=2&&z.includes(k))||(en.length>=4&&z.includes(en))
}
function vehicleEvidence(c,t){
 let v=c.vehicle||{},text=String(t||'').toUpperCase(),flat=partNorm(text),model=partNorm(v.model),engine=partNorm(v.engine),make=partNorm(v.make);
 let e=engine.length>=3&&new RegExp('(^|[^A-Z0-9])'+engine+'(?![A-Z0-9])','i').test(text);
 let m=model.length>=2&&new RegExp('(^|[^A-Z0-9])'+model+'(?![A-Z0-9])','i').test(text);
 let k=String(v.model||'').trim();if(/[가-힣]/.test(k))m=text.includes(k);
 let maker=(make.length>=3&&flat.includes(make))||({AUDI:/아우디/,HONDA:/혼다/,HYUNDAI:/현대/,KIA:/기아/,VOLKSWAGEN:/폭스바겐/}[make]?.test(text)||false);
 let ch=String(v.chassis||'').split(/[\s/]+/).filter(x=>x.length>=2).some(x=>new RegExp('(^|[^A-Z0-9])'+partNorm(x)+'(?![A-Z0-9])','i').test(text));
 let trim=String(v.trim||'').match(/\d\.\d\s*(?:TDI|TFSI|VGT|GDI|V6|V8|DIESEL)/i)?.[0];let tr=!!trim&&flat.includes(partNorm(trim));
 return {engine:e,model:m,make:maker,chassis:ch,trim:tr,strong:e||(m&&(ch||tr))||(m&&maker&&!engine)}
}
function assessOffer(o,c){
 const t=[o.title,o.mpn,o.brand].filter(Boolean).join(' '),v=vehicleEvidence(c,t),profile=partProfile(c);
 if(!partKind(c,t)||/\b(?:does not fit|not compatible|not for)\b|호환불가|장착불가|적용불가/i.test(t))return null;
 const known=profile?[...profile.oe,...profile.alt]:[...(Array.isArray(c.registeredOE)?c.registeredOE:[]),...(Array.isArray(c.registeredAlt)?c.registeredAlt:[])];
 const exact=known.some(p=>pnMatch(t,p));
 if(profile){
  if(/\b(?:4\.2\s*FSI|2\.0\s*(?:TDI|TFSI)|3\.0\s*(?:TDI|TFSI)|CDSB)\b/i.test(t)&&!v.engine&&!v.trim)return null;
  if(!exact)return null;
  return {...o,relevance:'catalog_candidate',relevanceScore:100,relevanceNote:'CTEC 공개 적용표 교차품번 일치 · VIN 최종 확인 필요'}
 }
 const any=[...(Array.isArray(c.oe)?c.oe:[]),...(Array.isArray(c.alt)?c.alt:[])].some(p=>pnMatch(t,p));
 if(exact)return {...o,relevance:'registered_number',relevanceScore:90,relevanceNote:'등록 품번과 부품 종류 일치 · 실제 적용 확인 필요'};
 if(v.strong)return {...o,relevance:'vehicle_candidate',relevanceScore:any?75:60,relevanceNote:'차량 및 부품명 근거 일치 · 품번 확인 필요'};
 return null
}
function shoppingPlan(c,ids,model,part,en){
 const v=c.vehicle||{},profile=partProfile(c),short=[v.make,v.model,v.chassis,v.engine,v.trim].map(x=>val(x,40)).filter(Boolean).join(' '),plan=[];
 const trusted=profile?[...profile.oe,...profile.alt]:[...arr(c.registeredOE),...arr(c.registeredAlt)];
 const nums=trusted.slice(0,3).map(x=>'"'+partNorm(x)+'"').join(' OR ');
 const add=(q,m)=>{q=q.trim().replace(/\s+/g,' ');if(q&&!plan.some(x=>x.q===q&&x.m===m))plan.push({q,m})};
 const base=(name,market)=>[profile?'Audi A8 4.2 TDI CTEC':short,name,nums?'('+nums+')':'',market==='kr'?'자동차':'automotive'].filter(Boolean).join(' ');
 if(c.region!=='world')add(base(part,'kr'),'kr');
 if(c.region!=='kr'){add(base(en||part,'us'),'us');add(base(en||part,'gb'),'gb');add(base(profile?'Wasserpumpe':en||part,'de'),'de')}
 return plan.slice(0,4)
}
const documentCache=new Map();
async function documentSearch(c){
 const v=c.vehicle||{},kind=c.kind==='manual'?'manual':c.kind==='wiring'?'wiring':'diagram',model=[v.make,v.model,v.chassis,v.engine,v.year].map(x=>val(x,40)).filter(Boolean).join(' '),part=val(c.english||c.part,100),pn=arr(c.oe)[0]||'';
 if(!model||!part)throw Error('invalid query');
 if(!cfg.shopping)return {images:[],documents:[],errors:['SERPAPI_KEY 미설정']};
 const terms=kind==='diagram'?'parts catalog exploded view diagram':kind==='wiring'?'electrical wiring diagram connector pinout':'workshop repair manual removal installation';
 const q=[model,part,pn,terms].filter(Boolean).join(' '),key=kind+'|'+q.toLowerCase(),cached=documentCache.get(key);
 if(cached&&Date.now()-cached.t<900000)return cached.data;
 const base={q,gl:'us',hl:'en',api_key:E.SERPAPI_KEY},jobs=[['documents',get(url('https://serpapi.com/search.json',{...base,engine:'google'}))]];
 if(kind!=='manual')jobs.push(['images',get(url('https://serpapi.com/search.json',{...base,engine:'google_images'}))]);
 const out={images:[],documents:[],errors:[],query:q,checkedAt:new Date().toISOString()};
 const rs=await Promise.allSettled(jobs.map(x=>x[1]));
 for(let i=0;i<rs.length;i++){let x=rs[i],k=jobs[i][0];if(x.status!=='fulfilled'){out.errors.push(k+' 조회 실패'+(/HTTP (401|403|429)/.test(x.reason?.message||'')?' (인증 또는 사용량 확인)':''));continue}
 let d=x.value;if(k==='images'){out.images=(d.images_results||[]).slice(0,20).map(z=>({title:clean(z.title),source:clean(z.source),url:safe(z.link),thumbnail:safe(z.thumbnail),original:safe(z.original)})).filter(z=>z.url&&(z.thumbnail||z.original))}
 else out.documents=(d.organic_results||[]).slice(0,15).map(z=>({title:clean(z.title),source:clean(z.source||z.displayed_link),url:safe(z.link),snippet:clean(z.snippet),pdf:/\.pdf(?:[?#]|$)/i.test(z.link||'')})).filter(z=>z.url&&z.title)}
 if(!out.errors.length){if(documentCache.size>=100)documentCache.delete(documentCache.keys().next().value);documentCache.set(key,{t:Date.now(),data:out})}
 return out
}
const numberCache=new Map();
async function findNumbers(c){const profile=partProfile(c);if(profile)return {candidates:[...profile.oe.map(number=>({number,kind:'oe',sources:profile.sources,engineMention:true,applicationEvidence:true})),...profile.alt.map(number=>({number,kind:'alt',sources:profile.sources,engineMention:true,applicationEvidence:true}))],documents:profile.sources,errors:[],query:'CTEC 공개 적용표',catalogCandidate:true};
 const v=c.vehicle||{},model=[v.make,v.model,v.chassis,v.engine,v.year,v.trim].map(x=>val(x,40)).filter(Boolean).join(' '),part=val(c.english||c.part,100),ko=val(c.part,100);
 if(!model||!part||!cfg.shopping)return {candidates:[],documents:[],errors:['차량/부품 또는 검색 API 미설정']};
 const key=(model+'|'+part+'|'+ko).toLowerCase(),old=numberCache.get(key);if(old&&Date.now()-old.t<86400000)return old.data;
 const make=String(v.make||'').toUpperCase(),engine=String(v.engine||'').trim(),q=[model,part,'OEM part number cross reference'].join(' ');
 let d=await get(url('https://serpapi.com/search.json',{engine:'google',q,gl:'us',hl:'en',api_key:E.SERPAPI_KEY}));
 const docs=(d.organic_results||[]).slice(0,15).map(z=>({title:clean(z.title),snippet:clean(z.snippet),url:safe(z.link)})).filter(z=>z.url);
 const found=new Map(),rx=/^(AUDI|VW|VOLKSWAGEN|SKODA|SEAT)$/.test(make)?/\b[0-9][A-Z0-9]{2}[\s.-]?[0-9]{3}[\s.-]?[0-9]{3}(?:[\s.-]?[A-Z]{1,2})?\b/gi:/^(HONDA|ACURA)$/.test(make)?/\b[0-9]{5}[\s-]?[A-Z0-9]{3}[\s-]?[A-Z0-9]{3}\b/gi:null;
 function add(p,kind,z){let pn=normalize(p);if(pn.length<5||pn.length>19||!/\d/.test(pn)||/^(19|20)\d{2}$/.test(pn))return;let id=kind+'|'+pn;if(!found.has(id))found.set(id,{number:p.toUpperCase(),kind,sources:[],engineMention:false});let x=found.get(id);if(!x.sources.some(a=>a.url===z.url))x.sources.push(z);if(engine&&normalize(z.title+' '+z.snippet).includes(normalize(engine)))x.engineMention=true}
 const brands='MANN(?:-FILTER)?|MAHLE|KNECHT|BOSCH|HENGST|FEBI|MEYLE|SACHS|LEMFORDER|TRW|BREMBO|SKF|INA|GATES|DENSO|NGK|PIERBURG|VALEO|HEPU|AISIN|CONTITECH|KYB';
 for(let z of docs){let t=z.title+' '+z.snippet;if(!partKind(c,t)||!vehicleEvidence(c,t).strong)continue;let oe=/\b(OE|OEM|original|genuine|part number|cross.reference)\b|순정|품번/i.test(t);if(oe&&rx)for(let m of t.matchAll(rx))add(m[0],'oe',z);
 for(let m of t.matchAll(/\b(?:OEM|OE|original equipment)(?:\s+(?:part|reference))?(?:\s+(?:number|no\.?))?\s*[:#–-]\s*([A-Z0-9][A-Z0-9.-]{4,19})\b/gi))add(m[1],'oe',z);
 if(new RegExp('\\b(?:'+brands+')\\b','i').test(t)){
 for(let m of t.matchAll(/\b(?:article|manufacturer(?:'s)?(?: part)?|item|product|part)\s+(?:number|no\.?)\s*[:#–-]?\s*([A-Z0-9][A-Z0-9.-]{4,19})\b/gi))add(m[1],'alt',z);
 for(let m of t.matchAll(new RegExp('\\b(?:'+brands+')\\s+(?:\\u00ae\\s*)?([A-Z]{1,4}[ -]?\\d{3,7}(?:[ -]?[A-Z]{1,3})?)\\b','gi')))add(m[1],'alt',z)
 }}
 const candidates=[...found.values()].sort((a,b)=>Number(b.engineMention)-Number(a.engineMention)||b.sources.length-a.sources.length).slice(0,16);
 let result={candidates,documents:docs,errors:[],query:q};if(numberCache.size>=150)numberCache.delete(numberCache.keys().next().value);numberCache.set(key,{t:Date.now(),data:result});return result
}
const marketCache=new Map();
const marketGroups={trade:['parts119.com','parts119.co.kr','partsclub.kr','gparts.co.kr','goodparts.kr'],coupang:['coupang.com'],naver:['shopping.naver.com','smartstore.naver.com','brand.naver.com','search.shopping.naver.com'],kr:['11st.co.kr','gmarket.co.kr','auction.co.kr','parts119.co.kr'],us:['ebay.com','aliexpress.com','rockauto.com','autodoc.co.uk','fcpeuro.com','partsouq.com','amazon.com']};
function parseMoney(text,market,explicit='',extracted=null,link='',allowMarket=false){
 const t=String(text??'').trim(),raw=String(explicit??'').trim().toUpperCase(),codes=['KRW','USD','EUR','GBP','JPY','CNY','AUD','CAD','CHF','HKD','SGD'],mk={kr:'KRW',us:'USD',gb:'GBP',uk:'GBP',de:'EUR',fr:'EUR',jp:'JPY',cn:'CNY',au:'AUD',ca:'CAD',ch:'CHF',hk:'HKD',sg:'SGD'};
 let currency=codes.includes(raw)?raw:raw==='RMB'?'CNY':'',marked=t.match(/\b(KRW|USD|EUR|GBP|JPY|CNY|RMB|AUD|CAD|CHF|HKD|SGD)\b/i)?.[1]?.toUpperCase();
 currency=currency||(marked==='RMB'?'CNY':marked)||(/US\s*\$/i.test(t)?'USD':/HK\s*\$/i.test(t)?'HKD':/AU?\s*\$/i.test(t)?'AUD':/CA?\s*\$/i.test(t)?'CAD':/SG?\s*\$/i.test(t)?'SGD':/₩|원/.test(t)?'KRW':/€/.test(t)?'EUR':/£/.test(t)?'GBP':/円|JP\s*[¥￥]/i.test(t)?'JPY':/CN\s*[¥￥]/i.test(t)?'CNY':'');
 let currencyBasis=currency?'explicit':'',h=(String(link).match(/^https?:\/\/([^/:?#]+)/i)?.[1]||'').toLowerCase();
 const hostCur=/\.uk$/.test(h)?'GBP':/\.(de|fr|it|es|nl|ie|at|be|pt|fi)$/.test(h)?'EUR':/\.jp$/.test(h)?'JPY':/\.au$/.test(h)?'AUD':/\.ca$/.test(h)?'CAD':/\.kr$|(?:^|\.)(coupang|naver|parts119)\.com$/.test(h)?'KRW':'';
 if(!currency&&/\$/.test(t)&&allowMarket&&['USD','AUD','CAD','HKD','SGD'].includes(mk[market])){currency=mk[market];currencyBasis='market_estimate'}
 if(!currency&&/[¥￥]/.test(t)&&allowMarket&&['CNY','JPY'].includes(mk[market])){currency=mk[market];currencyBasis='market_estimate'}
 if(!currency&&!/[¥￥$]/.test(t)&&hostCur){currency=hostCur;currencyBasis='domain_estimate'}
 if(!currency&&allowMarket&&mk[market]&&!/[¥￥$]/.test(t)){currency=mk[market];currencyBasis='market_estimate'}
 let amount=extracted!==null&&extracted!==''&&Number.isFinite(+extracted)&&+extracted>=0?+extracted:null;
 if(amount===null&&t&&!/\d\s*[-–]\s*\d|부터|from\s|\/\s*month/i.test(t)){let m=t.match(/\d(?:[\d.,\s\u00a0\u202f]*\d)?/);if(m){let x=m[0].replace(/\s/g,''),comma=x.lastIndexOf(','),dot=x.lastIndexOf('.');if(comma>=0&&dot>=0)x=comma>dot?x.replace(/\./g,'').replace(',','.'):x.replace(/,/g,'');else if(comma>=0)x=/,\d{1,2}$/.test(x)&&currency!=='KRW'?x.replace(',','.'):x.replace(/,/g,'');else if(dot>=0&&/\.\d{3}$/.test(x)&&['KRW','EUR','JPY'].includes(currency))x=x.replace(/\./g,'');if(Number.isFinite(+x))amount=+x;}}
 return {amount,currency:currency||'',currencyBasis,displayPrice:t};
}
function productURL(link,site){let u=new URL(link),p=u.pathname;
 if(/coupang\.com$/.test(site))return /\/vp\/products\/\d+/.test(p);
 if(/naver\.com$/.test(site))return /\/products\/\d+|\/catalog\/\d+|\/product\/\d+/.test(p);
 if(/11st\.co\.kr$/.test(site))return /\/products\/\d+|\/prd\/|\/Product\.tmall/.test(p)&&(/products\/\d+/.test(p)||/prdNo=\d+/i.test(link));
 if(/gmarket\.co\.kr$|auction\.co\.kr$/.test(site))return /[?&](goodscode|itemno)=/i.test(link)||/\/item\/\d+/i.test(p);
 if(/gparts\.co\.kr$|goodparts\.kr$/.test(site))return /(?:part|product|goods|item)(?:detail|view)/i.test(link)&&/[?&][^=&]+=/.test(link);
 if(/partsclub\.kr$/.test(site))return /\/(?:products?|parts?|items?)\/[^/?]+/i.test(p);
 if(/parts119/.test(site))return /[?&](product_no|goodsno|goods_no|itemno)=/i.test(link)||/\/product\/[^/]+\/\d+|\/goods\/goods_view/i.test(p);
 if(/rockauto/.test(site))return /moreinfo\.php.*(?:pk|parttype)=/i.test(link);
 if(/autodoc/.test(site))return /\/[a-z0-9-]+\/\d+\/?$/i.test(p);
 if(/partsouq/.test(site))return /\/search\/all\?q=|\/part\/|\/product\//i.test(link)&&!/\/search\/all\?q=/i.test(link);
 return /\/(?:products?|product-detail|item|itm|goods|detail|dp|gp\/product|p|part)\/[^/?]+/i.test(p)||/[?&](goodsCode|itemNo|productId|product_no)=/i.test(link)
}
async function marketplaceSearch(c,group){
 const market=group==='us'?'us':'kr',sites=marketGroups[group],v=c.vehicle||{},ids=(partProfile(c)?[...partProfile(c).oe,...partProfile(c).alt]:[...arr(c.registeredOE),...arr(c.registeredAlt)]).slice(0,3).map(x=>x.replace(/\s+/g,'')),part=val(market==='kr'?c.part:(c.english||c.part),100),model=[v.make,v.model,v.chassis,v.engine].map(x=>val(x,40)).filter(Boolean).join(' ');
 const q=[[model,part,ids.length?'('+ids.map(x=>'"'+x.replace(/"/g,'')+'"').join(' OR ')+')':''].filter(Boolean).join(' '),'('+sites.map(x=>'site:'+x).join(' OR ')+')'].join(' '),k=group+'|'+q,old=marketCache.get(k);
 if(old&&Date.now()-old.t<900000)return old.items;
 const d=await get(url('https://serpapi.com/search.json',{engine:'google',q,gl:market,hl:market==='kr'?'ko':'en',api_key:E.SERPAPI_KEY}));
 let items=[];for(let x of d.organic_results||[]){let link=safe(x.link);if(!link||!x.title)continue;let h=new URL(link).hostname.toLowerCase(),site=sites.find(z=>h===z||h.endsWith('.'+z));if(!site||!productURL(link,site))continue;
 let top=x.rich_snippet?.top?.detected_extensions||{},bottom=x.rich_snippet?.bottom?.detected_extensions||{},price=top.price??bottom.price??'',money=parseMoney(price,market,top.currency||top.price_currency||bottom.currency||bottom.price_currency||'',null,link,false);
 items.push({source:'쇼핑몰 공개 검색',seller:site,title:clean(x.title),url:link,image:safe(x.thumbnail),...money,condition:'',shippingText:'',market,listingCandidate:true,updatedAt:new Date().toISOString()})}
 if(marketCache.size>=100)marketCache.delete(marketCache.keys().next().value);marketCache.set(k,{t:Date.now(),items});return items
}
let fxCache=null;
async function fxRates(){if(fxCache&&Date.now()-fxCache.t<3600000)return fxCache.data;
 try{let d=await get('https://api.frankfurter.dev/v1/latest?base=KRW&symbols=USD,EUR,GBP,JPY,CNY,AUD,CAD,CHF,HKD,SGD');let rates={KRW:1};for(let [k,v] of Object.entries(d.rates||{}))if(Number.isFinite(v)&&v>0)rates[k]=1/v;let data={rates,date:d.date,source:'Frankfurter / reference rate'};fxCache={t:Date.now(),data};return data}catch{return fxCache?.data||{rates:{KRW:1},date:null,source:'환율 조회 실패'}}}
const emptyFeed=()=>({records:[],offers:[],diagrams:[],shops:[]});
const normalize=x=>String(x||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function fit(v,r){if(!r||typeof r!=='object')return false;if(r.vin)return !!v.vin&&normalize(v.vin)===normalize(r.vin);return ['make','model','chassis','engine'].every(k=>r[k]&&normalize(v[k])===normalize(r[k]))&&Number.isFinite(+r.from)&&Number.isFinite(+r.to)&&+v.year>=+r.from&&+v.year<=+r.to&&(!r.options||normalize(v.options)===normalize(r.options))}
function selectFeed(d,c){let result=emptyFeed();for(let k of ['records','offers','diagrams'])result[k]=(Array.isArray(d[k])?d[k]:[]).filter(r=>r&&fit(c.vehicle||{},r.vehicle)&&r.cat===c.category&&(k!=='offers'||c.region==='all'||!c.region||r.region===c.region)).slice(0,250);return result}
async function dataFile(){if(!E.DATA_FILE)return emptyFeed();return JSON.parse(await fs.readFile(E.DATA_FILE,'utf8'))}
async function partner(name,c){let endpoint=safe(E[name+'_FEED_URL']);if(!endpoint)throw Error('invalid endpoint');let headers={'Content-Type':'application/json'};if(E[name+'_FEED_TOKEN'])headers.Authorization='Bearer '+E[name+'_FEED_TOKEN'];return get(endpoint,{method:'POST',headers,body:JSON.stringify(c)})}
async function supplied(c,names){let out=emptyFeed(),errors=[];let enabled=names.filter(n=>E[n+'_FEED_URL']);let work=await Promise.allSettled([dataFile(),...enabled.map(n=>partner(n,c))]);work.forEach((r,i)=>{if(r.status!=='fulfilled'){errors.push((i?enabled[i-1]:'DATA_FILE')+' 조회 실패');return}try{let d=selectFeed(r.value,c);for(let k of Object.keys(out))out[k].push(...d[k])}catch{errors.push((i?enabled[i-1]:'DATA_FILE')+' 데이터 오류')}});return {...out,errors}}
async function body(req){let chunks=[],n=0;for await(let x of req){n+=x.length;if(n>16000)throw Error('body limit');chunks.push(x)}return JSON.parse(Buffer.concat(chunks).toString())}function auth(req){let a=Buffer.from(req.headers.authorization||''),b=Buffer.from('Bearer '+token);return a.length===b.length&&timingSafeEqual(a,b)}const rates=new Map();function limited(req){let k=req.socket.remoteAddress,t=Date.now(),a=(rates.get(k)||[]).filter(x=>t-x<60000);if(a.length>=20)return true;a.push(t);rates.set(k,a);if(rates.size>2000)for(let [key,v]of rates)if(v.every(x=>t-x>=60000))rates.delete(key);return false}function send(res,d,status=200){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(d))}function val(x,n=140){return typeof x==='string'?x.trim().slice(0,n):''}function arr(x){return Array.isArray(x)?x.slice(0,8).map(s=>val(s,40)).filter(Boolean):[]}
http.createServer(async(req,res)=>{res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('X-Content-Type-Options','nosniff');if(req.method==='OPTIONS'){res.writeHead(204);return res.end()}try{let u=new URL(req.url,'http://localhost');if(u.pathname==='/health'&&req.method==='GET')return send(res,{ok:true});if(u.pathname==='/'||u.pathname==='/index.html'){if(req.method!=='GET')return send(res,{error:'method'},405);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(await fs.readFile(path.join(root,'index.html')))}if(!auth(req))return send(res,{error:'unauthorized'},401);if(limited(req))return send(res,{error:'rate limit'},429);if(u.pathname==='/api/status'&&req.method==='GET')return send(res,{...cfg,numberSearch:cfg.shopping,marketplaces:cfg.shopping,fx:true,precisionSearch:true,tradePublic:cfg.shopping});if(u.pathname==='/api/numbers'&&req.method==='POST'){let c=await body(req);return send(res,await findNumbers(c))}if(u.pathname==='/api/documents'&&req.method==='POST'){let c=await body(req);if(!c.vehicle||!val(c.english||c.part,100))return send(res,{error:'invalid query'},400);return send(res,await documentSearch(c))}if(u.pathname==='/api/catalog'&&req.method==='POST'){let c=await body(req);if(!c.vehicle||!val(c.category,40))return send(res,{error:'invalid query'},400);let d=await supplied(c,['EPC','TECDOC','DIAGRAM','TRADE_KR']);if(!cfg.epc&&!cfg.tecdoc&&!cfg.diagrams&&!d.records.length&&!d.diagrams.length)d.errors.push('EPC / TecDoc / 도면 공급원 미설정');return send(res,d)}if(u.pathname==='/api/parts'&&req.method==='POST'){let c=await body(req),v=c.vehicle||{},ids=[...new Set([...arr(c.oe),...arr(c.alt)])].slice(0,5),part=val(c.part),en=val(c.english),model=[v.make,v.model,v.chassis,v.engine,v.year].map(x=>val(x,40)).filter(Boolean).join(' ');if(!part||!model)return send(res,{error:'invalid query'},400);let profile=partProfile(c),trusted=profile?[...profile.oe,...profile.alt]:[...arr(c.registeredOE),...arr(c.registeredAlt)],queries=trusted.length?trusted.slice(0,3).map(p=>[v.make,v.model,p,en||part].join(' ')):[model+' '+(en||part)],kr=trusted.length?trusted.slice(0,3).map(p=>[v.make,v.model,p,part].join(' ')):[model+' '+part];let jobs=[];for(let q of kr){if(c.region!=='world'&&cfg.naver)jobs.push(['네이버 쇼핑',()=>naver(q)]);}if(cfg.shopping)for(let {q,m} of shoppingPlan(c,ids,model,part,en))jobs.push(['Google Shopping '+({kr:'한국',us:'미국',gb:'영국',de:'독일'}[m]||m),()=>shopping(q,m)]);if(cfg.shopping&&c.marketplaces!==false){if(c.region!=='world'){jobs.push(['쿠팡',()=>marketplaceSearch(c,'coupang')]);jobs.push(['네이버 쇼핑·스마트스토어',()=>marketplaceSearch(c,'naver')]);jobs.push(['기타 국내몰',()=>marketplaceSearch(c,'kr')]);jobs.push(['국내 부품 유통 공개 상품',()=>marketplaceSearch(c,'trade')]);}if(c.region!=='kr')jobs.push(['해외 전문몰',()=>marketplaceSearch(c,'us')]);}for(let q of queries){if(c.region!=='kr'&&cfg.ebay){jobs.push(['eBay',()=>ebay(q,false)]);jobs.push(['eBay 중고',()=>ebay(q,true)])}}if(c.region!=='world'&&cfg.naver)jobs.push(['네이버 중고 검색',()=>naver((ids[0]||model+' '+part)+' 중고')]);let feed=await supplied(c,['USED_KR','TRADE_KR']);let items=feed.offers,errors=feed.errors,providerStats=[];if(!jobs.length&&!cfg.usedKR&&!items.length)errors.push('검색 API 미설정');for(let i=0;i<jobs.length;i+=6){let chunk=jobs.slice(i,i+6),rs=await Promise.allSettled(chunk.map(x=>x[1]()));rs.forEach((r,j)=>{let name=chunk[j][0];if(r.status==='fulfilled'){let accepted=r.value.map(o=>assessOffer(o,c)).filter(Boolean);items.push(...accepted);providerStats.push({name,count:accepted.length,rawCount:r.value.length,ok:true})}else{errors.push(name+' 조회 실패');providerStats.push({name,count:0,ok:false})}})}let seen=new Set();items=items.filter(x=>{let k=x.source+'|'+(x.url||x.productId||x.title)+'|'+(x.seller||'')+'|'+(x.displayPrice||'');if(seen.has(k))return false;seen.add(k);return true});return send(res,{items,errors:[...new Set(errors)],fx:await fxRates(),providerStats})}if(u.pathname==='/api/local'&&req.method==='GET'){let q=val(u.searchParams.get('q'));if(!q)return send(res,{error:'invalid query'},400);let raw=await dataFile(),words=q.split(/\s+/).filter(Boolean),imported=(Array.isArray(raw.shops)?raw.shops:[]).filter(x=>words.every(w=>[x.name,x.address,x.category].join(' ').includes(w)));if(!cfg.local)return send(res,{items:imported,errors:['카카오 API 미설정']});let d=await get(url('https://dapi.kakao.com/v2/local/search/keyword.json',{query:q,size:15}),{headers:{Authorization:'KakaoAK '+E.KAKAO_REST_API_KEY}});return send(res,{items:[...imported,...(d.documents||[]).map(x=>({name:x.place_name,address:x.road_address_name||x.address_name,phone:x.phone,url:safe(x.place_url)}))]})}if(u.pathname==='/api/ai'&&req.method==='POST'){if(!cfg.ai)return send(res,{error:'AI API not configured: OPENAI_API_KEY missing'},503);let p=val((await body(req)).prompt,5000);if(!p)return send(res,{error:'invalid prompt'},400);let d=await get('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:'Bearer '+E.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({model:E.OPENAI_MODEL||'gpt-5-mini',input:p,instructions:'자동차 부품 상담. 정확한 품번, 실제 재고, 도면은 출처 없이는 확정하지 말고, VIN/PR 코드 및 제조사 카탈로그 확인 필요 여부를 구분해 한국어로 답하라. 정비 안전에 유의하라.',max_output_tokens:2200,store:false})});let answer=(d.output||[]).flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('\n');return send(res,{answer})}return send(res,{error:'not found'},404)}catch(e){return send(res,{error:'request failed'},502)}}).listen(Number(E.PORT||8080),E.HOST||'127.0.0.1',()=>console.log('AutoPart Pro API ready'));
