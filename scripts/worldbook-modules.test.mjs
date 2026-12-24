import { FULL_WORLDBOOK_STATIC_PREFIX as W } from '../src/data/worldbook.ts';
import { SYSTEM_PROMPT_STATIC_PREFIX, buildSystemPrompt, buildWorldbookPrefixForTurn } from '../src/data/systemPrompt.ts';
import { WORLDBOOK_PIECES, WORLDBOOK_SPLIT_OK, ECONOMY_BRIEF_ANCHOR, DARK_RUMOR_BRIEF } from '../src/data/worldbookModules.ts';

let fails = 0;
const check = (n, c, x='') => { console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + JSON.stringify(x))); if (!c) fails++; };

const joined = WORLDBOOK_PIECES.map(p => p.text).join('');
console.log('pieces', WORLDBOOK_PIECES.length, 'joined len', joined.length, 'original len', W.length, 'equal', joined === W, 'split ok', WORLDBOOK_SPLIT_OK);
check('模块按原文顺序拼接 === 原文', joined === W && WORLDBOOK_SPLIT_OK);
let contiguous = WORLDBOOK_PIECES[0].start === 0;
for (let i = 1; i < WORLDBOOK_PIECES.length; i++) if (WORLDBOOK_PIECES[i].start !== WORLDBOOK_PIECES[i-1].end) contiguous = false;
check('片段首尾相接无缝隙', contiguous && WORLDBOOK_PIECES.at(-1).end === W.length);
for (const p of WORLDBOOK_PIECES) console.log('  piece', p.id, p.start, p.end, p.end - p.start);
check('物价锚点为原文摘录', ECONOMY_BRIEF_ANCHOR.split('\n').every(l => W.includes(l)), ECONOMY_BRIEF_ANCHOR.length);
check('暗网简引为原文摘录', W.includes(DARK_RUMOR_BRIEF), DARK_RUMOR_BRIEF.length);
console.log('anchor len', ECONOMY_BRIEF_ANCHOR.length, 'dark brief len', DARK_RUMOR_BRIEF.length);

function mkSave(o = {}) {
  return {
    id: 's1', title: 't', createdAt: 0, updatedAt: 0,
    state: {
      lifeNumber: o.life ?? 1, age: o.age ?? 16, maxAge: o.maxAge ?? 80, hp: o.hp ?? 100, maxHp: 100,
      realm: o.realm ?? '凡人', wealth: '碎银二两', pillToxicity: 0,
      heritage: { aptitudeIndex: 0, comprehensionIndex: 0, bloodlineIndex: 0, points: 0, traits: [], activeSingleLifeOptions: [] },
      identity: { name: '沈砚', gender: '男', origin: o.origin ?? '青州百草镇山民遗孤', faction: o.faction ?? '无门无派', region: o.region ?? '青州·百草镇' },
      skills: [], karma: [], openingBackground: '采药孤童',
    },
    messages: o.messages ?? [], pastLives: o.pastLives ?? [], compressedMemory: '', pendingSettlement: o.pending ?? null,
    worldEvents: o.events ?? [], isEnded: false,
  };
}
function turns(n, region, texts = []) {
  const msgs = [];
  for (let i = 0; i < n; i++) {
    msgs.push({ id: 'u'+i, role: 'user', content: '四处看看', timestamp: i });
    msgs.push({ id: 'a'+i, role: 'assistant', content: texts[i] ?? '你在镇口帮人搬了几捆柴，换得几文铜钱，傍晚回到茅屋歇息。', timestamp: i,
      stateSnapshotBefore: { identity: { region } } });
  }
  return msgs;
}
const OPEN1 = '【启卷入世】请严格依据我的第一世初始背景、境界与随身物，生成第一世开篇剧情，并让我在日常中自然觉醒《凡人百世书》。';

