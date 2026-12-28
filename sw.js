// Stable router. The active release changes only after a successful snapshot and explicit approval.
const root=self.registration.scope, prefix='drdtt:'+root+':', meta=prefix+'current';
const url=path=>new URL(path,root).href;
const pointer=url('_active'), manifest=url('version.json');
async function checked(path,hash){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
  try{
  const response=await fetch(url(path)+'?build='+hash,{cache:'no-store',redirect:'error',signal:controller.signal});
  if(!response.ok)throw Error('Chưa tải được '+path);
  const data=await response.clone().arrayBuffer();
  const value=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),n=>n.toString(16).padStart(2,'0')).join('');
  if(value!==hash)throw Error('GitHub Pages đang triển khai. Hãy thử lại sau.');
  return response;
  }finally{clearTimeout(timer);}
}
async function reusable(previous,path,hash){
  const res=await get(previous,url(path));
  if(!res)return null;
  const bytes=await res.clone().arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')===hash?res:null;
}
  async function readRelease(base){
    let reason='Không tải được thông tin phiên bản. Hãy kiểm tra mạng hoặc địa chỉ ứng dụng.';
    for(const name of ['version.json?t='+Date.now(),'release.json','version.json']){
      const ctrl=new AbortController(),stop=setTimeout(()=>ctrl.abort(),5500);
      try{
        const res=await fetch(new URL(name,base).href,{cache:'no-store',signal:ctrl.signal,mode:'same-origin'});
        if(!res.ok){
          if(name.startsWith('version'))reason=res.status===404?'Không tìm thấy version.json (404). Hãy kiểm tra thư mục phát hành.':'Không đọc được version.json (HTTP '+res.status+').';
          continue;
        }
        let data;
        try{data=await res.json();}catch{reason='Tệp phiên bản không đúng định dạng JSON.';continue;}
        const v=String(data?.version??'').trim().replace(/^v/i,'');
        if(!/^[1-9]\d{0,5}(\.\d{1,4}){0,2}$/.test(v)||!(/^[a-f0-9]{64}$/).test(data?.files?.['index.html']||'')){
          reason='Tệp phiên bản thiếu số phiên bản hoặc mã kiểm tra index.html.';continue;
        }
        return {...data,version:v};
      }catch(e){if(e.name==='AbortError')reason='Máy chủ phản hồi quá chậm. Hãy thử lại.';}
      finally{clearTimeout(stop);}
    }
    throw Error(reason);
  }
// One atomic cache entry keeps the legacy pointer body and the recovery journal together.
// No account data or database keys are part of the release lifecycle.
const valid=v=>/^[1-9]\d{0,5}(\.\d{1,4}){0,2}$/.test(v);
const windows=async()=> (await clients.matchAll({type:'window',includeUncontrolled:true}))
  .filter(c=>c.url.startsWith(root));
