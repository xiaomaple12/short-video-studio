'use strict';
// 通用版 v0.3.0 畫面分析測試：網路與模型全部用 mock，不消耗訂閱額度、不連外。
const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path'), os = require('node:os'), { EventEmitter } = require('node:events');
// 先接管 spawn，之後才能用假的子行程檢查正式 provider 的接法（providers.cjs 載入時就取走 spawn）。
const cp = require('node:child_process'), realSpawn = cp.spawn;
let fakeSpawn = null;
cp.spawn = (...a) => (fakeSpawn || realSpawn)(...a);
const frames = require('./frames.cjs'), visual = require('./visual.cjs'), registry = require('./research-server.cjs');
const { server, normalize, parseLookStream, parseLookCodex, claudeLookArgs, codexLookArgs, briefOf, promptFor, schemaFor } = registry;
const pass = m => console.log('PASS: ' + m);
const PAGE = 'https://stacks.cdc.gov/view/cdc/12345', MEDIA = PAGE + '/cdc_12345_DS2.mp4';

// ---- 合成的記錄頁與 MP4 ----
const record = ({ url = PAGE, pd = true, silent = true, links = [MEDIA] } = {}) =>
  `<meta name="citation_title" content="Sample animation" /><meta name="citation_fulltext_html_url" content="${url}" /><meta name="citation_abstract" content="An animation. This video ${silent ? 'has no audio' : 'has narration'}." />`
  + (pd ? '<span class="badge badge rounded-pill badge-primary">Public Domain<img src="x"></span>' : '<p>Public Domain is discussed here</p>')
  + links.map(l => `<a href="${l}">a.mp4</a><a href="${l}">Download</a>`).join('');
const box = (type, ...body) => { const b = Buffer.concat(body), h = Buffer.alloc(8); h.writeUInt32BE(b.length + 8); h.write(type, 4, 'latin1'); return Buffer.concat([h, b]); };
const mp4 = ({ kinds = ['vide'], seconds = 20 } = {}) => {
  const mvhd = Buffer.alloc(100); mvhd.writeUInt32BE(1000, 12); mvhd.writeUInt32BE(seconds * 1000, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom0000')), box('moov', box('mvhd', mvhd), ...kinds.map(k => box('trak', box('mdia', box('hdlr', Buffer.alloc(8), Buffer.from(k), Buffer.alloc(12))))))]);
};
const SHEET = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(64)]);
const times = [1.25, 3.75, 6.25, 8.75, 11.25, 13.75, 16.25, 18.75];
const net = ({ html = record(), video = mp4(), log = [] } = {}) => ({
  log, findFfmpeg: () => 'ffmpeg-mock',
  get: async (url, o) => { log.push({ url, o }); return url === PAGE ? Buffer.from(html) : video; },
  extract: async () => ({ sheet: SHEET, times })
});

// ---- 第一階段研究結果 ----
const raw = {
  frameRefs: [PAGE], notes: '摘要研究筆記', recommendedReason: '原本理由', recommended: 0,
  sources: [{ name: '示範', url: 'https://www.youtube.com/shorts/reference01', kind: 'work', observed: '標題', technique: '分步', fit: '同類', limit: '未觀看' }],
  directions: ['甲', '乙'].map(n => ({ name: n + '方向', why: '適合', difficulty: '低', sound: n + '聲音', shots: [{ time: '0–5 秒', title: n + '開場', description: n + '原始開場' }, { time: '5–20 秒', title: n + '收尾', description: n + '原始收尾' }] }))
};
const seen = [[raw.sources[0].url, '日常'], [PAGE, 'Sample animation public domain no audio']];
const plan = () => normalize(raw, seen);
const answer = (more = {}) => ({
  relevant: true, relevanceReason: '轉場手法可用',
  observations: [{ frame: 3, fact: '越野車在沙漠' }, { frame: 5, fact: '黃色車在叢林' }, { frame: 6, fact: '小船在水面' }],
  techniques: [{ name: '固定主體換背景', frames: [3, 5, 6], apply: '同一角度拍三個場景 http://evil.example/x', limit: '看不出轉場方式' }],
  changes: [{ direction: 1, shot: 0, title: '三景開場', description: '主體固定在中央，依序換三個實拍場景', technique: 0 }],
  recommended: 1, recommendedReason: '抽格顯示固定主體的做法最適合乙', limits: '無法得知動態與節奏', ...more
});
const brief = { mode: 'product', title: '收成', facts: '假資料', format: '直式 9:16｜20–30 秒', voice: '' };
const engineWith = (reply, log = []) => ({ log, look: async (prompt, sheet, signal, schema) => { log.push({ prompt, sheet, signal, schema }); if (reply instanceof Error) throw reply; return typeof reply === 'string' ? reply : JSON.stringify(reply); } });
const enhance = (engine, deps = net(), p = plan(), signal) => visual.enhance({ plan: p, brief, engine, signal, deps });

