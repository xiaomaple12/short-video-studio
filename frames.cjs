'use strict';
// 可合法抽格的公開無聲影片：只認 CDC Stacks 公開記錄頁上標示 Public Domain、無音訊、且只有一個 mp4 的作品。
// 這裡是唯一會下載第三方檔案的地方；任何一項核對不過就丟出原因，由呼叫端維持「僅有摘要」。
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),https=require('node:https'),dns=require('node:dns'),net=require('node:net'),{execFile}=require('node:child_process');
const HOST='stacks.cdc.gov';
const LIMITS={page:600*1024,video:25*1024*1024,pageMs:20000,videoMs:60000,minSeconds:2,maxSeconds:120,sheet:8*1024*1024};
const FRAMES=8;
const fail=message=>{throw new Error(message)};

// 只接受 https://stacks.cdc.gov/view/cdc/數字（不含帳號、連接埠、查詢字串）。
function recordUrl(x){
 let u;try{u=new URL(x)}catch{return null}
 const m=/^\/view\/cdc\/(\d{1,9})\/?$/.exec(u.pathname);
 return u.protocol==='https:'&&u.hostname===HOST&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&m?'https://'+HOST+'/view/cdc/'+m[1]:null;
}
const mediaUrl=(x,id)=>new RegExp('^https://stacks\\.cdc\\.gov/view/cdc/'+id+'/cdc_'+id+'_DS\\d{1,3}\\.mp4$').test(x);