const versions=async()=> (await caches.keys()).filter(k=>k.startsWith(prefix)&&valid(k.slice(prefix.length)));
async function save(s){
  await (await caches.open(meta)).put(pointer,new Response(s.live,{
    headers:{'X-DrDTT-State':JSON.stringify(s)}
  }));
}
async function state(){
  const hit=await caches.match(pointer,{cacheName:meta});
  if(!hit)return {};
  const journal=hit.headers.get('X-DrDTT-State');
  if(journal)return JSON.parse(journal);
  // Legacy v124.1 may have completed the switch just before this worker took over.
  const live=await hit.text(),s={live};
  const others=(await versions()).filter(k=>k!==live);
  for(const k of others.reverse()){
    if(await caches.match(manifest,{cacheName:k})&&await caches.match(url('index.html'),{cacheName:k})){
      s.old=k;s.pins=(await windows()).map(c=>c.id);s.legacy=true;
      if(Number(live.slice(prefix.length).split('.')[0])>=125)s.trial=true;
      break;
    }
  }
  await save(s);return s;
}
let queue=Promise.resolve();
function serial(task){
  const result=queue.then(task);
  queue=result.catch(()=>{});
  return result;
}
const get=(name,key)=>name&&caches.match(key,{cacheName:name});
async function rollback(s){
  if(!s.old)return;
  if(!await get(s.old,url('index.html')))throw Error('Thiếu bản dự phòng.');
  const failed=s.live;
  const restored={live:s.old,reverted:failed};
  await save(restored);
  await caches.delete(failed).catch(()=>{});
  Object.keys(s).forEach(k=>delete s[k]);Object.assign(s,restored);
}
async function maintain(s){
  if(!s.live)return;
  if(s.trial&&s.deadline&&Date.now()>s.deadline)await rollback(s);
  const ids=new Set((await windows()).map(c=>c.id));
  if(s.pending&&(!ids.has(s.owner)||Date.now()>s.expires)){
    delete s.pending;delete s.owner;delete s.expires;await save(s);
  }
  if(s.old&&!s.trial&&!s.pins.some(id=>ids.has(id))){
    delete s.old;delete s.pins;delete s.legacy;await save(s);
  }
  for(const k of await versions()){
    if(![s.live,s.old,s.pending].includes(k))await caches.delete(k);
  }
}
async function stage(expected,previous,progress){
  const spec=await readRelease(root);
  if(!valid(spec.version)||(expected&&expected!==spec.version)||
    !spec.files['updates.js']||!spec.files['index.html'])throw Error('Gói cập nhật chưa sẵn sàng.');
  const name=prefix+spec.version;
  if(previous===name)throw Error('Phiên bản đã thay đổi.');
  const prev=await get(previous,manifest);
  const hashes=prev?(await prev.json()).files:{};
  const entries=Object.entries(spec.files),count=entries.length;
  await caches.delete(name);
  const target=await caches.open(name);
  let done=0,failed;
  async function next(){
    while(entries.length&&!failed){
      const [path,hash]=entries.pop();
      if(!url(path).startsWith(root)||!/^[\w./-]+$/.test(path)||path.includes('..')||!/^[a-f0-9]{64}$/.test(hash))throw Error('Tài nguyên không hợp lệ.');
      const cached=hashes[path]===hash&&await reusable(previous,path,hash);
      await target.put(url(path),cached||await checked(path,hash));
      progress?.(++done,count);
    }
  }
  try{
    await Promise.all(Array.from({length:5},()=>next().catch(e=>{failed=e;})));
    if(failed)throw failed;
    await target.put(manifest,new Response(JSON.stringify(spec)));
    return name;
  }catch(e){await caches.delete(name);throw e;}
}
self.addEventListener('install',e=>e.waitUntil((async()=>{
  if(!await get(meta,pointer))await save({live:await stage()});
  await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil(serial(async()=>{
  await self.clients.claim();
  await maintain(await state());
})));
async function command(e,msg,port){
  const s=await state(),name=prefix+msg.version,id=e.source.id;
  if(s.legacy&&s.pins?.includes(id)&&
     ((msg.type==='current'&&prefix+msg.from===s.live)||(msg.type==='healthy'&&name===s.live))){
    s.pins=s.pins.filter(x=>x!==id);await save(s);
  }
  if(msg.type==='failed'&&s.old&&s.live===name)await rollback(s);
  await maintain(s);
  switch(msg.type){
    case 'prepare':
      if(s.live!==prefix+msg.from||s.old||s.pending||name===s.live)
        throw Error('Hãy lưu dữ liệu, đóng cửa sổ phiên cũ hoặc chờ cập nhật đang chạy hoàn tất.');
      s.pending=await stage(msg.version,s.live,(done,total)=>port.postMessage({done,total}));
      s.owner=id;s.expires=Date.now()+600000;
      try{await save(s);}catch(err){await caches.delete(name);throw err;}
      break;
    case 'cancel':
      if(s.pending===name&&s.owner===id){s.expires=0;await maintain(s);}
      break;
    case 'commit':{
      if(s.live!==prefix+msg.from||s.pending!==name||s.owner!==id||
         !await get(name,manifest)||!await get(name,url('index.html'))||!await get(name,url('updates.js')))
        throw Error('Gói cập nhật chưa hoàn tất hoặc đã hết hạn.');
      const pins=(await windows()).map(c=>c.id);
      await save({live:name,old:s.live,pins,trial:true,deadline:Date.now()+90000});
      break;
    }
    case 'healthy':
      if(s.live===name){
        if(s.trial){
          s.pins=s.pins.filter(x=>x!==id);
          delete s.trial;delete s.deadline;delete s.started;await save(s);
          await maintain(s);
        }
      }else if(s.old===name&&!s.pins.includes(id)){s.pins.push(id);await save(s);}
      break;
    case 'failed':break;
    case 'current':case 'sweep':break;
    default:throw Error('Yêu cầu không hợp lệ.');
  }
  return {current:s.live.slice(prefix.length),restored:s.reverted===name};
}
self.addEventListener('message',e=>{
  const port=e.ports[0],msg=e.data;
  if(!port||!e.source?.url.startsWith(root)||!valid(msg?.version))return;
  e.waitUntil(serial(()=>command(e,msg,port)).then(
    result=>port.postMessage({ok:true,...result}),err=>port.postMessage({error:err.message})));
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET'||!req.url.startsWith(root))return;
  const path=new URL(req.url);path.search='';path.hash='';
  if(path.href===manifest&&event.clientId&&new URL(req.url).searchParams.has('t')&&req.mode!=='same-origin'){
    // v124 requested this URL in the default CORS mode. Keep its manual check working.
    event.respondWith(readRelease(root).then(spec=>new Response(JSON.stringify(spec),{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}})));
    return;
  }
  if(path.href===manifest||path.href===url('release.json')||path.href===url('sw.js'))return;
  const key=path.href===root?url('index.html'):path.href;
  event.respondWith((async()=>{
    const main=req.mode==='navigate'&&key===url('index.html');
    const s=main?await serial(async()=>{
      const st=await state();await maintain(st);
      if(st.trial&&!st.started){
        st.started=true;st.deadline=Date.now()+90000;await save(st);
      }
      return st;
    }):await state();
    const pinned=!main&&s.old&&s.pins.includes(event.clientId)&&!s.legacy;
    if(pinned&&req.mode==='navigate'&&event.resultingClientId){
      await serial(async()=>{
        const now=await state();
        if(now.old===s.old){now.pins.push(event.resultingClientId);await save(now);}
      });
    }
    const hit=await get(pinned?s.old:s.live,key);
    if(main&&s.trial&&!hit){
      await serial(async()=>{const now=await state();if(now.live===s.live)await rollback(now);});
      return await get(s.old,key)||Response.error();
    }
    return hit||fetch(req);
  })());
});
