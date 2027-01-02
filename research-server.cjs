'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const registry=require('./providers.cjs'),{briefOf}=registry,{enhance}=require('./visual.cjs');
const root=__dirname,host='127.0.0.1',PORT=Number(process.env.STUDIO_GENERAL_PORT)||8795;
// 字型只提供這兩個固定檔名；網址不會對應到其他檔案。
const fonts={'/fonts/jf-openhuninn-2.1.ttf':'jf-openhuninn-2.1.ttf','/fonts/NotoSansTC-VF.ttf':'NotoSansTC-VF.ttf'};
function server(providers=registry.providers,visualDeps={}){
 let active=false,listing;
 const list=()=>listing||(listing=Promise.all(Object.entries(providers).map(async([id,p])=>{const reason=await p.check();return {id,label:p.label,available:!reason,reason}})).finally(()=>setTimeout(()=>{listing=null},30000).unref()));
 return http.createServer(async(req,res)=>{
  const head=status=>res.writeHead(status,{'Content-Type':'application/json;charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  const json=(status,o)=>{head(status);res.end(JSON.stringify(o))};
  const port=req.socket.localPort,origin='http://'+host+':'+port;
  if(req.headers.host!==host+':'+port)return json(403,{error:'只允許本機存取'});
  if(req.method==='GET'&&Object.hasOwn(fonts,req.url)){const file=path.join(root,'fonts',fonts[req.url]);if(!fs.existsSync(file))return json(404,{error:'找不到字型'});res.writeHead(200,{'Content-Type':'font/ttf','Cache-Control':'max-age=86400','X-Content-Type-Options':'nosniff'});return fs.createReadStream(file).pipe(res)}
  if(req.method==='GET'&&req.url==='/api/engines')return json(200,await list());
  if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"});return res.end(fs.readFileSync(path.join(root,'workstation.html')))}
  if(req.method!=='POST'||req.url!=='/api/analyze')return json(404,{error:'找不到功能'});
  if(req.headers.origin!==origin||!String(req.headers['content-type']||'').startsWith('application/json'))return json(403,{error:'請從本機工作台使用'});
  if(active)return json(409,{error:'已有分析正在進行'});
  let body='',keepAlive;active=true;const cancel=new AbortController();res.on('close',()=>{if(!res.writableEnded)cancel.abort()});req.setEncoding('utf8');
  try{for await(const chunk of req){body+=chunk;if(body.length>40000){return json(413,{error:'需求過長'})}}
    let b;try{b=briefOf(JSON.parse(body))}catch(e){return json(400,{error:e.message})}
    const id=String(JSON.parse(body).engine||'codex'),engine=Object.hasOwn(providers,id)?providers[id]:null;
    if(!engine)return json(400,{error:'不支援的分析 AI'});
    const reason=await engine.check();if(reason)return json(503,{error:engine.label+' 目前不可用：'+reason});
    let result=await engine.run(b,cancel.signal);
    // 影片模式才嘗試抽格。先送出回應表頭並定時送空白（JSON 允許），避免瀏覽器在第二階段等到逾時。
    if(b.media!=='image'&&typeof engine.look==='function'){
     if((result.frameRef||(typeof engine.lookText==='function'&&require('./youtube-visual.cjs').candidate(result)&&require('./youtube-visual.cjs').helper()))&&!res.destroyed){head(200);res.write(' ');keepAlive=setInterval(()=>res.write(' '),10000)}
     result=await enhance({plan:result,brief:b,engine,signal:cancel.signal,deps:visualDeps});
    }else delete result.frameRef;
    const done={...result,engine:engine.label};
    return res.headersSent?res.end(JSON.stringify(done)):json(200,done);
  }catch(e){if(res.headersSent)return res.end();return json(503,{error:e.message||'研究未完成'})}finally{clearInterval(keepAlive);active=false}
 });
}
if(require.main===module){server().on('error',e=>{console.error(e.code==='EADDRINUSE'?PORT+' 連接埠已被使用：工作台可能已經開著。請直接使用已開啟的瀏覽器分頁，或關閉舊的黑色視窗後再啟動。':e.message);process.exitCode=1}).listen(PORT,host,()=>console.log('短影音創意工作台：http://'+host+':'+PORT))}
module.exports={server,...registry};