const blocked=new net.BlockList();
for(const [ip,bits] of [['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.168.0.0',16],['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3]])blocked.addSubnet(ip,bits,'ipv4');
for(const [ip,bits] of [['2001::',32],['2001:db8::',32],['2002::',16]])blocked.addSubnet(ip,bits,'ipv6');
const globalV6=new net.BlockList();globalV6.addSubnet('2000::',3,'ipv6');
function publicIp(ip){
 const kind=net.isIP(ip);
 if(kind===4)return !blocked.check(ip,'ipv4');
 return kind===6&&globalV6.check(ip,'ipv6')&&!blocked.check(ip,'ipv6');
}
// 連線用的就是核對過的位址，避免核對後 DNS 被換掉。
function publicLookup(host,options,callback){
 dns.lookup(host,{...options,all:true},(error,list)=>{
  if(!error&&(!list.length||!list.every(x=>publicIp(x.address))))error=new Error('非公開網路位址');
  if(error)return callback(error);
  options.all?callback(null,list):callback(null,list[0].address,list[0].family);
 });
}
// 不跟隨跳轉、不收壓縮內容、超過大小立即中斷；不帶 Cookie、來源頁或任何使用者資料。
function get(url,{maxBytes,timeoutMs,types,signal},request=https.request){
 const u=new URL(url);
 if(u.protocol!=='https:'||u.hostname!==HOST||u.port||u.username||u.password)return Promise.reject(new Error('網址不在允許清單'));
 const limit=AbortSignal.any([AbortSignal.timeout(timeoutMs),...(signal?[signal]:[])]);
 return new Promise((resolve,reject)=>{
  const stop=message=>{reject(new Error(message));req.destroy()};
  const req=request(u,{method:'GET',agent:false,lookup:publicLookup,signal:limit,headers:{'User-Agent':'short-video-studio-general/0.3',Accept:types.join(','),'Accept-Encoding':'identity'}},res=>{
   if(res.statusCode>=300&&res.statusCode<400)return stop('官方網站要求跳轉，未跟隨');
   if(res.statusCode!==200)return stop('官方網站沒有提供檔案（HTTP '+res.statusCode+'）');
   const encoding=String(res.headers['content-encoding']||'identity').toLowerCase(),type=String(res.headers['content-type']||'').split(';')[0].trim().toLowerCase();
   if(encoding!=='identity')return stop('回應經過壓縮，不接受');
   if(!types.includes(type))return stop('檔案類型不符（'+(type||'未標示')+'）');
   if(Number(res.headers['content-length'])>maxBytes)return stop('檔案超過大小上限');
   const chunks=[];let size=0;
   res.on('data',d=>{size+=d.length;if(size>maxBytes)return stop('檔案超過大小上限');chunks.push(d)});
   res.on('error',()=>reject(new Error('下載中斷')));
   res.on('end',()=>res.complete===false?reject(new Error('下載中斷')):resolve(Buffer.concat(chunks)));
  });
  req.on('error',()=>reject(new Error(limit.aborted?'讀取官方網站逾時或已取消':'無法連上官方網站')));
  req.end();
 });
}

const entities={amp:'&',lt:'<',gt:'>',quot:'"','#039':"'",apos:"'",rsquo:'’',nbsp:' '};
const decode=x=>x.replace(/&(#039|amp|lt|gt|quot|apos|rsquo|nbsp);/g,(_,k)=>entities[k]);
const meta=(html,name)=>decode((new RegExp('<meta name="'+name+'" content="([^"]*)"').exec(html)||[])[1]||'').trim();
// 記錄頁必須同時明確標示：同一筆記錄、Public Domain、無音訊、唯一一個 mp4。
function readRecord(html,url){
 const id=url.split('/').pop();
 if(recordUrl(meta(html,'citation_fulltext_html_url'))!==url)fail('記錄頁與網址不一致');
 if(!/<span class="[^"]*\bbadge-primary\b[^"]*">\s*Public Domain\s*<img/.test(html))fail('記錄頁沒有明確標示 Public Domain');
 const about=meta(html,'citation_abstract');
 if(!/\b(?:has no audio|no audio|without audio)\b/i.test(about))fail('記錄頁沒有明確說明無音訊');
 const links=new Set([...html.matchAll(/href="([^"]*\.mp4(?:\?[^"]*)?)"/gi)].map(m=>{try{return new URL(decode(m[1]),url).href}catch{return m[1]}}));
 if(links.size!==1)fail(links.size?'記錄頁有多個影片檔，無法確定是哪一個':'記錄頁沒有公開的 mp4');
 const [media]=links;
 if(!mediaUrl(media,id))fail('下載連結不在允許的官方路徑');
 return {url,media,title:(meta(html,'citation_title')||'CDC 公開影片').slice(0,160)};
}

// 直接讀 MP4 結構：所有軌道都必須是影像，並取得片長。
function boxes(buf,start,end){
 const list=[];
 for(let at=start;at+8<=end;){
  let size=buf.readUInt32BE(at),head=8;const type=buf.toString('latin1',at+4,at+8);
  if(size===1){if(at+16>end)fail('影片結構損壞');size=Number(buf.readBigUInt64BE(at+8));head=16}
  else if(size===0)size=end-at;
  if(size<head||at+size>end)fail('影片結構損壞');
  list.push({type,start:at+head,end:at+size});at+=size;
 }
 return list;
}
function inspect(buf){
 const top=boxes(buf,0,buf.length),child=(b,t)=>boxes(buf,b.start,b.end).filter(x=>x.type===t);
 if(top[0]?.type!=='ftyp')fail('不是 MP4 影片');
 const moov=top.find(x=>x.type==='moov')||fail('影片缺少索引資訊');
 const mvhd=child(moov,'mvhd')[0]||fail('影片缺少片長資訊');
 const wide=buf[mvhd.start]===1,p=mvhd.start+(wide?20:12);
 if(p+(wide?12:8)>mvhd.end)fail('影片結構損壞');
 const scale=buf.readUInt32BE(p),length=wide?Number(buf.readBigUInt64BE(p+4)):buf.readUInt32BE(p+4),seconds=scale?length/scale:0;
 const kinds=child(moov,'trak').map(trak=>{const hdlr=child(trak,'mdia').flatMap(m=>child(m,'hdlr'))[0];return hdlr&&hdlr.start+12<=hdlr.end?buf.toString('latin1',hdlr.start+8,hdlr.start+12):'?'});
 if(!kinds.length||!kinds.every(k=>k==='vide'))fail('檔案含有影像以外的軌道（例如聲音）');
 if(!(seconds>=LIMITS.minSeconds&&seconds<=LIMITS.maxSeconds))fail('片長超出可抽格範圍');
 return {seconds};
}

// 只用本機已經有的 ffmpeg（PATH 或 CapCut 內附），不下載、不安裝。
function findFfmpeg(env=process.env){
 const exe=process.platform==='win32'?'ffmpeg.exe':'ffmpeg';
 for(const dir of String(env.PATH||env.Path||'').split(path.delimiter))if(path.isAbsolute(dir)&&fs.existsSync(path.join(dir,exe)))return path.join(dir,exe);
 const apps=path.join(env.LOCALAPPDATA||'','CapCut','Apps');
 try{for(const v of fs.readdirSync(apps).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))){const p=path.join(apps,v,exe);if(path.isAbsolute(p)&&fs.existsSync(p))return p}}catch{}
 return null;
}
// 取消時 execFile 會在 ffmpeg 結束前就回呼；一定等到行程關閉，Windows 才刪得掉暫存資料夾。
const run=(exe,args,cwd,signal)=>new Promise((resolve,reject)=>{
 let error=null;
 const child=execFile(exe,args,{cwd,signal,timeout:30000,windowsHide:true,shell:false,maxBuffer:1024*1024},e=>{error=error||e});
 child.on('close',code=>error||code!==0?reject(new Error(signal?.aborted?'抽格逾時或已取消':'ffmpeg 抽格失敗')):resolve());
});
// 回傳一張 4×2 接觸表（左到右、上到下）與各格時間；暫存的影片與畫格一律刪除。
async function extract(video,seconds,exe,signal){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'studio-frames-'));
 try{
  fs.writeFileSync(path.join(dir,'in.mp4'),video);
  const base=['-nostdin','-hide_banner','-loglevel','error','-protocol_whitelist','file'],times=[];
  for(let i=0;i<FRAMES;i++){
   const t=Math.round((i+.5)*seconds/FRAMES*100)/100;times.push(t);
   await run(exe,[...base,'-f','mov','-ss',String(t),'-i','in.mp4','-map','0:v:0','-an','-sn','-dn','-frames:v','1','-vf','scale=480:480:force_original_aspect_ratio=decrease,pad=480:480:(ow-iw)/2:(oh-ih)/2','-c:v','png','f'+(i+1)+'.png'],dir,signal);
   if(!fs.existsSync(path.join(dir,'f'+(i+1)+'.png')))fail('抽格數量不足');
  }
  await run(exe,[...base,'-f','image2','-start_number','1','-i','f%d.png','-vf','tile=4x2:padding=8:margin=8','-frames:v','1','-c:v','png','sheet.png'],dir,signal);
  const sheet=fs.readFileSync(path.join(dir,'sheet.png'));
  if(sheet.length>LIMITS.sheet||sheet.readUInt32BE(0)!==0x89504e47)fail('抽格結果不正確');
  return {sheet,times};
 }finally{try{fs.rmSync(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})}catch{}}
}
// 單次只處理一支參考作品。deps 供測試替換網路與 ffmpeg。
async function collect(url,signal,deps={}){
 const fetchFile=deps.get||get,ffmpeg=(deps.findFfmpeg||findFfmpeg)(),page=recordUrl(url);
 if(!page)fail('來源不在可抽格的官方清單');
 if(!ffmpeg)fail('這台電腦沒有可用的 ffmpeg');
 const html=(await fetchFile(page,{maxBytes:LIMITS.page,timeoutMs:LIMITS.pageMs,types:['text/html'],signal})).toString('utf8');
 const record=readRecord(html,page);
 const video=await fetchFile(record.media,{maxBytes:LIMITS.video,timeoutMs:LIMITS.videoMs,types:['video/mp4','application/octet-stream'],signal});
 if(video.length>LIMITS.video)fail('檔案超過大小上限');
 const {seconds}=inspect(video);
 return {title:record.title,url:page,seconds,...await (deps.extract||extract)(video,seconds,ffmpeg,signal)};
}
module.exports={recordUrl,publicIp,publicLookup,get,readRecord,inspect,findFfmpeg,extract,collect,LIMITS,FRAMES};