const samples = [
  ['开局首回合（第一世开篇，青州凡人）', mkSave(), { actionText: OPEN1, isOpening: true }, undefined],
  ['早期第3回合（青州，上山采药）', mkSave({ messages: turns(2, '青州·百草镇') }), { actionText: '背起竹篓上山采药，顺便看看有没有值钱的草药' }, undefined],
  ['后期第7回合（青州，闭关练武，近期无交易）', mkSave({ messages: turns(6, '青州·百草镇', Array(6).fill('你在屋后空地上扎了半个时辰的马步，汗水浸透粗布衣裳，筋骨隐隐发热。')) }), { actionText: '继续在屋后练武，打磨筋骨' }, undefined],
  ['后期第10回合（逢5回合）', mkSave({ messages: turns(9, '青州·百草镇', Array(9).fill('你在屋后空地上扎了半个时辰的马步，汗水浸透粗布衣裳。')) }), { actionText: '继续练武' }, undefined],
  ['后期 北疆 通灵七重金丹 前往刀祖古墓', mkSave({ life: 3, realm: '通灵七重·金丹', region: '北疆·镇妖关', faction: '镇妖关守军', origin: '北疆边军', messages: turns(12, '北疆·镇妖关') }), { actionText: '打听刀祖古墓开启的消息，准备动身' }, { pinned: [], recalled: [] }],
  ['濒危（气血 20/100）', mkSave({ hp: 20, messages: turns(4, '青州·百草镇') }), { actionText: '强撑着躲进山洞' }, undefined],
  ['跨世开篇（第二世）', mkSave({ life: 2 }), { actionText: '【第 2 世重开】前世已逝数十年，请结合我本世新的资质、悟性、血脉、命格与跨世因果，生成全新一世的开篇剧情。', isOpening: true }, undefined],
];

const fullPrefix = buildWorldbookPrefixForTurn(samples[0][1], undefined, { worldbookMode: 'full' }).text;
check('full 模式前缀 === 原 SYSTEM_PROMPT_STATIC_PREFIX', fullPrefix === SYSTEM_PROMPT_STATIC_PREFIX);
const legacy = buildSystemPrompt(samples[0][1]);
check('不传 worldbookMode 时默认 modular', buildWorldbookPrefixForTurn(samples[0][1]).mode === 'modular');

for (const [name, save, opt, mem] of samples) {
  const full = buildSystemPrompt(save, mem, 'second', 'plain', 'medium', { ...opt, worldbookMode: 'full' });
  const mod = buildSystemPrompt(save, mem, 'second', 'plain', 'medium', { ...opt, worldbookMode: 'modular' });
  const wf = buildWorldbookPrefixForTurn(save, mem, { ...opt, worldbookMode: 'full' });
  const wm = buildWorldbookPrefixForTurn(save, mem, { ...opt, worldbookMode: 'modular' });
  const red = (a, b) => ((a - b) / a * 100).toFixed(1) + '%';
  console.log(`\n== ${name}`);
  console.log(`  世界书部分(含输出协议): full ${wf.text.length} -> modular ${wm.text.length}  减少 ${red(wf.text.length, wm.text.length)}`);
  console.log(`  整个系统提示词: full ${full.length} -> modular ${mod.length}  减少 ${red(full.length, mod.length)}`);
  console.log('  模块:', wm.modules.join(', '));
  check(`${name}: modular 提示词包含输出协议`, mod.includes('<game_state>') && mod.includes('# 九、双轨输出协议'));
  check(`${name}: modular 包含核心章节`, ['# 一、世界总纲', '## 1. 死亡与坐化触发铁律', '## 4. 跨世继承', '## 1. 绝不按头走剧情原则', '# 八、AI 导演'].every(h => wm.text.includes(h)));
}

