'use strict';
// 貼文圖片模式、雙草稿與預設亮色。全部使用虛構資料與假回傳，不呼叫任何 AI、不讀任何素材。
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const { server, normalize, briefOf, promptFor, schemaFor, strict } = require('./research-server.cjs');
const html = fs.readFileSync(path.join(__dirname, 'workstation.html'), 'utf8');
const pass = m => console.log('PASS: ' + m);

// ---- 研究端 ----
const dir = n => ({ name: '方向' + n, why: '適合理由' + n, difficulty: '低', headline: '主訊息' + n, composition: '構圖' + n, color: '色彩' + n, layout45: '直式四五版面' + n, layout916: '限動九十六版面' + n });
const src = (url, more = {}) => ({ name: '作品', url, kind: 'work', observed: '標題所見', technique: '大照片配一句話', fit: '可用', limit: '未看圖', ...more });
const reply = (sources = [], n = 3) => ({ notes: '摘要', recommendedReason: '第二案最清楚', recommended: 1, sources, directions: Array.from({ length: n }, (_, i) => dir(i + 1)) });
const run = (r, seen) => normalize(r, seen, false, new Map(), 'image');
const BE = 'https://www.behance.net/gallery/123456/poster', IG = 'https://www.instagram.com/p/Abc123/';

const ok = run(reply([src(BE), src(IG)]), [[BE, '公園海報'], [IG, '社群圖']]);
assert.equal(ok.media, 'image'); assert.equal(ok.directions.length, 3); assert.equal(ok.sources.length, 2);
assert(ok.notes.includes('沒有看到任何作品圖片')); assert(ok.sources[0][0].startsWith('【公開設計作品｜未看圖】'));
assert.throws(() => run(reply([], 2), []), /不足三個/);
assert.throws(() => run({ ...reply(), directions: [dir(1), dir(1), dir(2)] }, []), /重複/);
assert.throws(() => run({ ...reply(), directions: [dir(1), dir(2), { ...dir(3), layout916: '' }] }, []), /不完整/);
assert.throws(() => run({ ...reply(), recommendedReason: '' }, []));
const count = (url, title, more) => run(reply([src(url, more)]), [[url, title]]).sources.length;
assert.equal(count('https://www.facebook.com/somecity/posts/pfbid0abc', '公告圖'), 1);
assert.equal(count('https://www.youtube.com/shorts/abcdef12345', '影片'), 0);
assert.equal(count('https://www.canva.com/templates/abc', '海報'), 0);
assert.equal(count(BE, '海報排版技巧教學'), 0);
assert.equal(count(BE, 'Free poster template'), 0);
assert.equal(count('https://news.example.com/a', '新聞'), 0);
assert.equal(count('https://www.instagram.com/someaccount/', '帳號首頁'), 0);
assert.equal(count(BE, '海報', { kind: 'tutorial' }), 0);
const invented = run(reply([src('https://www.behance.net/gallery/999/x')]), [[BE, '海報']]);
assert.equal(invented.sources.length, 0); assert(invented.notes.includes('無法對上'));
const none = run(reply(), [[BE, '海報']]);
assert(none.notes.includes('沒有找到合適的公開設計作品')); assert(none.notes.includes('獨立提案'));
pass('image research: 3+ distinct directions with reason, design-work-only sources, no invented or viewed content.');

const secret = { media: 'image', mode: 'product', title: 't', facts: '看 https://drive.google.com/drive/folders/SECRET1', ref: 'https://photos.app.goo.gl/SECRET2', assets: 'SECRET3', brandName: 'SECRET4', brandInfo: 'SECRET5' };
const imagePrompt = promptFor(briefOf(secret));
assert(!/SECRET/.test(imagePrompt)); assert(imagePrompt.includes('設計作品')); assert(imagePrompt.includes('至少三個')); assert(!imagePrompt.includes('短影音成片'));
const videoPrompt = promptFor(briefOf({ mode: 'record', title: 't', facts: 'f' }));
assert(videoPrompt.includes('短影音成片')); assert(videoPrompt.includes('剪輯判準')); assert(!videoPrompt.includes('設計作品'));
assert.throws(() => briefOf({ media: 'audio', mode: 'product', title: 't', facts: 'f' }));
assert.equal(schemaFor({ media: 'image' }).properties.directions.minItems, 3);
assert(schemaFor({}).properties.directions.items.properties.shots);
assert(!JSON.stringify(strict(schemaFor({ media: 'image' }))).includes('minItems'));
pass('research split by media; private links, asset links and brand identity never reach the research prompt.');

