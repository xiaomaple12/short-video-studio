'use strict';
const assert=require('node:assert/strict');
const yt=require('./youtube-visual.cjs'),visual=require('./visual.cjs');
const url='https://www.youtube.com/shorts/yrZ_UOu1_nM',source=['【公開短影音成片｜未觀看】test',url];
const plan={sources:[source],notes:'【觀看範圍】只讀摘要',recommendedReason:'原理由',recommended:0,directions:[['成果先行','理由',[['▤','0-5秒','原始','原描述']], '無旁白']]};
const ref=yt.candidate(plan);
const raw={status:'visual_evidence',visual_verified:true,url:'https://www.youtube.com/watch?v=yrZ_UOu1_nM',start_seconds:0,duration_seconds:15,fps:2,layers:['frames'],video_tokens:1980,analysis:'00:00-00:02 人物由遠景切換至近景。00:03-00:05 轉入實景。',model:'gemini-3.5-flash-lite'};
const evidence=yt.validate(raw,ref);
const answer={relevant:true,relevanceReason:'可用',techniques:[{name:'景別切換',evidence:'人物由遠景切換至近景',apply:'先路口全景後號誌近景',limit:'僅前15秒'}],changes:[{direction:0,shot:0,title:'路口近景',description:'先呈現現有路口全景，再切到現有號誌近景',technique:0}],recommended:0,recommendedReason:'直觀',limits:'沒有音訊'};
(async()=>{
 for(const u of ['https://youtube.com.evil.test/watch?v=yrZ_UOu1_nM','https://evil.test/watch?v=yrZ_UOu1_nM','file:///c:/a','https://a@youtube.com/watch?v=yrZ_UOu1_nM','https://youtube.com/watch?v=invalid'])assert.equal(yt.canonical(u),null);
 assert.equal(yt.canonical('https://youtu.be/yrZ_UOu1_nM?si=abc'),raw.url);
 for(const patch of [{video_tokens:0},{layers:['frames','audio']},{url:'https://www.youtube.com/watch?v=6dy4LZZj6KQ'},{visual_verified:false},{duration_seconds:10}])assert.throws(()=>yt.validate({...raw,...patch},ref));
 let calls=0;
 const engine={lookText:async(prompt)=>{calls++;assert(prompt.includes(raw.analysis));return JSON.stringify(answer)}};
 const brief={mode:'record',title:'道路改善',facts:'測試',format:'直式'};
 const out=await visual.enhance({plan,brief,engine,deps:{collectYoutube:async()=>evidence}});
 assert.equal(out.frameStatus,'analyzed');assert.equal(out.visual.method,'gemini-youtube');assert.equal(out.directions[0][2][0][2],'路口近景');assert.equal(calls,1);assert(out.notes.includes('沒有')||out.notes.includes('無音訊'));assert(out.sources[0][0].includes('Gemini'));
 for(const mutated of [{...answer,techniques:[{...answer.techniques[0],evidence:'虛構反應畫面'}]},{...answer,changes:[{...answer.changes[0],description:'原描述'}]},{...answer,relevant:false}]){
  const r=await visual.enhance({plan,brief,engine:{lookText:async()=>JSON.stringify(mutated)},deps:{collectYoutube:async()=>evidence}});assert.equal(r.frameStatus,'summary');assert.equal(r.directions[0][2][0][3],'原描述')
 }
 let fallback=await visual.enhance({plan,brief,engine,deps:{collectYoutube:async()=>null}});assert.equal(fallback.frameStatus,'summary');
 fallback=await visual.enhance({plan,brief,engine,deps:{collectYoutube:async()=>{throw Error('503')}}});assert.equal(fallback.frameStatus,'summary');
 console.log('PASS: URL allowlist, frame-only evidence, missing key, API error, exact evidence quote, changed shot, irrelevant fallback.');
})().catch(e=>{console.error(e);process.exitCode=1});
