(()=>{
  'use strict';
  const $=id=>document.getElementById(id),current=$('releaseVersion').textContent.slice(1);
  const gear=$('headerSettingsBtn'),notice=$('releaseNotice'),install=$('releaseInstall'),checkBtn=$('releaseCheck');
  const ctx=window.drdttRelease, key=()=> 'drdtt.preupdate.'+(MapXuWallet.uid()||'guest');
  let latest=null, muted='',checking=false,running=false,registration,heartbeat=0,signal=null,sequence=0;
  const say=text=>$('releaseStatus').textContent=text;
  const compare=(a,b)=>{const x=a.split('.'),y=b.split('.');for(let i=0;i<3;i++){const d=Number(x[i]||0)-Number(y[i]||0);if(d)return d;}return 0;};
  const visible=id=>$(id)&&!$(id).classList.contains('hidden');
  const busy=()=>document.hidden||ctx.noteDirty?.()||visible('gameHud')||visible('appViewerOverlay')||
    visible('drdttNotePanel')||visible('jsonHubModal')||visible('gameOverOverlay')||visible('arcadeModal')||
    visible('appsModal')||document.activeElement?.matches('input,textarea,select,[contenteditable=true]')||
    document.activeElement?.isContentEditable||Date.now()-heartbeat<2500;
  function display(){
    const yes=!!latest;
    gear.classList.toggle('release-dot',yes||gear.dataset.pending==='yes');
    gear.title=yes?'Có bản cập nhật v'+latest.version:'Cài đặt hệ thống';
    install.hidden=!yes;
    install.disabled=running;
    checkBtn.disabled=running||checking;
    notice.hidden=!yes||running||busy()||visible('headerSettingsPanel')||visible('studioEditionDrawer')||latest.version===muted;
    if(!yes)$('releaseNotes').textContent='';
    if(yes){
      $('releaseTitle').textContent='Đã có DrDTT v'+latest.version;
      install.textContent='Cập nhật lên v'+latest.version;
      $('releaseNotes').textContent=signal?.version===latest.version?signal.notes:latest.notes||'';
    }
  }
  function worker(type,version){
    return new Promise((resolve,reject)=>{
      const channel=new MessageChannel();
      let timeout;
      const reset=()=>{clearTimeout(timeout);timeout=setTimeout(()=>{channel.port1.close();reject(Error('Tải quá lâu. Vui lòng kiểm tra lại.'));},90000);};
      channel.port1.onmessage=({data})=>{
        if(data.done){say('Đang chuẩn bị tài nguyên · '+Math.round(100*data.done/data.total)+'%');reset();return;}
        clearTimeout(timeout);channel.port1.close();
        if(data.ok)resolve(data.current);else reject(Error(data.error));
      };
      reset();registration.active.postMessage({type,version,from:current},[channel.port2]);
    });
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
  const releaseBase=new URL('.',document.currentScript?.src||location.href);
  async function check(manual=false){
    if(running||checking)return;
    checking=true;display();
    if(manual)say('Đang kiểm tra phiên bản…');
    try{
      if(location.protocol==='file:')throw Error('Đang mở tệp trên máy. Hãy mở GitHub Pages hoặc chạy START-LOCAL.bat để cài cập nhật.');
      const data=await readRelease(releaseBase);
      gear.dataset.pending='no';
      const diff=compare(data.version,current);
      latest=diff>0?data:null;
      say(latest?'Có phiên bản mới. Dữ liệu đã lưu sẽ được sao lưu trước khi tải lại.':
        signal&&compare(signal.version,current)>0?'Đã thông báo v'+signal.version+'. Đang chờ GitHub Pages triển khai.':
        diff<0?'Trang phát hành đang ở v'+data.version+'. Giữ nguyên phiên bản trên máy.':
        'Bạn đang dùng phiên bản mới nhất. Kiểm tra lúc '+new Date().toLocaleTimeString('vi-VN')+'.');
    }catch(e){
      latest=null;
      say('Đang kiểm tra thông báo trên Supabase…');
      let row;
      try{row=await getAnnouncement();}catch{}
      if(row){
        signal=row;
        const newer=compare(row.version,current)>0;
        gear.dataset.pending=newer?'yes':'no';
        say('Supabase đã thông báo v'+row.version+'. '+(newer?'Chưa xác minh được gói cài đặt. ':'')+e.message);
      }else say(e.message);
    }finally{checking=false;display();}
  }
  async function getAnnouncement(){
    if(!ctx.sb)return;
    const ctrl=new AbortController(),stop=setTimeout(()=>ctrl.abort(),5000);
    try{
      const {data,error}=await ctx.sb.from('drdtt_releases').select('app,version,notes').eq('app','DrDTT').abortSignal(ctrl.signal).maybeSingle();
      if(!error&&data?.app==='DrDTT'&&/^\d+(\.\d+){0,2}$/.test(data.version))return data;
    }finally{clearTimeout(stop);}
  }
  function scheduleSignal(row){
    if(!row||row.app!=='DrDTT')return;
    signal=row;display();
    if(compare(row.version,current)>0){
      check();
      setTimeout(()=>{if(!latest)check();},5500);
    }
  }
  async function refreshSignal(){
    if(!ctx.sb)return;
    try{scheduleSignal(await getAnnouncement());}catch{}
  }
  async function localCopy(uid){
    const db=window.DrDttIDB;await db.ready();
    if(!db.hasIDB())throw Error('Không tạo được bản sao IndexedDB. Đã dừng cập nhật.');
    if(!await MapXuWallet.flush())throw Error('Còn giao dịch xu đang chờ Supabase.');
    const data=await ctx.collect();
    if(uid!==MapXuWallet.uid())throw Error('Tài khoản đã thay đổi.');
    const id=key();
    await db.setJSON(id,{version:current,data});
    if(!db.getJSON(id)?.data)throw Error('Không đọc được bản sao trên máy.');
    if(uid)await ctx.backup(uid,data);
  }
  async function apply(){
    if(!latest||running)return;
    if(busy()){say('Hãy lưu nội dung, đóng công cụ hoặc kết thúc ván chơi trước khi cập nhật.');return;}
    const uid=MapXuWallet.uid(),version=latest.version;
    if(window.__drdttSbLoggedIn&&!uid){say('Đang kết nối tài khoản. Hãy thử lại sau.');return;}
    if(!registration?.active){say('Ứng dụng chưa sẵn sàng. Hãy đợi tải xong hoặc kiểm tra lại kết nối.');return;}
    if(!confirm('Cập nhật DrDTT lên v'+version+'?\nỨng dụng sẽ sao lưu dữ liệu đã lưu '+(uid?'trên máy và Google Drive':'trên máy')+' rồi tải lại. Hãy lưu mọi nội dung đang sửa trước khi tiếp tục.'))return;
    const start=sequence;
    const guard=()=>{if(start!==sequence||busy()||uid!==MapXuWallet.uid())throw Error('Đã hoãn cập nhật để giữ công việc hiện tại.');};
    running=true;display();
    try{
      say('Đang kiểm tra bộ nhớ đệm…');
      const active=await worker('current',version);
      if(active!==version){
        if(active!==current)throw Error('Một cửa sổ khác đã đổi phiên bản. Hãy lưu dữ liệu và mở lại ứng dụng.');
        await worker('prepare',version);
      }
      guard();say('Đang sao lưu dữ liệu…');await localCopy(uid);guard();
      say('Đang chuyển phiên bản…');
      if(active!==version)await worker('commit',version);
      guard();location.reload();
    }catch(e){worker('cancel',version).catch(()=>{});say('Chưa tải lại. '+e.message);running=false;display();}
  }
  function previous(){
    const record=window.DrDttIDB?.getJSON(key());
    $('releaseDownload').hidden=!record?.data;
    return record;
  }
  $('releaseDownload').onclick=()=>{
    const record=previous();if(!record)return;
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(record.data)],{type:'application/json'}));
    a.download='DrDTT-truoc-cap-nhat-v'+record.version+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  gear.addEventListener('click',()=>{previous();display();});
  $('releaseView').onclick=()=>{if(!visible('headerSettingsPanel'))gear.click();$('releaseCard').scrollIntoView({block:'nearest'});};
  $('releaseLater').onclick=()=>{muted=latest?.version;display();};
  checkBtn.onclick=()=>check(true);install.onclick=apply;
  for(const evt of ['input','compositionstart','change'])document.addEventListener(evt,()=>{sequence++;heartbeat=Date.now();display();},true);
  document.addEventListener('focusin',display);
  for(const id of ['gameHud','appViewerOverlay','drdttNotePanel','jsonHubModal','gameOverOverlay','arcadeModal','appsModal','headerSettingsPanel']){
    if($(id))new MutationObserver(()=>{if(visible(id)&&id!=='headerSettingsPanel')sequence++;display();}).observe($(id),{attributes:true,attributeFilter:['class']});
  }
  setInterval(()=>{if(latest&&!document.hidden)display();},1200);
  const sweep=()=>{if(registration?.active&&!running&&!document.hidden)worker('sweep',current).catch(()=>{});};
  setInterval(sweep,15000);
  const resume=()=>{if(!document.hidden){sweep();check();refreshSignal();}};
  window.addEventListener('pageshow',resume);window.addEventListener('online',resume);
  document.addEventListener('visibilitychange',resume);
  setInterval(()=>{if(!document.hidden)check();},60000);
  if(location.protocol!=='file:'&&'serviceWorker' in navigator&&window.isSecureContext){
    navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
      .then(()=>navigator.serviceWorker.ready).then(reg=>{registration=reg;reg.update().catch(()=>{});})
      .catch(()=>say('Không thể khởi động cập nhật ngoại tuyến.'));
  }else if(location.protocol!=='file:')say('Cần HTTPS để cập nhật ứng dụng.');
  check();
  if(ctx.sb)ctx.sb.channel('drdtt-releases').on('postgres_changes',
    {schema:'public',table:'drdtt_releases',event:'*',filter:'app=eq.DrDTT'},e=>scheduleSignal(e.new))
    .subscribe(s=>{if(s==='SUBSCRIBED')refreshSignal();});
  window.drdttUpdateReady=true;
})();