// ---- 頁面 ----
class E {
 constructor() { this.value = ''; this.textContent = ''; this.checked = false; this.disabled = false; this.dataset = {}; this.children = []; this.attrs = {}; this.listeners = {}; }
 append(...a) { this.children.push(...a); } replaceChildren() { this.children = []; } setAttribute(k, v) { this.attrs[k] = v; }
 addEventListener(k, fn) { this.listeners[k] = fn; } click() { if (!this.disabled && this.onclick) return this.onclick(); }
}
const els = {}, $ = k => els[k] || (els[k] = new E());
const cases = ['record', 'product'].map(c => Object.assign(new E(), { dataset: { case: c } }));
const medias = ['video', 'image'].map(c => Object.assign(new E(), { dataset: { media: c } }));
const classes = new Set(['light']), stored = {};
const KEY = 'studio-general-v1-brand-materials';
const videoPlan = { notes: '影片研究摘要', sources: [], recommended: 0, recommendedReason: '影片理由', engine: '假 AI', directions: [['影片方向', '說明', [['▤', '0–20 秒', '開場', '實拍畫面']], '現場聲']] };
const imagePlan = { ...run(reply([src(BE)]), [[BE, '海報']]), engine: '假 AI' };
let requests = [], copied, respond = async body => ({ ok: true, json: async () => body.media === 'image' ? imagePlan : videoPlan });
const ctx = {
 document: { body: { classList: { toggle: (c, on) => { const v = on ?? !classes.has(c); v ? classes.add(c) : classes.delete(c); return v; } } }, getElementById: $, querySelectorAll: q => q === '[data-media]' ? medias : cases, createElement: () => new E() },
 navigator: { clipboard: { writeText: async t => { copied = t; } } }, URL, Blob, AbortController, location: { protocol: 'http:' }, setTimeout: fn => fn(),
 // 沿用 v0.1.0 的儲存格式，升級後原有素材庫與名稱要讀得回來。
 localStorage: { getItem: k => stored[k] ?? null, setItem: (k, v) => { stored[k] = v; } },
 fetch: async (u, o) => { if (u === '/api/engines') return { ok: true, json: async () => [{ id: 'codex', label: 'C', available: true, reason: '' }] }; const body = JSON.parse(o.body); requests.push({ body, signal: o.signal }); return respond(body); }
};
stored[KEY] = JSON.stringify({ record: [{ type: '其他素材', url: 'https://example.com/brand-record', note: '' }], product: [], identity: { record: { name: '測試品牌甲', info: '' }, product: { name: '', info: '' } } });
$('caption').checked = true; $('storypic').checked = true; $('format').value = '直式 9:16｜20–30 秒';
vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], ctx);
const [toVideo, toImage] = medias, out = () => $('output').textContent;

