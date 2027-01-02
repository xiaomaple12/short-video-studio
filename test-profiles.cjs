'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{briefOf,promptFor}=require('./providers.cjs');
const h=fs.readFileSync('workstation.html','utf8'),script=h.match(/<script>([\s\S]*?)<\/script>/)[1];
const oldKey='studio-general-v1-brand-materials',key='studio-general-v2-profiles';
const legacy=JSON.stringify({record:[{type:'其他素材',url:'https://example.com/old-record',note:'保留'}],product:[],identity:{record:{name:'測試原品牌',info:'原有識別'},product:{name:'另一品牌',info:'另一資料'}}});
const plan={notes:'Gemini 前15秒取樣',sources:[['Gemini 已分析','https://www.youtube.com/watch?v=whbOn3p9Hlc']],recommended:0,recommendedReason:'畫面證據',engine:'測試 AI',frameStatus:'analyzed',visual:{method:'gemini-youtube',url:'https://www.youtube.com/watch?v=whbOn3p9Hlc',seconds:15,fps:2,videoTokens:1980},directions:[['手作','採用細節開場',[['▤','0–20秒','手部','真實近景']], '無配樂']]};
class E{constructor(){this.value='';this.textContent='';this.checked=false;this.disabled=false;this.dataset={};this.children=[];this.listeners={};this.attrs={}}append(...a){this.children.push(...a)}replaceChildren(){this.children=[]}setAttribute(k,v){this.attrs[k]=v}addEventListener(k,fn){this.listeners[k]=fn}click(){if(!this.disabled&&this.onclick)return this.onclick()}}
function app(stored){const els={},$=k=>els[k]||(els[k]=new E());let copied='',request,approved=false;const ctx={document:{body:{classList:{toggle:()=>true}},getElementById:$,querySelectorAll:q=>q==='[data-case]'?$('cases').children:[],createElement:()=>new E()},navigator:{clipboard:{writeText:async t=>copied=t}},URL,Blob,AbortController,location:{protocol:'http:'},setTimeout:f=>f(),confirm:()=>approved,localStorage:{getItem:k=>stored[k]??null,setItem:(k,v)=>{stored[k]=v}},fetch:async(u,o)=>{if(u==='/api/engines')return {ok:true,json:async()=>[]};request=JSON.parse(o.body);return {ok:true,json:async()=>plan}}};vm.runInNewContext(script,ctx);return {$,data:()=>JSON.parse(stored[key]||'{}'),request:()=>request,copied:()=>copied,allowDelete:v=>approved=v}}
(async()=>{
 const stored={[oldKey]:legacy},a=app(stored),$=a.$;
 assert.equal($('brandName').value,'測試原品牌');assert.equal($('brandRows').children[0].children[2].value,'https://example.com/old-record');assert.equal($('cases').children.length,2);
 $('profileNameInput').value='新旅遊設定';$('profileAdd').click();assert.equal($('cases').children.length,3);assert.equal($('brandName').value,'');assert.equal($('brandRows').children.length,1);assert.equal(stored[oldKey],legacy);
 $('brandName').value='獨立旅行';$('brandName').listeners.input();$('addBrand').click();$('brandRows').children[0].children[2].value='https://example.com/travel';$('brandRows').children[0].children[2].oninput();
 $('profileNameInput').value='旅行新名稱';$('profileRename').click();assert.equal($('brandName').value,'獨立旅行');assert.equal($('cases').children[2].textContent,'旅行新名稱');
 $('profileNameInput').value='生活與工作紀錄';$('profileRename').click();assert.equal($('cases').children[2].textContent,'旅行新名稱');
 $('title').value='陶藝測試';$('facts').value='虛構工作坊';await $('analyze').click();await $('copy').onclick();
 assert.equal(a.request().mode,'auto');assert(!/旅行新名稱|獨立旅行|example.com\/travel|old-record/.test(JSON.stringify(a.request())));
 assert(a.copied().includes('旅行新名稱'));assert(a.copied().includes('https://example.com/travel'));assert(!a.copied().includes('old-record'));assert(a.copied().includes('Gemini 取樣前15秒'));assert(!a.copied().includes('undefined'));assert.equal($('refList').children[0].textContent,'【Gemini 已分析公開影片取樣｜前15秒、無音訊】');
 console.log('PASS: v0.3.5 compatible real Gemini fixture; valid handoff, no undefined fields, no private profile data sent.');
 const b=app(stored);assert.equal(b.$('brandName').value,'獨立旅行');assert.equal(b.$('cases').children[2].textContent,'旅行新名稱');
 b.$('profileRemove').click();assert.equal(b.$('cases').children.length,3);b.allowDelete(true);b.$('profileRemove').click();assert.equal(b.$('cases').children.length,2);assert.equal(b.$('brandName').value,'測試原品牌');assert.equal(stored[oldKey],legacy);
 b.$('cases').children[1].click();assert.equal(b.$('brandName').value,'另一品牌');b.$('profileRemove').click();assert.equal(b.$('cases').children.length,1);assert(b.$('profileRemove').disabled);assert.equal(b.$('brandName').value,'測試原品牌');assert.equal(app(stored).$('cases').children.length,1);
 console.log('PASS: v1 migration, original backup retained, create/rename, duplicate rejection, delete/cancel, last profile protected, reload and identity isolation.');
 const auto=briefOf({mode:'auto',title:'test',facts:'test',profile:'PRIVATE',brandName:'PRIVATE',assets:'PRIVATE'});assert(!JSON.stringify(auto).includes('PRIVATE'));assert(promptFor(auto).includes('依標題、文案和可用素材自行判斷題材'));assert(promptFor(auto).includes('不做政治說服'));assert(promptFor(briefOf({media:'image',mode:'auto',title:'t',facts:'f'})).includes('自行判斷題材'));
 console.log('PASS: automatic subject selection for every profile, safety constraints remain and user profile metadata stays local.');
 const c=app({}),f=c.$;
 f('title').value='長片練習';f('facts').value='虛構工作坊';f('format').value='custom';f('format').listeners.input();assert.equal(f('customFormatWrap').hidden,false);assert(f('customFormat').required);
 await f('analyze').click();assert(!c.request());assert(f('analysisStatus').textContent.includes('自訂'));
 f('customFormat').value='橫式 16:9｜1920×1080｜3 分鐘';f('customFormat').listeners.input();await f('analyze').click();await f('copy').onclick();
 assert.equal(c.request().format,'橫式 16:9｜1920×1080｜3 分鐘');assert(c.copied().includes('格式：橫式 16:9｜1920×1080｜3 分鐘'));assert(c.copied().includes('依故事安排段落與時間範圍'));assert(!c.copied().includes('格式：custom'));
 f('researchBtn').onclick();assert(f('researchPrompt').textContent.includes('3 分鐘'));
 f('customFormat').value='橫式 16:9｜5 分鐘';f('customFormat').listeners.input();assert(f('copy').disabled);
 f('format').value='直式 9:16｜20–30 秒';f('format').listeners.input();assert(f('customFormatWrap').hidden);await f('analyze').click();assert.equal(c.request().format,'直式 9:16｜20–30 秒');
 assert(promptFor(briefOf({mode:'auto',title:'長片',facts:'test',format:'橫式 16:9｜3 分鐘'})).includes('依總長度分配完整段落'));
 console.log('PASS: custom format visible only when selected; blank blocked, exact long-format value sent and copied, changes invalidate and preset remains intact.');
})().catch(e=>{console.error(e);process.exitCode=1});
