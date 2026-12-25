import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { mkdirSync } from 'node:fs';

mkdirSync('/tmp/bg-test', { recursive: true });
await build({
  entryPoints: ['src/services/llmClient.ts'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: '/tmp/bg-test/llmClient.mjs',
  logLevel: 'error',
});
const mod = await import(pathToFileURL('/tmp/bg-test/llmClient.mjs').href + '?t=' + Date.now());

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS | ' + name); }
  else { fail++; console.log('FAIL | ' + name + ' :: ' + detail); }
}

const cards = [
  { title: '甲', initialRealm: '凡人', initialAge: 16, initialMaxAge: 80, summary: '一' },
  { title: '乙', initialRealm: '武者·三流', initialAge: 18, initialMaxAge: 86, summary: '二' },
  { title: '丙', initialRealm: '通灵一重·入门', initialAge: 20, initialMaxAge: 150, summary: '三' },
];
const arrText = JSON.stringify(cards);
const fence = String.fromCharCode(96).repeat(3);

function titles(parsed) {
  return Array.isArray(parsed) ? parsed.map((c) => c && c.title).join(',') : String(parsed);
}

check('裸数组', titles(mod.parseBackgroundCardsFromModelText(arrText)) === '甲,乙,丙', titles(mod.parseBackgroundCardsFromModelText(arrText)));
check('think 思考块', titles(mod.parseBackgroundCardsFromModelText('<think>先想一下 [不是数组]</think>\n' + arrText)) === '甲,乙,丙');
check('thought 思考块', titles(mod.parseBackgroundCardsFromModelText('<thought>推理</thought>' + arrText)) === '甲,乙,丙');
check('json 代码块', titles(mod.parseBackgroundCardsFromModelText('说明\n' + fence + 'json\n' + arrText + '\n' + fence + '\n尾巴')) === '甲,乙,丙');
check('代码块优先于前面的杂讯数组', titles(mod.parseBackgroundCardsFromModelText('[1,2]\n' + fence + 'json\n' + arrText + '\n' + fence)) === '甲,乙,丙', titles(mod.parseBackgroundCardsFromModelText('[1,2]\n' + fence + 'json\n' + arrText + '\n' + fence)));
check('cards 包裹', titles(mod.parseBackgroundCardsFromModelText(JSON.stringify({ cards }))) === '甲,乙,丙');
check('backgrounds 包裹', titles(mod.parseBackgroundCardsFromModelText(JSON.stringify({ backgrounds: cards }))) === '甲,乙,丙');
const trailing = '[{"title":"甲","note":"保留,}逗号",},{"title":"乙",},{"title":"丙",},]';
check('尾逗号', titles(mod.parseBackgroundCardsFromModelText(trailing)) === '甲,乙,丙', titles(mod.parseBackgroundCardsFromModelText(trailing)));
check('字符串里的逗号括号不被删', mod.parseBackgroundCardsFromModelText(trailing)?.[0]?.note === '保留,}逗号', JSON.stringify(mod.parseBackgroundCardsFromModelText(trailing)?.[0]));
check('坏格式返回空', mod.parseBackgroundCardsFromModelText('这不是 JSON') == null);

const abort = new Error('The operation was aborted.');
abort.name = 'AbortError';
check('超时', mod.describeBackgroundGenerationFailure(abort) === '接口超时');
check('HTTP 401', mod.describeBackgroundGenerationFailure(new Error('接口请求失败：HTTP 401 · 密钥无效')) === 'HTTP 401');
check('HTTP 403', mod.describeBackgroundGenerationFailure(new Error('Gemini 接口请求失败：HTTP 403 · 拒绝')) === 'HTTP 403');
check('HTTP 429', mod.describeBackgroundGenerationFailure(new Error('接口请求失败：HTTP 429 · 太频繁')) === 'HTTP 429');
check('网络失败', mod.describeBackgroundGenerationFailure(new TypeError('Failed to fetch')) === '网络失败');
check('格式异常', mod.describeBackgroundGenerationFailure(new SyntaxError('Unexpected token < in JSON')) === '返回格式异常');
check('原因不含密钥', !mod.describeBackgroundGenerationFailure(new Error('接口请求失败：HTTP 401 · key=sk-secret-123')).includes('sk-secret'));

const baseConfig = {
  presetId: 'test',
  protocol: 'openai',
  baseUrl: 'https://example.invalid/v1',
  apiKey: 'sk-test-not-real',
  model: 'test-model',
  temperature: 1.2,
  thinkingMode: 'high',
};

function openaiBody(content) {
  return JSON.stringify({ choices: [{ message: { content } }] });
}

const calls = [];
globalThis.fetch = async (url, init) => {
  const body = JSON.parse(init.body);
  calls.push({ url: String(url), body });
  const handler = globalThis.__handler;
  return handler(body, calls.length);
};

globalThis.__handler = () => new Response(openaiBody(fence + 'json\n' + JSON.stringify({ cards }) + '\n' + fence), { status: 200, headers: { 'Content-Type': 'application/json' } });
calls.length = 0;
const ok = await mod.generateBackgroundsWithAI(baseConfig);
check('成功返回 3 张', ok.cards && ok.cards.length === 3 && ok.reason == null, JSON.stringify(ok));
check('请求关闭思考', calls[0]?.body?.reasoning_effort === 'minimal', JSON.stringify(calls[0]?.body?.reasoning_effort));
check('温度降到 0.8', calls[0]?.body?.temperature === 0.8, JSON.stringify(calls[0]?.body?.temperature));

globalThis.__handler = () => new Response('nope', { status: 429 });
const limited = await mod.generateBackgroundsWithAI(baseConfig);
check('429 原因', limited.cards == null && limited.reason === 'HTTP 429', JSON.stringify(limited));

globalThis.__handler = () => new Response('nope', { status: 401 });
const denied = await mod.generateBackgroundsWithAI(baseConfig);
check('401 原因', denied.cards == null && denied.reason === 'HTTP 401', JSON.stringify(denied));

globalThis.__handler = () => { throw new TypeError('Failed to fetch'); };
const net = await mod.generateBackgroundsWithAI(baseConfig);
check('网络原因', net.cards == null && net.reason === '网络失败', JSON.stringify(net));

globalThis.__handler = () => new Response(openaiBody('模型随便说了句话'), { status: 200 });
const bad = await mod.generateBackgroundsWithAI(baseConfig);
check('格式原因', bad.cards == null && bad.reason === '返回格式异常', JSON.stringify(bad));

calls.length = 0;
globalThis.__handler = (body) => {
  if (body.reasoning_effort === 'high') return new Response(openaiBody(arrText), { status: 200 });
  return new Response('bad thinking', { status: 400 });
};
const retried = await mod.generateBackgroundsWithAI(baseConfig);
check('400 后回退成功', retried.cards && retried.cards.length === 3, JSON.stringify({ retried, calls: calls.map(c => ({ effort: c.body.reasoning_effort, temp: c.body.temperature })) }));
check('回退用回原来的思考和温度', calls.some((c) => c.body.reasoning_effort === 'high' && c.body.temperature === 1.2), JSON.stringify(calls.map(c => ({ effort: c.body.reasoning_effort, temp: c.body.temperature, keys: Object.keys(c.body) }))));

const noKey = await mod.generateBackgroundsWithAI({ ...baseConfig, apiKey: '  ' });
check('没填密钥', noKey.cards == null && noKey.reason === '未填写 API Key', JSON.stringify(noKey));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