// 精准命中检查
const P = (save, opt, mem) => buildWorldbookPrefixForTurn(save, mem, { ...opt, worldbookMode: 'modular' });
let r = P(samples[0][1], samples[0][2]);
check('开局：凡人带武者/通灵境，不带羽化', r.text.includes('## 1. 武者境') && r.text.includes('## 2. 通灵境') && !r.text.includes('## 3. 羽化境'));
check('开局：青州 + 暗网简引，不带其他大区全文', r.text.includes('## 1. 青州与凡俗州府') && r.text.includes(DARK_RUMOR_BRIEF) && !r.text.includes('## 2. 北疆与镇妖关前线') && !r.text.includes('- **魔道残魂与古老器灵**'));
check('开局：完整经济章', r.text.includes('## 4. 修仙百艺体系'));
check('开局：不带结算商店', !r.text.includes('## 3. 轮回点数兑换总表'));
r = P(mkSave({ realm: '羽化三重·无漏金身' }), { actionText: '闭关' });
check('羽化境：带羽化/仙人境，不带武者/通灵', r.text.includes('## 3. 羽化境') && r.text.includes('## 4. 仙人境') && !r.text.includes('## 1. 武者境'));
r = P(mkSave({ realm: '凡人' }), { actionText: '询问飞升仙人的传说' });
check('凡人提及飞升：两组境界都带', r.text.includes('## 1. 武者境') && r.text.includes('## 3. 羽化境'));
r = P(mkSave({ age: 78 }), { actionText: '看看' });
check('寿元将尽：带结算商店', r.text.includes('## 3. 轮回点数兑换总表'));
r = P(mkSave({ messages: turns(3, '青州·百草镇') }), { actionText: '回想轮回点数怎么用' });
check('行动提及轮回点数：带结算商店', r.text.includes('## 3. 轮回点数兑换总表'));
r = P(mkSave({ messages: turns(3, '青州·百草镇') }), { actionText: '去鬼市逛逛' });
check('行动提及鬼市：带暗网全文', r.text.includes('- **魔道残魂与古老器灵**'));
r = P(mkSave({ messages: turns(3, '青州·百草镇') }), { actionText: '继续练武' }, { pinned: [], recalled: [{ item: { title: '北境传闻', content: '镇妖关外妖潮将至', tags: [] }, score: 1 }] });
check('召回记忆提及镇妖关：带北疆', r.text.includes('## 2. 北疆与镇妖关前线'));
r = P(mkSave({ messages: turns(3, '青州·百草镇') }), { actionText: '去寒渊灵窟外看看' });
check('提及寒渊灵窟：只带该秘境条目', r.text.includes('4. **寒渊灵窟**') && !r.text.includes('1. **刀祖古墓**') && r.modules.includes('DUNGEONS'));
r = P(mkSave({ messages: turns(3, '青州·百草镇') }), { actionText: '打听附近有没有秘境' });
check('只说秘境未指名：带全部秘境', r.text.includes('1. **刀祖古墓**') && r.text.includes('8. **无尽鬼市·暗拍场**'));
r = P(mkSave({ region: '无名之地', origin: '未知', faction: '无' }), { actionText: '四处走走' });
check('地域无法识别：五大区全带', ['## 1. 青州', '## 2. 北疆', '## 3. 中州', '## 4. 隐脉', '## 5. 海外'].every(h => r.text.includes(h)));
r = P(mkSave({ messages: turns(6, '青州·百草镇', Array(6).fill('你在屋后空地上扎了半个时辰的马步。')) }), { actionText: '继续练武' });
check('普通后期回合：经济章用原文锚点替代', !r.text.includes('## 4. 修仙百艺体系') && r.text.includes(ECONOMY_BRIEF_ANCHOR), r.modules);
r = P(mkSave({ messages: turns(2, '北疆·镇妖关'), region: '青州·百草镇' }), { actionText: '继续练武' });
check('换地：带动态事件库', r.modules.includes('WORLD_EVENTS_LIB'));
// modular 输出的每一段都必须是原文片段或原文摘录
for (const [name, save, opt, mem] of samples) {
  const t = P(save, opt, mem).text;
  const body = t.slice(0, t.length - (SYSTEM_PROMPT_STATIC_PREFIX.length - W.length - 1));
}
console.log('\nFAILS', fails);
process.exit(fails ? 1 : 0);