(async () => {
 assert(html.includes('<body class="light">')); assert(/id="theme"[^>]*aria-pressed="true">切換暗色/.test(html));
 $('theme').onclick(); assert(!classes.has('light')); assert.equal($('theme').textContent, '切換亮色'); $('theme').onclick(); assert(classes.has('light'));
 assert.equal($('brandName').value, '測試品牌甲'); assert.equal($('brandRows').children[0].children[2].value, 'https://example.com/brand-record');
 pass('light theme by default and switchable; a v0.1.0 brand library loads unchanged.');

 $('title').value = '影片標題'; $('facts').value = '影片文案'; $('assets').value = 'https://example.com/video-folder'; $('voice').value = '影片旁白'; $('notes').value = '影片補充';
 await $('analyze').click();
 assert(out().includes('短影音製作需求單')); assert(out().includes('剪輯原則：只傳達一個主要訊息')); assert(out().includes('片尾清楚呈現「測試品牌甲」')); const videoText = out();

 toImage.click();
 assert(classes.has('imageMode'));
 for (const k of ['title', 'facts', 'assets', 'notes', 'ref']) assert.equal($(k).value, '', k);
 assert($('copy').disabled); assert.equal($('brandName').value, '測試品牌甲');
 $('title').value = '圖片標題'; $('facts').value = '12 月 30 日開放'; $('assets').value = 'https://example.com/image-folder'; $('ref').value = '大照片';
 await $('analyze').click();
 const sent = requests.at(-1).body;
 assert.equal(sent.media, 'image'); assert(!/folder|brand-record|影片|測試品牌/.test(JSON.stringify(sent))); assert(!('format' in sent) && !('voice' in sent));
 assert.equal($('choices').children.length, 3);
 assert($('choices').children[1].children[0].textContent.startsWith('★ AI 最推薦')); assert($('why').textContent.includes('第二案最清楚'));
 assert(out().includes('貼文圖片製作需求單')); assert(out().includes('貼文 4:5｜1080×1350')); assert(out().includes('直式四五版面2')); assert(!out().includes('限動九十六版面'));
 assert(out().includes('https://example.com/image-folder')); assert(out().includes('brand-record')); assert(out().includes('「測試品牌甲」'));
 assert(!/MP4|分鏡|旁白|配樂|剪輯|影片|貼文圖片要求/.test(out()), '圖片交接不可混入影片欄位');assert(!out().includes('Tone.js'), '圖片交接不可混入 Tone.js');
 pass('image mode: own blank draft, shared brand library, portrait default, no video-only content.');

 $('size').value = 'story'; $('size').listeners.input();
 assert(out().includes('限動九十六版面2') && !out().includes('直式四五版面') && !out().includes('1080×1350'));
 $('size').value = 'both'; $('size').listeners.input();
 assert(out().includes('直式四五版面2') && out().includes('限動九十六版面2') && out().includes('不可把其中一張直接裁切'));
 $('choices').children[2].click();
 assert(out().includes('選定創意方向：方向3')); assert(out().includes('AI 最推薦方向：方向2'));
 await $('copy').onclick(); assert.equal(copied, out()); const imageText = out();
 pass('sizes (4:5, 9:16, both with separate layouts), fixed recommendation, one-click copy.');

 toVideo.click();
 assert(!classes.has('imageMode')); assert.equal($('title').value, '影片標題'); assert.equal($('voice').value, '影片旁白'); assert.equal(out(), videoText);
 toImage.click(); assert.equal($('size').value, 'both'); assert.equal(out(), imageText); assert.equal($('refList').children.length, 1);
 cases[1].click(); assert.equal($('title').value, ''); assert.equal($('brandName').value, '');
 toVideo.click(); assert.equal($('title').value, '影片標題'); assert(out().includes('生活與工作紀錄'));
 toImage.click(); $('title').value = '果物'; $('facts').value = '虛構資料'; await $('analyze').click();
 assert(out().includes('商品與品牌行銷')); assert(!out().includes('brand-record')); assert(!out().includes('測試品牌甲')); assert(out().includes('未提供品牌名稱'));
 pass('both drafts survive switching; category and brand isolation hold.');

 respond = async () => ({ ok: false, json: async () => ({ error: '研究逾時' }) });
 await $('analyze').click(); assert.equal($('title').value, '果物'); assert($('copy').disabled); assert($('researchNotes').value.includes('研究逾時'));
 respond = async () => ({ ok: true, json: async () => videoPlan });
 await $('analyze').click(); assert($('copy').disabled); assert($('researchNotes').value.includes('版本較舊'));
 let release; respond = () => new Promise(r => { release = () => r({ ok: true, json: async () => imagePlan }); });
 const flying = $('analyze').click(); assert($('analyze').disabled);
 toVideo.click(); assert(!$('analyze').disabled); assert.equal(out(), videoText);
 const before = requests.length; await $('analyze').click(); assert.equal(requests.length, before); assert($('analysisStatus').textContent.includes('另一個模式')); assert.equal(out(), videoText);
 release(); await flying; assert.equal(out(), videoText);
 toImage.click(); assert(out().includes('貼文圖片製作需求單'));
 const stale = $('analyze').click(); $('title').value = '改了標題'; $('title').listeners.input(); assert(requests.at(-1).signal.aborted); release(); await stale;
 assert($('copy').disabled); assert.equal($('title').value, '改了標題');
 pass('errors keep the draft; in-flight research stays with its own draft; stale results are dropped.');

 const got = [], fake = { codex: { label: 'C', check: async () => '', run: async b => { got.push(b); return run(reply(), [[BE, 'x']]); } } };
 const s = server(fake); await new Promise(r => s.listen(0, '127.0.0.1', r));
 try {
  const base = 'http://127.0.0.1:' + s.address().port;
  const res = await fetch(base + '/api/analyze', { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ media: 'image', mode: 'product', title: 't', facts: 'f', assets: 'SECRET' }) });
  const body = await res.json(); assert.equal(res.status, 200); assert.equal(body.media, 'image'); assert.equal(got[0].media, 'image'); assert(!JSON.stringify(got[0]).includes('SECRET'));
  pass('loopback HTTP carries image requests with a fixture; no live AI result claimed.');
 } finally { s.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
