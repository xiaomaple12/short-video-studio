'use strict';
// 設計與敘事原則：影片研究提示詞與剪輯交接要有，圖片路徑沒有。假資料、假回傳，不呼叫 AI。
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const { DESIGN, promptFor, briefOf } = require('./providers.cjs'), { lookPrompt } = require('./visual.cjs');
const pass = m => console.log('PASS: ' + m);
const html = fs.readFileSync(path.join(__dirname, 'workstation.html'), 'utf8');
const modes = [...html.matchAll(/data-case="(\w+)"/g)].map(x => x[1]);
const plan = { notes: '摘要', sources: [], recommended: 0, recommendedReason: '理由', engine: '假 AI', directions: [['方向', '說明', [['▤', '0–20 秒', '開場', '實拍畫面']], '現場聲']] };

(async () => {
 for (const s of ['現有可用的實拍素材', '連續的視覺線索', '素材不足就用單純剪接', '不捏造本案素材', '不聲稱看過', '安全區', '否則不假設音效或節拍', '依題材與素材選擇節奏', '不強制切鏡', '不因熱門就套用所有風格']) assert(DESIGN.includes(s), s);
 for (const mode of modes) {
  assert(promptFor(briefOf({ mode, title: 't', facts: 'f' })).includes(DESIGN));
  assert(!promptFor(briefOf({ media: 'image', mode, title: 't', facts: 'f' })).includes('設計與敘事原則'));
 }
 assert(lookPrompt({ mode: modes[0], title: 't', facts: 'f' }, plan, { times: [0, 1, 2, 3, 4, 5, 6, 7], seconds: 8 }).includes(DESIGN));
 pass('video research prompts (first pass and frame pass) carry the principles; image prompt does not.');

 class E {
  constructor() { this.value = ''; this.textContent = ''; this.checked = false; this.disabled = false; this.dataset = {}; this.children = []; this.listeners = {}; }
  append(...a) { this.children.push(...a); } replaceChildren() { this.children = []; } setAttribute() {}
  addEventListener(k, fn) { this.listeners[k] = fn; }
 }
 const els = {}, $ = k => els[k] || (els[k] = new E());
 const cases = modes.map(c => Object.assign(new E(), { dataset: { case: c } }));
 let copied = '', sent = '';
 const ctx = { document: { body: { classList: { toggle: () => true } }, getElementById: $, querySelectorAll: q => q === '[data-media]' ? [] : cases, createElement: () => new E() },
  navigator: { clipboard: { writeText: async t => { copied = t; } } }, URL, Blob, AbortController, location: { protocol: 'http:' }, setTimeout: fn => fn(),
  localStorage: { getItem: () => null, setItem: () => {} },
  fetch: async (u, o) => { if (u === '/api/engines') return { ok: true, json: async () => [] }; sent = o.body; return { ok: true, json: async () => plan }; } };
 $('caption').checked = true; $('storypic').checked = true; $('postpic').checked = true; $('postcount').value = '3';
 vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
 $('title').value = '虛構案例'; $('facts').value = '虛構文案'; await $('analyze').onclick(); await $('copy').onclick();
 assert.equal(copied, $('output').textContent);
 for (const s of [DESIGN, '【原創配樂製作｜Tone.js 優先】', '剛好 3 張', '品牌識別', '限時動態']) assert(copied.includes(s), s);
 assert.equal(copied.split('設計與敘事原則').length, 2); assert(!sent.includes('設計與敘事'));
 assert(vm.runInContext('research()', ctx).includes(DESIGN));
 const image = vm.runInContext('media="image";[imageBrief(["a","b",{}]),research()].join()', ctx);
 assert(!image.includes('設計與敘事原則'));
 pass('video handoff and copied research instruction carry the same text once; Tone.js, post count and brand rules remain; image paths unchanged.');
})().catch(e => { console.error(e); process.exitCode = 1; });