// 假請求沒有 socket 撐住事件迴圈，整段測試期間保活；結束時清掉。
const alive = setInterval(() => {}, 1000);
(async () => {
  // 網址與權利核對
  for (const u of ['http://stacks.cdc.gov/view/cdc/1', 'https://stacks.cdc.gov.evil.com/view/cdc/1', 'https://evil.com/view/cdc/1', 'https://user@stacks.cdc.gov/view/cdc/1', 'https://stacks.cdc.gov:444/view/cdc/1', 'https://stacks.cdc.gov/view/cdc/1?x=1', 'https://stacks.cdc.gov/view/cdc/1/a.zip', 'https://127.0.0.1/view/cdc/1', 'https://www.youtube.com/shorts/x', 'file:///c:/x', 'x'])
    assert.equal(frames.recordUrl(u), null, u);
  assert.equal(frames.recordUrl(PAGE + '/'), PAGE);
  for (const ip of ['127.0.0.1', '10.1.1.1', '192.168.1.1', '172.16.0.1', '169.254.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1', '2002:7f00:1::', 'not-ip']) assert(!frames.publicIp(ip), ip);
  assert(frames.publicIp('8.8.8.8') && frames.publicIp('2606:4700::1111'));
  assert.equal(frames.readRecord(record(), PAGE).media, MEDIA);
  for (const [bad, why] of [[{ pd: false }, /Public Domain/], [{ silent: false }, /無音訊/], [{ links: [] }, /沒有公開的 mp4/], [{ links: [MEDIA, PAGE + '/cdc_12345_DS9.mp4'] }, /多個/], [{ links: ['https://evil.com/a.mp4'] }, /允許/], [{ links: ['/view/cdc/99/cdc_99_DS2.mp4'] }, /允許/], [{ url: 'https://stacks.cdc.gov/view/cdc/99' }, /不一致/]])
    assert.throws(() => frames.readRecord(record(bad), PAGE), why);
  assert.equal(frames.inspect(mp4()).seconds, 20);
  assert.throws(() => frames.inspect(mp4({ kinds: ['vide', 'soun'] })), /聲音/);
  assert.throws(() => frames.inspect(mp4({ seconds: 600 })), /片長/);
  assert.throws(() => frames.inspect(Buffer.from('PK\x03\x04 zip file')), /./);
  assert.throws(() => frames.inspect(mp4().subarray(0, 60)), /損壞|索引/);
  pass('only the official record path, public IPs, explicit Public Domain + no audio, a single official mp4, video-only tracks.');

  // 下載限制（假的 https.request）
  const fake = ({ status = 200, headers = { 'content-type': 'video/mp4' }, chunks = [Buffer.from('ok')], hang = false, complete = true }) => (u, o, cb) => {
    const req = new EventEmitter(); req.destroy = () => { req.destroyed = true; };
    req.end = () => {
      o.signal.addEventListener('abort', () => req.emit('error', Error('abort')));
      if (hang) return;
      const res = new EventEmitter(); res.statusCode = status; res.headers = headers; res.complete = complete; cb(res);
      for (const c of chunks) if (!req.destroyed) res.emit('data', c);
      if (!req.destroyed) res.emit('end');
    };
    return req;
  };
  const opt = { maxBytes: 10, timeoutMs: 2000, types: ['video/mp4'] };
  assert.equal(String(await frames.get(MEDIA, opt, fake({}))), 'ok');
  let sent; await frames.get(MEDIA, opt, (u, o, cb) => { sent = o; return fake({})(u, o, cb); });
  assert.deepEqual(Object.keys(sent.headers).sort(), ['Accept', 'Accept-Encoding', 'User-Agent']); assert.equal(sent.headers['Accept-Encoding'], 'identity'); assert.equal(sent.lookup, frames.publicLookup); assert.equal(sent.method, 'GET');
  for (const [res, why] of [[{ status: 302 }, /跳轉/], [{ status: 404 }, /404/], [{ headers: { 'content-type': 'application/zip' } }, /類型/], [{ headers: { 'content-type': 'video/mp4', 'content-encoding': 'gzip' } }, /壓縮/], [{ headers: { 'content-type': 'video/mp4', 'content-length': '999' } }, /上限/], [{ chunks: [Buffer.alloc(8), Buffer.alloc(8)] }, /上限/], [{ complete: false }, /中斷/]])
    await assert.rejects(frames.get(MEDIA, opt, fake(res)), why);
  await assert.rejects(frames.get(MEDIA, { ...opt, timeoutMs: 30 }, fake({ hang: true })), /逾時/);
  for (const u of ['https://evil.com/a.mp4', 'http://stacks.cdc.gov/a.mp4', 'https://stacks.cdc.gov:8443/a']) await assert.rejects(frames.get(u, opt, () => { throw Error('must not connect'); }), /允許清單/);
  await new Promise(done => frames.publicLookup('localhost', {}, e => { assert(e); done(); }));
  pass('downloads refuse redirects, other hosts, compression, wrong type, oversize, truncation, timeouts and private DNS answers; no user data in headers.');

  // 第一階段：只收本次搜尋回傳的官方記錄頁
  assert.equal(plan().frameRef, PAGE); assert.equal(plan().sources.length, 1);
  assert.equal(normalize(raw, [seen[0]]).frameRef, undefined);
  assert.equal(normalize({ ...raw, frameRefs: ['https://evil.com/view/cdc/1'] }, [...seen, ['https://evil.com/view/cdc/1', '']]).frameRef, undefined);
  assert.equal(normalize({ ...raw, frameRefs: undefined }, seen).frameRef, undefined);
  assert(schemaFor(briefOf({ mode: 'product', title: 't', facts: 'f' })).required.includes('frameRefs'));
  assert(!('frameRefs' in schemaFor({ media: 'image' }).properties));
  assert(!promptFor(briefOf({ mode: 'product', title: 't', facts: 'f', media: 'image' })).includes('stacks.cdc.gov'));
  pass('a frame reference must be an official record URL returned by this search; image mode unchanged.');

  // 成功：觀察實際改變分鏡、推薦與標示
  const log = [], engine = engineWith(answer(), log), deps = net();
  const ok = await enhance(engine, deps);
  assert.equal(ok.frameStatus, 'analyzed'); assert.equal(ok.recommended, 1); assert.equal(ok.recommendedReason, answer().recommendedReason); assert(!('frameRef' in ok));
  assert.equal(ok.directions[1][2][0][2], '三景開場'); assert(ok.directions[1][2][0][3].includes('依序換三個實拍場景（借鏡抽格 6.25 秒、11.25 秒、13.75 秒：固定主體換背景）'));
  assert.equal(ok.directions[1][2][0][1], '0–5 秒'); assert.equal(ok.directions[1][2][1][3], '乙原始收尾'); assert.equal(ok.directions[0][2][0][3], '甲原始開場');
  assert(ok.notes.startsWith('【觀看範圍】') && ok.notes.includes('8 張靜止抽格') && ok.notes.includes('【已分析實際抽格】Sample animation') && ok.notes.includes('6.25 秒｜越野車在沙漠') && !ok.notes.includes('evil.example'));
  assert.deepEqual(ok.sources, plan().sources); assert.equal(ok.visual.url, PAGE);
  assert.equal(log.length, 1); assert(log[0].sheet === SHEET); assert(log[0].prompt.includes('第3格 6.25 秒') && log[0].prompt.includes('不可聲稱看過整支影片'));
  assert(!/youtube\.com|stacks\.cdc|drive\.google|https?:/.test(log[0].prompt));
  assert.deepEqual(deps.log.map(x => x.url), [PAGE, MEDIA]); assert(!JSON.stringify(deps.log).includes('收成'));
  pass('one extra call; observations change the shots, recommendation and labels; no links, library or copy sent to the media site.');

  const opened = await enhance(engineWith(answer()), net(), normalize(raw, seen, true));
  assert(opened.notes.split('\n')[0].startsWith('【觀看範圍】網路成片來源讀到搜尋結果與部分網頁文字'));

  // 只有摘要時不多呼叫
  const summary = (r, why) => { assert.equal(r.frameStatus, 'summary'); assert(r.notes.includes('【畫面分析】僅有摘要') && why.test(r.notes), r.notes); assert(!r.visual && !('frameRef' in r)); assert.deepEqual(r.directions, plan().directions); assert.equal(r.recommended, 0); assert(!r.notes.includes('已分析實際抽格')); };
  for (const [deps2, why, p] of [
    [net(), /沒有找到可合法抽格/, normalize({ ...raw, frameRefs: [] }, seen)],
    [net({ html: record({ pd: false }) }), /Public Domain/], [net({ html: record({ silent: false }) }), /無音訊/],
    [net({ video: mp4({ kinds: ['vide', 'soun'] }) }), /聲音/],
    [{ ...net(), findFfmpeg: () => null }, /ffmpeg/],
    [{ ...net(), get: async () => { throw Error('檔案超過大小上限'); } }, /上限/],
    [{ ...net(), get: async () => { throw Error('無法連上官方網站'); } }, /無法連上/],
    [{ ...net(), extract: async () => { throw Error('ffmpeg 抽格失敗'); } }, /抽格失敗/]
  ]) { const never = engineWith(answer()); const r = await enhance(never, deps2, p || plan()); summary(r, why); assert.equal(never.log.length, 0); assert(r.notes.includes('沒有多用訂閱分析')); }
  pass('unreadable, unlicensed, oversize, tool-missing and network failures keep the summary result and spend no extra call.');

  // 第二次分析失敗：原結果可用，且不換模型
  for (const [reply, why] of [
    [Error('畫面分析回報失敗（可能是額度或登入問題）'), /額度/], ['我看到了車子', /格式/], [answer({ relevant: false }), /關聯不足/],
    [answer({ observations: [{ frame: 9, fact: 'x' }, { frame: 1, fact: 'y' }, { frame: 2, fact: 'z' }] }), /不存在/],
    [answer({ changes: [] }), /數量/], [answer({ changes: [{ direction: 0, shot: 0, title: 't', description: '新', technique: 0 }] }), /推薦方向/],
    [answer({ changes: [{ direction: 1, shot: 0, title: 't', description: '乙原始開場', technique: 0 }] }), /沒有實際修改/],
    [answer({ recommended: 7 }), /不存在/]
  ]) { const e = engineWith(reply); const r = await enhance(e); summary(r, why); assert.equal(e.log.length, 1); assert(r.notes.includes('已多用 1 次')); }
  const slow = { look: (p, s, signal) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Error('分析已取消。')))) };
  const keep = setTimeout(() => {}, 3000);
  summary(await enhance(slow, { ...net(), budget: 40 }), /逾時/);
  const cancel = new AbortController(); setTimeout(() => cancel.abort(), 40);
  await assert.rejects(enhance(slow, net(), plan(), cancel.signal), /取消/);
  const never = engineWith(answer()), early = new AbortController(); early.abort();
  await assert.rejects(enhance(never, net(), plan(), early.signal), /取消/); assert.equal(never.log.length, 0);
  clearTimeout(keep);
  pass('second-call errors, irrelevant or invalid answers and timeouts fall back honestly; user cancel stops everything.');

  // CLI 接法與權限
  assert.equal(claudeLookArgs[claudeLookArgs.indexOf('--tools') + 1], ''); assert(!claudeLookArgs.includes('WebSearch') && !claudeLookArgs.includes('--allowedTools'));
  assert.equal(codexLookArgs[codexLookArgs.indexOf('--web-search') + 1], 'disabled'); for (const f of ['shell_tool', 'apps', 'plugins', 'multi_agent']) assert(codexLookArgs.includes(f));
  assert.equal(codexLookArgs[codexLookArgs.indexOf('--image') + 1], 'sheet.png'); assert.equal(codexLookArgs[codexLookArgs.indexOf('-s') + 1], 'read-only');
  const lines = a => a.map(JSON.stringify).join('\n'), init = { type: 'system', subtype: 'init', tools: [], mcp_servers: [] }, done = { type: 'result', subtype: 'success', result: '{}' };
  assert.equal(parseLookStream(lines([init, done])), '{}');
  for (const bad of [[done], [{ ...init, tools: ['Bash'] }, done], [init, { type: 'assistant', message: { content: [{ type: 'tool_use' }] } }, done], [init, { ...done, is_error: true }]]) assert.throws(() => parseLookStream(lines(bad)));
  const said = { type: 'item.completed', item: { type: 'agent_message', text: '{}' } }, end = { type: 'turn.completed' };
  assert.equal(parseLookCodex(lines([said, end])), '{}');
  for (const bad of [[said], [end], [{ type: 'item.completed', item: { type: 'command_execution' } }, said, end], [{ type: 'item.started', item: { type: 'web_search' } }, said, end], [{ type: 'turn.failed' }]]) assert.throws(() => parseLookCodex(lines(bad)));
  pass('second call runs without tools, search or connectors, and any tool use voids the answer.');

  // 伺服器：影片才抽格、圖片不抽、取消釋放
  let looks = 0, result;
  const provider = { label: 'C', check: async () => '', run: async () => result(), look: async () => { looks++; return JSON.stringify(answer()); } };
  const app = server({ codex: provider }, net()); await new Promise(r => app.listen(0, '127.0.0.1', r));
  try {
    const u = 'http://127.0.0.1:' + app.address().port;
    const post = async body => (await fetch(u + '/api/analyze', { method: 'POST', headers: { Origin: u, 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'product', title: 't', facts: 'f', ...body }) })).json();
    result = plan; let got = await post({}); assert.equal(got.frameStatus, 'analyzed'); assert.equal(got.engine, 'C'); assert.equal(looks, 1); assert(!('frameRef' in got));
    result = () => normalize({ ...raw, frameRefs: [] }, seen); got = await post({}); assert.equal(got.frameStatus, 'summary'); assert.equal(looks, 1);
    result = plan; got = await post({ media: 'image' }); assert(!got.frameStatus && !got.frameRef); assert.equal(looks, 1);
  } finally { app.close(); }
  let aborted = false;
  const hang = server({ codex: { ...provider, run: async () => plan(), look: (p, s, signal) => new Promise((_, rej) => signal.addEventListener('abort', () => { aborted = true; rej(Error('x')); })) } }, net());
  await new Promise(r => hang.listen(0, '127.0.0.1', r));
  try {
    const u = 'http://127.0.0.1:' + hang.address().port, c = new AbortController();
    const q = fetch(u + '/api/analyze', { method: 'POST', signal: c.signal, headers: { Origin: u, 'Content-Type': 'application/json' }, body: JSON.stringify({ mode: 'product', title: 't', facts: 'f' }) }).then(r => r.json()).catch(() => 'cancelled');
    await new Promise(r => setTimeout(r, 200)); c.abort(); assert.equal(await q, 'cancelled'); await new Promise(r => setTimeout(r, 200)); assert(aborted);
  } finally { hang.close(); }
  pass('server: extra call only for video with a readable reference; cancel during the second call reaches the CLI.');

  // 畫面：交接文字真的改變，摘要與抽格分開標示，草稿分離
  class E { constructor() { this.value = ''; this.textContent = ''; this.checked = false; this.disabled = false; this.dataset = {}; this.children = []; this.attrs = {}; this.listeners = {}; this.classList = { toggle: () => true }; } append(...a) { this.children.push(...a); } replaceChildren() { this.children = []; } setAttribute(k, v) { this.attrs[k] = v; } addEventListener(k, fn) { this.listeners[k] = fn; } click() { if (!this.disabled && this.onclick) return this.onclick(); } }
  const html = fs.readFileSync(path.join(__dirname, 'workstation.html'), 'utf8'), ids = {}, el = id => ids[id] || (ids[id] = new E());
  const media = ['video', 'image'].map(m => Object.assign(new E(), { dataset: { media: m } })), cases = ['record', 'product'].map(c => Object.assign(new E(), { dataset: { case: c } }));
  let reply, copied;
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document: { body: new E(), getElementById: el, querySelectorAll: q => q === '[data-media]' ? media : cases, createElement: () => new E() },
    navigator: { clipboard: { writeText: async t => copied = t } }, URL, Blob, AbortController, location: { protocol: 'http:' }, setTimeout: fn => fn(), localStorage: { getItem: () => null, setItem: () => {} },
    fetch: async u => u === '/api/engines' ? { ok: true, json: async () => [{ id: 'codex', label: 'C', available: true }] } : { ok: true, json: async () => ({ ...reply, engine: 'C' }) }
  });
  el('format').value = '直式 9:16｜20–30 秒'; el('size').value = 'portrait'; el('title').value = '收成'; el('facts').value = '假資料';
  reply = ok; await el('analyze').click();
  assert(el('analysisStatus').textContent.endsWith('已分析實際抽格'));
  const out = el('output').textContent;
  assert(out.includes('實際抽格來源（只看 8 張靜止畫格') && out.includes(PAGE) && out.includes('研究來源（觀看狀態見個別標示）') && out.includes('依序換三個實拍場景（借鏡抽格') && out.includes('故事方向：乙方向') && out.includes('抽格顯示固定主體'));
  assert(el('refList').children[0].textContent.startsWith('【已分析實際抽格') && el('refList').children[1].textContent.startsWith('【公開短影音成片｜未觀看】'));
  await el('copy').onclick(); assert.equal(copied, out);
  media[1].click(); assert.equal(el('refList').children.length, 0); media[0].click(); assert.equal(el('output').textContent, out); assert.equal(el('refList').children.length, 2);
  el('title').value = '改題'; el('title').listeners.input(); assert(el('copy').disabled); assert.equal(el('refList').children.length, 0);
  reply = await enhance(engineWith(answer()), net(), normalize({ ...raw, frameRefs: [] }, seen)); await el('analyze').click();
  assert(el('analysisStatus').textContent.endsWith('僅有摘要')); assert(el('output').textContent.includes('僅有摘要') && !el('output').textContent.includes('實際抽格來源') && !el('output').textContent.includes('已分析實際抽格'));
  pass('handoff and source list change only when frames were really analysed; summary-only is labelled; drafts stay separate.');

  // 正式 provider 的第二階段接法（假子行程，不呼叫模型；沒裝 CLI 的電腦也能跑）
  const { PassThrough } = require('node:stream');
  const calls = [];
  const child = reply => (exe, args, opt) => {
    const p = new EventEmitter(); p.stdout = new PassThrough(); p.stdin = new PassThrough(); p.kill = () => p.emit('close', 1);
    const call = { args, cwd: opt.cwd, input: '', env: opt.env }; calls.push(call);
    p.stdin.on('data', d => call.input += d);
    p.stdin.on('end', () => {
      call.files = Object.fromEntries(fs.readdirSync(opt.cwd).map(f => [f, fs.readFileSync(path.join(opt.cwd, f))]));
      p.stdout.end(reply.map(JSON.stringify).join('\n')); p.stdout.on('end', () => p.emit('close', 0));
    });
    return p;
  };
  process.env.OPENAI_API_KEY = 'dummy-should-be-removed'; process.env.ANTHROPIC_API_KEY = 'dummy-should-be-removed';
  fakeSpawn = child([{ type: 'item.completed', item: { type: 'agent_message', text: 'G' } }, { type: 'turn.completed' }]);
  assert.equal(await registry.providers.codex.look('提示', SHEET, undefined, visual.lookSchema), 'G');
  fakeSpawn = child([{ type: 'system', subtype: 'init', tools: [], mcp_servers: [] }, { type: 'result', subtype: 'success', result: 'C' }]);
  assert.equal(await registry.providers.claude.look('提示', SHEET), 'C');
  fakeSpawn = null;
  const [gpt, claude] = calls;
  assert.deepEqual(gpt.args, codexLookArgs); assert.equal(gpt.input, '提示'); assert(gpt.files['sheet.png'].equals(SHEET));
  const shape = JSON.parse(gpt.files['schema.json']); assert.equal(shape.additionalProperties, false); assert(shape.required.includes('changes') && !JSON.stringify(shape).includes('minLength'));
  assert.deepEqual(claude.args, claudeLookArgs); assert.equal(JSON.parse(claude.input).message.content[0].source.data, SHEET.toString('base64')); assert.deepEqual(claude.files, {});
  for (const c of calls) { assert(!c.env.OPENAI_API_KEY && !c.env.ANTHROPIC_API_KEY); assert(!fs.existsSync(c.cwd)); }
  pass('both providers send the sheet through the CLI with no API key, restricted arguments, and clean up.');

  // ffmpeg 尋找順序與缺少時的退回
  assert.equal(frames.findFfmpeg({ PATH: '', LOCALAPPDATA: '' }), null);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), '抽格 測試 ')), name = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  try {
    for (const v of ['9.4.0.1', '9.10.0.1']) { fs.mkdirSync(path.join(root, 'CapCut', 'Apps', v), { recursive: true }); fs.writeFileSync(path.join(root, 'CapCut', 'Apps', v, name), ''); }
    assert(frames.findFfmpeg({ PATH: '.', LOCALAPPDATA: root }).includes('9.10.0.1'));
    fs.writeFileSync(path.join(root, name), ''); assert.equal(frames.findFfmpeg({ PATH: root, LOCALAPPDATA: root }), path.join(root, name));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  pass('ffmpeg is taken from PATH, else the newest CapCut copy, else reported missing; nothing is installed.');

  // 本機有 ffmpeg 時，用它現場合成影片做真實抽格（不連網、不帶第三方影片）
  const exe = frames.findFfmpeg();
  if (!exe) { console.log('SKIP: real frame extraction (no ffmpeg on PATH and no CapCut); the app shows summary-only on this computer.'); return; }
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-test-'));
  try {
    const make = (file, extra) => cp.execFileSync(exe, ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=360x640:rate=10:duration=8', ...extra, path.join(made, file)], { windowsHide: true });
    make('silent.mp4', ['-c:v', 'mpeg4']);
    make('sound.mp4', ['-f', 'lavfi', '-i', 'sine=duration=8', '-c:v', 'mpeg4', '-c:a', 'aac', '-shortest']);
    const file = fs.readFileSync(path.join(made, 'silent.mp4')), info = frames.inspect(file);
    assert(Math.abs(info.seconds - 8) < 0.2);
    assert.throws(() => frames.inspect(fs.readFileSync(path.join(made, 'sound.mp4'))), /聲音/);
    const count = () => fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('studio-frames-')).length, before = count();
    const got = await frames.extract(file, info.seconds, exe);
    assert.equal(got.times.length, 8); assert.equal(got.sheet.readUInt32BE(16), 4 * 480 + 5 * 8); assert.equal(got.sheet.readUInt32BE(20), 2 * 480 + 3 * 8);
    await assert.rejects(frames.extract(Buffer.from('not a video'), 8, exe), /ffmpeg/);
    const stop = new AbortController(); stop.abort(); await assert.rejects(frames.extract(file, info.seconds, exe, stop.signal), /取消/);
    for (let i = 0; i < 24; i++) { const c = new AbortController(); if (i % 2) setTimeout(() => c.abort(), i * 5); else c.abort(); await frames.extract(file, info.seconds, exe, c.signal).catch(() => {}); }
    assert.equal(count(), before);
    pass('local ffmpeg on a generated clip: silent video gives an 8-frame sheet, a clip with sound is refused, temp files removed.');
  } finally { fs.rmSync(made, { recursive: true, force: true }); }
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => clearInterval(alive));
