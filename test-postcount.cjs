'use strict';
// 影片模式的 4:5 貼文圖片張數。虛構資料、假回傳，不呼叫 AI。
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const pass = m => console.log('PASS: ' + m);
const html = fs.readFileSync(path.join(__dirname, 'workstation.html'), 'utf8');
const videoPlan = { notes: '影片研究摘要', sources: [], recommended: 0, recommendedReason: '理由', engine: '假 AI', directions: [['影片方向', '說明', [['▤', '0–20 秒', '開場', '實拍畫面']], '現場聲']] };
const imagePlan = { media: 'image', notes: '圖片研究摘要', sources: [], recommended: 0, recommendedReason: '理由', engine: '假 AI', directions: [1, 2, 3].map(i => ['方向' + i, '說明', { headline: '主' + i, composition: '構' + i, color: '色' + i, layout45: '版45', layout916: '版916' }]) };

class E {
 constructor() { this.value = ''; this.textContent = ''; this.checked = false; this.disabled = false; this.dataset = {}; this.children = []; this.attrs = {}; this.listeners = {}; }
 append(...a) { this.children.push(...a); } replaceChildren() { this.children = []; } setAttribute(k, v) { this.attrs[k] = v; }
 addEventListener(k, fn) { this.listeners[k] = fn; } click() { if (!this.disabled && this.onclick) return this.onclick(); }
}
const els = {}, $ = k => els[k] || (els[k] = new E());
const cases = ['record', 'product'].map(c => Object.assign(new E(), { dataset: { case: c } }));
const medias = ['video', 'image'].map(c => Object.assign(new E(), { dataset: { media: c } }));
let copied = '';
const ctx = vm.createContext({
 document: { body: { classList: { toggle: () => true } }, getElementById: $, querySelectorAll: q => q === '[data-media]' ? medias : cases, createElement: () => new E() },
 navigator: { clipboard: { writeText: async t => { copied = t; } } }, URL, Blob, AbortController, location: { protocol: 'http:' }, setTimeout: fn => fn(),
 localStorage: { getItem: () => null, setItem: () => {} },
 fetch: async (u, o) => u === '/api/engines' ? { ok: true, json: async () => [] } : { ok: true, json: async () => JSON.parse(o.body).media === 'image' ? imagePlan : videoPlan }
});
$('caption').checked = true; $('storypic').checked = true;
vm.runInContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
const set = (id, v) => { if (typeof v === 'boolean') $(id).checked = v; else $(id).value = v; $(id).listeners.input?.(); };
const out = () => $('output').textContent, [toVideo, toImage] = medias;
const rule = () => out().split('\n').filter(l => l.startsWith('貼文圖片要求：'));
const deliver = () => out().split('\n').find(l => l.startsWith('交件：'));

(async () => {
 $('title').value = '假案例'; $('facts').value = '虛構文案'; await $('analyze').click();
 assert(!/<button[^>]*data-media=/.test(html), "頁面不應顯示獨立製作模式入口"); assert(!/<div class="mediaBar"/.test(html)); assert(/<select id="postcount"[^>]*disabled>/.test(html)); assert(html.includes('<option value="2" selected>'));
 assert.equal((html.match(/<option value="[1-5]"[^>]*>[1-5] 張/g) || []).length, 5);
 assert($('postcount').disabled); assert.equal(rule().length, 0);
 set('postcount', '5'); assert.equal(rule().length, 0); assert(!out().includes('貼文圖片（1080×1350）')); assert(deliver().includes('貼文文案') && deliver().includes('限時動態圖片'));
 pass('unchecked: no post-image output, dropdown disabled, caption and Story unaffected.');

 set('postcount', ''); set('postpic', true); assert(!$('postcount').disabled);
 assert(rule()[0].includes('剛好 2 張'));
 for (const n of [1, 2, 3, 4, 5]) {
  set('postcount', String(n));
  assert.equal(rule().length, 1); const r = rule()[0];
  assert(r.includes('剛好 ' + n + ' 張獨立的 4:5')); assert(r.includes('每張各輸出一個 1080×1350 PNG')); assert(r.includes('共 ' + n + ' 個檔案'));
  assert(deliver().includes('貼文圖片（1080×1350）共 ' + n + ' 張'));
  assert.equal(r.includes('集中呈現主要文案'), n === 1);
  assert.equal(r.includes('第 2 張為補充'), n === 2);
  assert.equal(r.includes('連貫的滑動系列') && r.includes('不同且必要的重點') && r.includes('版面語言統一'), n >= 3);
  assert.equal(r.includes('不得重複內容') && r.includes('不捏造'), n > 1);
  assert(r.includes('限動畫面另外排、不計入這 ' + n + ' 張'));
 }
 pass('checked: default 2; 1–5 produce exact N separate 1080×1350 PNGs with the matching content plan.');

 set('storypic', false); assert(!rule()[0].includes('限動')); set('caption', false); assert.equal(deliver(), '交件：MP4 剪輯草稿（不可自行發布）、4:5 貼文圖片（1080×1350）共 5 張');
 set('storypic', true); set('caption', true); await $('copy').onclick(); assert.equal(copied, out());
 for (const bad of ['0', '6', '-1', '2.5', '03', 'abc', undefined, null]) { set('postcount', bad); assert(rule()[0].includes('剛好 2 張'), String(bad)); }
 pass('Story and caption independent; one-click copy matches; invalid count falls back to 2.');

 set('postcount', '4'); const videoText = out();
 toImage.click(); $('title').value = '圖片假案例'; $('facts').value = '虛構'; await $('analyze').click();
 const imageText = out(); assert(!/貼文圖片要求|剛好 \d 張/.test(imageText));
 set('postcount', '1'); set('postpic', false); assert.equal(out(), imageText);
 toVideo.click(); assert.equal($('postcount').value, '4'); assert.equal($('postpic').checked, true); assert.equal(out(), videoText);
 for (const tamper of ['delete drafts.video.values.postcount', 'drafts.video.values.postcount="9"']) {
  set('postcount', '5'); toImage.click(); vm.runInContext(tamper, ctx); toVideo.click();
  assert.equal($('postcount').value, '2', tamper);
 }
 pass('count stays with the video draft; missing or bad stored value restores as 2.');
})().catch(e => { console.error(e); process.exitCode = 1; });
