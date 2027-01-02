'use strict';
const assert=require('node:assert/strict');
const yt=require('./youtube-visual.cjs'),visual=require('./visual.cjs'),{longFormat,promptFor,briefOf,normalize,lookup}=require('./providers.cjs');
const urls=['https://www.youtube.com/shorts/yrZ_UOu1_nM','https://www.youtube.com/watch?v=6dy4LZZj6KQ','https://www.youtube.com/watch?v=rkJlOjom3ZA','https://www.youtube.com/watch?v=eBlZt9x3pts'];
const plan={sources:urls.map(u=>['【公開短影音成片｜未觀看】test',u]),notes:'【觀看範圍】只讀摘要',recommendedReason:'原理由',recommended:0,directions:[['成果先行','理由',[['▤','0-5秒','原始','原描述'],['▤','5-20秒','中段','原描述二']], '無旁白']]};
const refs=yt.candidates(plan);
const makeRaw=(ref,i)=>({status:'visual_evidence',visual_verified:true,scope:'full',coverage:'full',url:ref.canonical,start_seconds:0,duration_seconds:null,fps:1,layers:['frames'],video_tokens:1980,last_frame_seconds:30+i,analysis:'開頭 00:00：人物由遠景切換至近景。\n中段 00:15：現場手部動作與工具細節呈現。\n片尾 00:29：完成品與人物自然互動。\n'+(i?'第二支以特寫收束實景':'第一支以人物表情連接場景'),model:'gemini-3.5-flash-lite'});
const raw=makeRaw(refs[0],0),evidence=refs.slice(0,2).map((r,i)=>yt.validate(makeRaw(r,i),r));
const batch={evidence,failures:[{url:refs[2].url,reason:'未取得完整畫面'}],attempted:3};
const answer={relevant:true,relevanceReason:'可用',techniques:[{name:'景別切換',source:0,evidence:'人物由遠景切換至近景',apply:'先路口全景後號誌近景',limit:'僅畫面'},{name:'收束',source:1,evidence:'第二支以特寫收束實景',apply:'收在真實細節',limit:'僅畫面'}],changes:[{direction:0,shot:0,title:'路口近景',description:'先呈現現有路口全景，再切到現有號誌近景',technique:0},{direction:0,shot:1,title:'路口收束',description:'保留現場細節',technique:1}],recommended:0,recommendedReason:'直觀',limits:'沒有音訊'};
(async()=>{
 for(const u of ['https://youtube.com.evil.test/watch?v=yrZ_UOu1_nM','https://evil.test/watch?v=yrZ_UOu1_nM','file:///c:/a','https://a@youtube.com/watch?v=yrZ_UOu1_nM','https://youtube.com/watch?v=invalid'])assert.equal(yt.canonical(u),null);
 assert.equal(yt.canonical('https://youtu.be/yrZ_UOu1_nM?si=abc'),raw.url);
 assert.equal(yt.candidates({...plan,sources:[plan.sources[0],plan.sources[0],...plan.sources]}).length,3);
 for(const patch of [{video_tokens:0},{layers:['frames','audio']},{url:'https://www.youtube.com/watch?v=6dy4LZZj6KQ'},{visual_verified:false},{duration_seconds:15},{coverage:'partial'},{last_frame_seconds:1.46},{analysis:'只看了開頭'}])assert.throws(()=>yt.validate({...raw,...patch},refs[0]));
 let calls=0;
 const engine={lookText:async(prompt)=>{calls++;assert(prompt.includes('第一支以人物表情連接場景'));assert(prompt.includes('第二支以特寫收束實景'));return JSON.stringify(answer)}};
 const brief={mode:'record',title:'道路改善',facts:'測試',format:'直式'};
 const out=await visual.enhance({plan,brief,engine,deps:{collectYoutube:async()=>batch}});
 assert.equal(out.frameStatus,'analyzed');assert.equal(out.visual.scope,'full');assert.equal(out.visual.completeCount,2);assert.equal(out.visual.attemptedCount,3);assert.equal(out.visual.references.length,2);assert.equal(out.directions[0][2][0][2],'路口近景');assert.equal(calls,1);assert(out.notes.includes('無音訊'));assert(out.sources[0][0].includes('Gemini 全長取樣'));assert(out.sources[1][0].includes('Gemini 全長取樣'));assert(out.sources[2][0].includes('未確認'));assert(out.sources[3][0].includes('未觀看'));
 for(const mutated of [{...answer,techniques:[{...answer.techniques[0],evidence:'虛構反應畫面'}]},{...answer,techniques:[{...answer.techniques[1],source:0}]},{...answer,changes:[{...answer.changes[0],description:'原描述'}]},{...answer,relevant:false}]){
  const r=await visual.enhance({plan,brief,engine:{lookText:async()=>JSON.stringify(mutated)},deps:{collectYoutube:async()=>batch}});assert.equal(r.frameStatus,'sampled');assert.equal(r.visual.applied,false);assert.equal(r.directions[0][2][0][3],'原描述');
 }
 let fallback=await visual.enhance({plan,brief,engine,deps:{collectYoutube:async()=>null}});assert.equal(fallback.frameStatus,'summary');
 fallback=await visual.enhance({plan,brief,engine,deps:{collectYoutube:async()=>{throw Error('503')}}});assert.equal(fallback.frameStatus,'summary');
 const result=await yt.collectYoutube(plan,undefined,{helper:()=>true,run:async(_,r)=>{if(r.url===refs[2].url)throw Error('quota');return evidence.find(x=>x.url===r.url)}});assert.equal(result.evidence.length,2);assert.equal(result.attempted,3);assert.equal(result.failures.length,1);
 console.log('PASS: full-range multi-source evidence, URL allowlist and dedupe, frame-only, rejects partial / invalid timestamps, exact source quote, 2/3 honest status, one refinement and robust fallback.');
 assert(longFormat('橫式16:9｜3 分鐘'));assert(longFormat('橫式｜90秒'));assert(!longFormat('直式 9:16｜20–30 秒'));assert(!longFormat('橫式 16:9｜30–45 秒'));
 assert(promptFor(briefOf({mode:'auto',title:'長片',facts:'假',format:'橫式3 分鐘'})).includes('你是長影片創意研究助理'));assert(promptFor(briefOf({mode:'auto',title:'短片',facts:'假',format:'直式30秒'})).includes('你是短影音創意研究助理'));
 const u='https://www.youtube.com/watch?v=jB2fSjrQLZ4',rawPlan={notes:'摘要',recommended:0,recommendedReason:'理由',sources:[{kind:'work',name:'影片',url:u,observed:'摘要',technique:'敘事',fit:'適合',limit:'僅摘要'}],directions:[{name:'方向',why:'理由',difficulty:'中',sound:'無',shots:[{time:'0–180秒',title:'開場',description:'假資料'}]}],frameRefs:[]};const seen=new Map([[u,'公開紀錄']]);let requestUrl;
 const checks=await lookup(rawPlan,seen,undefined,async link=>{requestUrl=link;return {ok:true,json:async()=>({width:1280,height:720,title:'公開紀錄',author_name:'作品'})}},true);assert(decodeURIComponent(requestUrl).includes('youtube.com/watch?v=jB2fSjrQLZ4'));assert.equal(normalize(rawPlan,seen,false,checks,'video',true).sources.length,1);assert.equal(normalize(rawPlan,seen,false,checks,'video',false).sources.length,0);assert.equal(normalize(rawPlan,new Map(),false,checks,'video',true).sources.length,0);
 assert(promptFor(briefOf({mode:'auto',title:'t',facts:'f'})).includes('沒有提供風格偏好時'));
 console.log('PASS: requested duration selects long-form research, verified landscape accepted only for long format, forged URL excluded and no-style guidance preserved.');
})().catch(e=>{console.error(e);process.exitCode=1});
