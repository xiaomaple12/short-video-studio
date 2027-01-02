'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process');
function canonical(raw){
 try{
  const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
  let id='';
  if(['www.youtube.com','youtube.com','m.youtube.com'].includes(u.hostname)){
   if(u.pathname==='/watch')id=u.searchParams.get('v')||'';
   else id=u.pathname.match(/^\/shorts\/([\w-]{11})\/?$/)?.[1]||'';
  }else if(u.hostname==='youtu.be')id=u.pathname.match(/^\/([\w-]{11})\/?$/)?.[1]||'';
  return /^[A-Za-z0-9_-]{11}$/.test(id)?'https://www.youtube.com/watch?v='+id:null;
 }catch{return null}
}
function candidates(plan){const seen=new Set();return (Array.isArray(plan?.sources)?plan.sources:[]).map(s=>({label:s?.[0],url:s?.[1],canonical:canonical(s?.[1])})).filter(s=>s.canonical&&!seen.has(s.canonical)&&(seen.add(s.canonical),true)).slice(0,3)}
function candidate(plan){return candidates(plan)[0]}
function helper(){
 if(process.platform!=='win32')return null;
 const home=os.homedir(),base=process.env.LOCALAPPDATA||path.join(home,'AppData','Local');
 if(!fs.existsSync(path.join(base,'VideoResearch','gemini-key.dpapi')))return null;
 const bundled=path.join(__dirname,'watch-youtube.ps1');return fs.existsSync(bundled)?bundled:null;
}
function validate(raw,ref){
 if(!raw||raw.status!=='visual_evidence'||raw.visual_verified!==true||raw.scope!=='full'||raw.coverage!=='full'||canonical(raw.url)!==ref.canonical||raw.start_seconds!==0||raw.duration_seconds!==null||raw.fps!==1||JSON.stringify(raw.layers)!=='["frames"]'||!Number.isInteger(raw.video_tokens)||raw.video_tokens<=0||!Number.isInteger(raw.last_frame_seconds)||raw.last_frame_seconds<=0||typeof raw.analysis!=='string'||!/開頭 \d+:\d{2}：.+[\s\S]*中段 \d+:\d{2}：.+[\s\S]*片尾 \d+:\d{2}：.+/.test(raw.analysis)||raw.analysis.length>18000)throw Error('Gemini 未確認影片首中尾完整畫面證據');
 return {url:ref.url,canonical:ref.canonical,label:ref.label,analysis:raw.analysis.trim(),videoTokens:raw.video_tokens,model:String(raw.model||''),scope:'full',lastFrameSeconds:raw.last_frame_seconds,fps:1};
}
function run(file,ref,signal){
 return new Promise((resolve,reject)=>{
  let out='',settled=false;
  const ps=(process.env.PATH||'').split(path.delimiter).map(d=>path.join(d,'pwsh.exe')).find(f=>path.isAbsolute(f)&&fs.existsSync(f))||'powershell.exe';
  const proc=spawn(ps,['-NoProfile','-NonInteractive','-File',file,'-Url',ref.canonical,'-FullVideo','-Fps','1','-Purpose','editing'],{windowsHide:true,stdio:['ignore','pipe','pipe'],signal});
  const done=(err,value)=>{if(settled)return;settled=true;clearTimeout(timer);err?reject(err):resolve(value)};
  const timer=setTimeout(()=>{proc.kill();done(Error('Gemini 影片分析逾時'))},125000);
  proc.stdout.setEncoding('utf8');proc.stdout.on('data',chunk=>{out+=chunk;if(out.length>50000){proc.kill();done(Error('影片分析結果過長'))}});
  proc.stderr.resume();proc.on('error',()=>done(Error('無法啟動 Gemini 影片研究工具')));
  proc.on('close',code=>{try{const raw=JSON.parse(out.trim());if(code!==0){done(Error('Gemini 未完成：'+String(raw.status||'unknown')+(raw.http_status?' HTTP '+raw.http_status:'')));return}done(null,validate(raw,ref))}catch{done(Error('Gemini 未回傳完整影片畫面證據'))}});
 });
}
async function collectYoutube(plan,signal,deps={}){
 const refs=candidates(plan),file=(deps.helper||helper)();if(!refs.length||!file)return null;
 const evidence=[],failures=[];
 for(const ref of refs){if(signal?.aborted){failures.push({url:ref.url,reason:'研究整體逾時，尚未取樣'});continue}try{evidence.push(await (deps.run||run)(file,ref,signal))}catch(e){failures.push({url:ref.url,reason:signal?.aborted?'研究逾時或取消':'未取得完整畫面（服務、配額或回傳驗證失敗）'})}}
 return {evidence,failures,attempted:refs.length};
}
module.exports={canonical,candidate,candidates,helper,validate,collectYoutube};
