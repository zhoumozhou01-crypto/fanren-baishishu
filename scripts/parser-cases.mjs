// 解析器单元测试：node scripts/parser-cases.mjs
import { parseGameResponse, stripGameStateForDisplay } from '../src/services/streamParser.ts';

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log('PASS | ' + name); }
  else { fail++; console.log('FAIL | ' + name + ' :: ' + detail); }
}
const F = String.fromCharCode(96).repeat(3);
const narrative = '山风穿林，你缓步踏入坊市。\n\n摊主笑道：“客官，看看这卷残图？”';
const J = '{"ageDelta": 1, "hp": 90, "realm": "武者·三流", "choices": ["继续"]}';

function finalCase(name, raw, hp = 90) {
  const r = parseGameResponse(raw);
  check(name + '：最终解析', !r.parseWarning && r.payload?.hp === hp && r.narrative === narrative, JSON.stringify(r));
  const d = stripGameStateForDisplay(raw);
  check(name + '：流式隐藏', d === narrative && !d.includes('ageDelta'), JSON.stringify(d));
}

finalCase('标准 <game_state>...</game_state>', narrative + '\n<game_state>\n' + J + '\n</game_state>');
finalCase('[game_state]...[/game_state]', narrative + '\n[game_state]\n' + J + '\n[/game_state]');
finalCase('[game_state]...</game_state>（混用闭合）', narrative + '\n[game_state]\n' + J + '\n</game_state>');
finalCase('【game_state】...【/game_state】', narrative + '\n【game_state】\n' + J + '\n【/game_state】');
finalCase('【game_state】...[/game_state]（混用闭合）', narrative + '\n【game_state】\n' + J + '\n[/game_state]');
finalCase('<game_state>...[/game_state]（混用闭合）', narrative + '\n<game_state>\n' + J + '\n[/game_state]');
finalCase('[GAME_STATE] ... [/GAME_STATE]（大写）', narrative + '\n[GAME_STATE]\n' + J + '\n[/GAME_STATE]');
finalCase('【 Game_State 】...【 / game_state 】（空白与大小写）', narrative + '\n【 Game_State 】\n' + J + '\n【 / game_state 】');
finalCase('[ game_state ]...[ /game_state ]', narrative + '\n[ game_state ]\n' + J + '\n[ /game_state ]');
finalCase('［game_state］...［/game_state］（全角方括号）', narrative + '\n［game_state］\n' + J + '\n［/game_state］');
finalCase('[game_state] 缺失闭合', narrative + '\n[game_state]\n' + J);
finalCase('【game_state】 缺失闭合', narrative + '\n【game_state】\n' + J);
finalCase('[game_state] 内包裹代码块', narrative + '\n[game_state]\n' + F + 'json\n' + J + '\n' + F + '\n[/game_state]');
finalCase('【game_state】 内包裹代码块且缺失闭合', narrative + '\n【game_state】\n' + F + 'json\n' + J + '\n' + F);
finalCase('标签外包裹代码块 [game_state]', narrative + '\n' + F + 'json\n[game_state]\n' + J + '\n[/game_state]\n' + F);
finalCase('标签外包裹代码块 【game_state】', narrative + '\n' + F + '\n【game_state】\n' + J + '\n【/game_state】\n' + F);
finalCase('[game_state] 内尾随逗号 + 中文标点', narrative + '\n[game_state]\n｛“hp”：88，“realm”：“凡人”，｝\n[/game_state]', 88);

// 流式半截起始标签
for (const tail of ['<', '<g', '<game_st', '[', '[g', '[ga', '[game_', '[game_state', '[ game_', '[GAME_', '【', '【g', '【game_', '【 game_', '【GAME_STATE', '［game_']) {
  const d = stripGameStateForDisplay(narrative + '\n' + tail);
  check('流式半截前缀 ' + JSON.stringify(tail) + ' 被隐藏', d === narrative, JSON.stringify(d));
}
{
  const d = stripGameStateForDisplay(narrative + '\n' + F + 'json\n[game_');
  check('流式半截前缀前的代码块围栏一并隐藏', d === narrative, JSON.stringify(d));
}
// 流式中 JSON 输出一半
for (const open of ['[game_state]', '【game_state】', '[game_state]\n' + F + 'json']) {
  const d = stripGameStateForDisplay(narrative + '\n' + open + '\n{"ageDelta": 1, "hp": 9');
  check('流式输出一半 JSON（' + JSON.stringify(open) + '）不泄露', d === narrative, JSON.stringify(d));
}

// 正文正常方括号不误伤
for (const txt of ['你取出一枚【筑基丹】，吞入腹中。', '他自称来自【青云宗】', '你望向【青云宗】的山门，心中一凛。', '备注[注1]见下文', '他低声道：「走吧」', '你看到一块石碑【']) {
  const d = stripGameStateForDisplay(txt);
  // 末尾孤立 "【" 属于可能的标签起始前缀，流式期间暂时隐藏是允许的
  const expected = txt.endsWith('【') ? txt.slice(0, -1) : txt;
  check('正文方括号不误隐藏 ' + JSON.stringify(txt), d === expected, JSON.stringify(d));
  const r = parseGameResponse(txt + '\n<game_state>\n' + J + '\n</game_state>');
  check('最终正文保留方括号 ' + JSON.stringify(txt), r.narrative === txt, JSON.stringify(r.narrative));
}
{
  const txt = '你取出一枚【筑基丹】，又翻开[残卷]。';
  const r = parseGameResponse(txt + '\n[game_state]\n' + J + '\n[/game_state]');
  check('方括号变体下最终正文保留【筑基丹】[残卷]', r.narrative === txt && r.payload?.hp === 90, JSON.stringify(r));
}

// 解析失败时 rawTail 从最后一个变体起始标签开始
for (const open of ['<game_state>', '[game_state]', '【game_state】', '[GAME_STATE]']) {
  const raw = narrative + '\n' + open + '\n这里不是 JSON，完全损坏 %%%';
  const r = parseGameResponse(raw);
  check('损坏内容 rawTail 从 ' + open + ' 开始', r.parseWarning && typeof r.rawTail === 'string' && r.rawTail.startsWith(open), JSON.stringify(r));
  check('损坏内容正文不泄露 ' + open, !r.narrative.includes('%%%') && r.narrative === narrative, JSON.stringify(r.narrative));
}


// event_updates 解析
{
  const raw = narrative + '\n<game_state>\n' + JSON.stringify({ hp: 90, event_updates: { add: [{ title: '西山荒庙昨夜冒青光', summary: '半夜冒青光', location: '西山', category: '机缘', risk: '高' }], resolve: ['旧事件'] } }) + '\n</game_state>';
  const r = parseGameResponse(raw);
  check('event_updates 随 <game_state> 解析保留', !r.parseWarning && r.payload?.event_updates?.add?.[0]?.title === '西山荒庙昨夜冒青光' && r.payload?.event_updates?.resolve?.[0] === '旧事件', JSON.stringify(r.payload));
}
{
  const raw = '[game_state]\n{"hp": 91, "event_updates": {"add": [{"title": "黑市地摊现残缺阵盘"}],}}\n[/game_state]';
  const r = parseGameResponse(narrative + '\n' + raw);
  check('方括号标签 + 尾随逗号下 event_updates 保留', r.payload?.event_updates?.add?.[0]?.title === '黑市地摊现残缺阵盘', JSON.stringify(r.payload));
}
{
  const { applyEventUpdates, rollbackWorldEventsByTurnId, archiveEventsForNewLife } = await import('../src/services/worldEvents.ts');
  let res = applyEventUpdates([], { add: [
    { title: '黑市地摊现残缺阵盘', category: '机缘', risk: '高' },
    { title: '码头帮派火并', category: '险情', risk: '低' },
    { title: '黑市地摊现残缺阵盘' },
  ] }, { turnId: 't1', lifeNumber: 1, location: '青石镇' });
  check('事件新增：中文分类/风险映射、地点缺省、同标题去重', res.events.length === 2 && res.added[0].category === 'opportunity' && res.added[0].risk === '高险' && res.added[1].category === 'danger' && res.added[1].risk === '低险' && res.added[0].location === '青石镇' && res.added[1].summary.length > 0, JSON.stringify(res.events));
  res = applyEventUpdates(res.events, { resolve: ['码头帮派火并'], add: [{ title: '药铺悬赏寻止血草', category: '委托' }] }, { turnId: 't2', lifeNumber: 1, location: '青石镇' });
  const dock = res.events.find(e => e.title === '码头帮派火并');
  check('事件了结：按标题标记 resolved 并记录 resolvedTurnId', dock.status === 'resolved' && dock.resolvedTurnId === 't2' && res.events.filter(e => e.status === 'active').length === 2, JSON.stringify(res.events.map(e => [e.title, e.status])));
  let rb = rollbackWorldEventsByTurnId(res.events, 't2');
  check('事件回滚：删除本回合新增、恢复被了结事件', !rb.some(e => e.title === '药铺悬赏寻止血草') && rb.find(e => e.title === '码头帮派火并').status === 'active' && !rb.find(e => e.title === '码头帮派火并').resolvedTurnId, JSON.stringify(rb.map(e => [e.title, e.status])));
  const byId = applyEventUpdates(rb, { resolve: [rb[0].id] }, { turnId: 't3', lifeNumber: 1, location: 'x' });
  check('事件了结：按 ID 匹配', byId.resolved.length === 1);
  const arch = archiveEventsForNewLife(rb);
  check('跨世归档：旧世 active 标为 dismissed', arch.every(e => e.status !== 'active'));
}

// 威胁词标题强制归为 danger
{
  const { applyEventUpdates, isDangerWorldEvent } = await import('../src/services/worldEvents.ts');
  const titles = ['青云宗悬赏追杀', '城门口贴出通缉令', '黑风寨追缉令', '血衣楼围杀令', '身中隐毒即将毒发', '仇家找上门', '暗夜刺杀令', '有人雇凶暗杀', '血债索命', '官府追捕令', '山道遭人堵截'];
  const cats = ['rumor', 'opportunity', 'commission', 'realm', '传闻', '机缘'];
  const res = applyEventUpdates([], titles.map((t, i) => ({ title: t, category: cats[i % cats.length], summary: '说明' })), { turnId: 'td', lifeNumber: 1, location: '青石镇' });
  // 上限为 3，分批应用以绕开名额限制
  const all = [];
  for (let i = 0; i < titles.length; i++) {
    const one = applyEventUpdates([], [{ title: titles[i], category: cats[i % cats.length], summary: '说明' }], { turnId: 'td' + i, lifeNumber: 1, location: '青石镇' });
    all.push(one.added[0]);
  }
  check('威胁词标题：无论原分类为何都强制归为 danger', all.every(e => e && e.category === 'danger'), JSON.stringify(all.map(e => [e && e.title, e && e.category])));
  const plain = applyEventUpdates([], [{ title: '西山荒庙冒青光', category: 'rumor' }], { turnId: 'tp', lifeNumber: 1, location: '青石镇' });
  check('非威胁标题：分类保持原样', plain.added[0].category === 'rumor');
  check('历史存档：标题含威胁词的非 danger 旧事件也视为险情', isDangerWorldEvent({ title: '青云宗悬赏追杀', category: 'rumor' }) && isDangerWorldEvent({ title: '某事', category: 'danger' }) && !isDangerWorldEvent({ title: '西山荒庙冒青光', category: 'rumor' }));
  void res;
}

// 死亡/轮回标记与三出口铁律
{
  for (const [k, body] of [['triggerReincarnation', '{"hp": 0, "triggerReincarnation": true}'], ['trigger_reincarnation', '{"hp": 0, "trigger_reincarnation": true}'], ['is_dead', '{"hp": 0, "is_dead": true}']]) {
    const r = parseGameResponse(narrative + '\n<game_state>\n' + body + '\n</game_state>');
    check('轮回标记兼容 ' + k + '：hp 0 且 triggerReincarnation 为 true', !r.parseWarning && r.payload?.hp === 0 && r.payload?.triggerReincarnation === true, JSON.stringify(r.payload));
  }
  const { buildActiveEventsContext, hasActiveDangerEvents, THREE_EXITS_TAIL_REMINDER } = await import('../src/services/worldEvents.ts');
  const danger = [{ id: 'e1', title: '青云宗悬赏追杀', summary: 's', location: '镇上', category: 'danger', risk: '高险', status: 'active', lifeNumber: 1, createdAt: 0 }];
  const opp = [{ ...danger[0], title: '高阶秘境即将开启', category: 'opportunity', risk: '中险' }];
  const c1 = buildActiveEventsContext(danger, 1), c0 = buildActiveEventsContext([], 1);
  check('动态提示词含三出口铁律（有活跃事件）', c1.includes('三出口铁律') && c1.includes('允许真跑掉') && c1.includes('允许真摆平') && c1.includes('允许痛快真死') && c1.includes('triggerReincarnation: true'));
  check('动态提示词含三出口铁律（无活跃事件）', c0.includes('三出口铁律'));
  check('高危判定：险情为真、普通机缘为假', hasActiveDangerEvents(danger, 1) && !hasActiveDangerEvents(opp, 1) && !hasActiveDangerEvents(danger, 2));
  check('末尾轻提醒含三出口叮嘱', THREE_EXITS_TAIL_REMINDER.includes('三出口') && THREE_EXITS_TAIL_REMINDER.includes('triggerReincarnation: true'));
}

// 三出口叮嘱触发条件扩大 / 高危因果兜底 / 临终禁写结算点数
{
  const W = await import('../src/services/worldEvents.ts');
  const danger = [{ id: 'e1', title: '青云宗悬赏追杀', summary: 's', location: '镇上', category: 'danger', risk: '高险', status: 'active', lifeNumber: 1, createdAt: 0 }];
  const opp = [{ ...danger[0], title: '高阶秘境即将开启', category: 'opportunity', risk: '中险' }];
  const highRisk = [{ ...danger[0], title: '古洞禁制松动', category: 'opportunity', risk: '高险' }];
  const base = { lifeNumber: 1, hp: 100, maxHp: 100, actionText: '去坊市逛逛', karma: [] };
  const f = (o) => W.shouldAppendThreeExitsReminder({ ...base, ...o });
  check('三出口触发①：活跃 danger 事件', f({ events: danger }));
  check('三出口触发①：活跃高险事件', f({ events: highRisk }));
  check('三出口触发①：威胁词归类的险情（标题含通缉、分类 rumor）', f({ events: [{ ...danger[0], title: '城门口贴出通缉令', category: 'rumor', risk: '中险' }] }));
  check('三出口触发②：karma 含威胁词', ['被青云宗追杀', '遭官府通缉', '身上有悬赏', '储物袋失窃', '黑风寨围杀', '仇家上门'].every(t => f({ karma: [{ title: t, detail: '' }] })));
  check('三出口触发②：已了结的威胁因果不触发', !f({ karma: [{ title: '被青云宗追杀', resolved: true }] }));
  check('三出口触发③：hp < 50%', f({ hp: 49 }) && !f({ hp: 50 }));
  check('三出口触发③：maxHp 为 0 不触发', !f({ hp: 0, maxHp: 0 }));
  check('三出口触发③：本回合逃跑/脱身行动', ['转身就逃', '快跑', '从后门溜走', '撤出坊市', '遁走', '甩开身后的人', '设法脱身', '躲进山洞', '藏起来', '换装', '易容改扮', '隐姓埋名', '离开此地', '走为上策'].every(a => f({ actionText: a })));
  check('三出口：正常安全状态不触发', !f({ events: opp, karma: [{ title: '与药铺掌柜结缘' }] }) && !f({}));
  check('三出口叮嘱强调远遁换装后严禁异地刷追兵', W.THREE_EXITS_TAIL_REMINDER.includes('严禁在偏僻异地强行刷出追兵或熟人认出') && W.THREE_EXITS_RULE.includes('严禁在偏僻异地强行刷出追兵或熟人认出'));
  check('死亡约束：三出口出口3附近禁止正文写总评与轮回点数', W.THREE_EXITS_RULE.includes('严禁在正文中自行写出「总评：XX」或「获得 XX 轮回点数」') && W.THREE_EXITS_RULE.includes('轮回结算阁'));
  check('提示词：大麻烦必须写入 event_updates.add 归为 danger', W.buildActiveEventsContext([], 1).includes('只要剧情出现追杀、通缉、悬赏、中毒等大麻烦，必须写入 event_updates.add（归为 danger）'));

  const ctx = { turnId: 'tk', lifeNumber: 1, location: '青石镇' };
  const prevK = [{ title: '与药铺掌柜结缘', detail: '旧因果' }];
  const newK = [...prevK, { title: '青云宗追杀令', detail: '你杀了青云宗外门弟子，青云宗已下令追杀你。' }];
  let r0 = W.applyEventUpdates([], undefined, ctx);
  let fb = W.fallbackDangerFromNewKarma(r0.events, r0.added, prevK, newK, ctx);
  check('兜底：高危新因果且无新增事件时生成 danger 险情', fb && fb.category === 'danger' && fb.title === '青云宗追杀令' && fb.summary.includes('青云宗已下令追杀你') && fb.sourceTurnId === 'tk' && fb.createdTurnId === 'tk' && W.isDangerWorldEvent(fb), JSON.stringify(fb));
  const withFb = [...r0.events, fb];
  const rbk = W.rollbackWorldEventsByTurnId(withFb, 'tk');
  check('兜底：撤回该回合时干净回滚', rbk.length === 0, JSON.stringify(rbk));
  const rAdd = W.applyEventUpdates([], { add: [{ title: '高阶秘境即将开启', category: 'opportunity' }] }, ctx);
  check('兜底：本回合已有 event_updates.add 时不重复生成', W.fallbackDangerFromNewKarma(rAdd.events, rAdd.added, prevK, newK, ctx) === null);
  const three = ['事件甲', '事件乙', '事件丙'].map((t, i) => ({ id: 'x' + i, title: t, summary: 's', location: '镇上', category: 'opportunity', risk: '中险', status: 'active', lifeNumber: 1, createdAt: 0 }));
  check('兜底：活跃满 3 条时不突破上限', W.fallbackDangerFromNewKarma(three, [], prevK, newK, ctx) === null);
  check('兜底：普通无威胁新因果不误触发', W.fallbackDangerFromNewKarma([], [], prevK, [...prevK, { title: '欠王掌柜三两银子', detail: '买药赊账' }], ctx) === null);
  check('兜底：早已存在的旧威胁因果不重复触发', W.fallbackDangerFromNewKarma([], [], newK, newK, ctx) === null);
  const existSame = [{ ...three[0], title: '青云宗追杀令', category: 'danger' }];
  check('兜底：活跃事件已有同标题时不重复', W.fallbackDangerFromNewKarma(existSame, [], prevK, newK, ctx) === null);
  check('兜底：karma 字段写法（字符串条目）也识别', (() => { const x = W.fallbackDangerFromNewKarma([], [], [], ['遭黑风寨围杀'], ctx); return x && x.category === 'danger'; })());

  const pr = parseGameResponse(narrative + '\n<game_state>\n' + JSON.stringify({ hp: 90, karma: [{ title: '遭官府通缉', detail: 'd' }] }) + '\n</game_state>');
  const pr2 = parseGameResponse(narrative + '\n<game_state>\n' + JSON.stringify({ hp: 90, karma_add: ['遭黑风寨围杀'] }) + '\n</game_state>');
  check('karma / karma_add 字段写法归一为 addKarma（新旧差集可用）', pr.payload?.addKarma?.[0]?.title === '遭官府通缉' && pr2.payload?.addKarma?.[0] === '遭黑风寨围杀', JSON.stringify([pr.payload, pr2.payload]));
}

// 写实因果逻辑：救援 / 分阶伤害 / 战利品
{
  const W = await import('../src/services/worldEvents.ts');
  for (const [label, ctx] of [['有活跃事件', W.buildActiveEventsContext([{ id: 'e1', title: '青云宗悬赏追杀', summary: 's', location: '镇上', category: 'danger', risk: '高险', status: 'active', lifeNumber: 1, createdAt: 0 }], 1)], ['无活跃事件', W.buildActiveEventsContext([], 1)]]) {
    check('写实规则①救援（' + label + '）', ctx.includes('严禁为了保命凭空刷出「长老/高手千钧一发天降救场」') && ctx.includes('按真实距离与战局判断') && ctx.includes('被强敌缠身或距离过远') && ctx.includes('未必能毫发无伤保住主角'));
    check('写实规则②分阶伤害（' + label + '）', ctx.includes('同阶或小阶差距') && ctx.includes('伤势累积') && ctx.includes('悬殊大境差距') && ctx.includes('直接重创垂死或当场陨落') && ctx.includes('绝不强行锁血拖延'));
    check('写实规则③战利品身家（' + label + '）', ctx.includes('几两至几十两银子') && ctx.includes('5~40 块下品灵石') && ctx.includes('严禁一战爆出数百灵石') && ctx.includes('按宗门规矩上交换取功劳'));
    check('三出口主干与临终禁写结算保留（' + label + '）', ctx.includes('三出口铁律') && ctx.includes('严禁在偏僻异地强行刷出追兵或熟人认出') && ctx.includes('严禁在正文中自行写出「总评：XX」或「获得 XX 轮回点数」'));
  }
  const t = W.THREE_EXITS_TAIL_REMINDER;
  check('高危末尾叮嘱含写实救援/分阶伤害/身家提醒', t.includes('救援按真实距离与牵制判断，勿凭空天降救场') && t.includes('同阶小阶先重伤累积、悬殊大境可直接重创或陨落，气血归零不锁血') && t.includes('通灵一二重仅 5~40 块下品灵石') && t.includes('宗门重宝按规上交换功劳'));
  check('高危末尾叮嘱保留三出口与异地禁刷追兵', t.includes('遇追杀围堵须守三出口') && t.includes('严禁在偏僻异地强行刷出追兵或熟人认出'));
  check('高危末尾叮嘱触发条件不变：安全状态不触发', !W.shouldAppendThreeExitsReminder({ events: [], lifeNumber: 1, karma: [], hp: 100, maxHp: 100, actionText: '去坊市逛逛' }));
}


// ── 人物志（NPC 羁绊、好感度、撤回回滚、跨世演进、立绘拼词与导出剥离） ──
{
  const N = await import('../src/services/npcBook.ts');

  // 1. <game_state> 解析保留 npc_updates（数组写法 & 对象 upsert 写法）
  const pArr = parseGameResponse(
    '你在回春堂遇见了李老倌。\n<game_state>{"age":19,"npc_updates":[{"name":"李老倌","title":"回春堂掌柜","affinityDelta":15}]}</game_state>'
  );
  check('npc_updates 数组随 <game_state> 解析保留', Array.isArray(pArr.payload?.npc_updates) && pArr.payload.npc_updates[0].name === '李老倌');

  const pObj = parseGameResponse(
    '你与周执事结仇。\n[game_state]{"age":19,"npc_updates":{"upsert":[{"name":"周执事","affinity_delta":-40}]}}[/game_state]'
  );
  check('npc_updates 对象 upsert 写法解析保留', Boolean(pObj.payload?.npc_updates?.upsert?.[0]?.name === '周执事'));

  // 2. 六阶好感度关系映射与钳制
  check('好感钳制 -100..+100', N.clampAffinity(-999) === -100 && N.clampAffinity(999) === 100 && N.clampAffinity(12.6) === 13);
  check('六阶关系：-100~-60 不死不休', N.getAffinityTier(-100).label === '不死不休' && N.getAffinityTier(-60).label === '不死不休');
  check('六阶关系：-59~-20 敌视戒备', N.getAffinityTier(-59).label === '敌视戒备' && N.getAffinityTier(-20).label === '敌视戒备');
  check('六阶关系：-19~+19 萍水相逢', N.getAffinityTier(-19).label === '萍水相逢' && N.getAffinityTier(0).label === '萍水相逢' && N.getAffinityTier(19).label === '萍水相逢');
  check('六阶关系：+20~+59 颇有好感', N.getAffinityTier(20).label === '颇有好感' && N.getAffinityTier(59).label === '颇有好感');
  check('六阶关系：+60~+89 生死之交', N.getAffinityTier(60).label === '生死之交' && N.getAffinityTier(89).label === '生死之交');
  check('六阶关系：+90~+100 倾心托命', N.getAffinityTier(90).label === '倾心托命' && N.getAffinityTier(100).label === '倾心托命');

  // 3. 建档、好感增减、撤回精准回滚
  const t1 = N.applyNpcUpdates(
    [],
    [
      { name: '李老倌', title: '回春堂掌柜', gender: '男', realm: '凡人', appearance: '灰布长衫', affinityDelta: 15, summary: '初遇赠药' },
      { name: '周执事', title: '紫衣门执事', gender: '男', realm: '通灵二重', appearance: '紫纹黑袍', affinityDelta: -35, summary: '暗中盯梢' },
    ],
    { turnId: 'turn-1', lifeNumber: 1 }
  );
  check('NPC 建档：新增 2 人且生成变动胶囊', t1.npcs.length === 2 && t1.changes.length === 2 && t1.npcs[0].affinity === 15 && t1.npcs[1].affinity === -35);

  const t2 = N.applyNpcUpdates(
    t1.npcs,
    [
      { name: '李老倌', affinityDelta: 15, summary: '再访得赠金疮药' },
      { name: '林青婉', title: '青云宗弟子', gender: '女', realm: '聚气三层', affinityDelta: 25, summary: '同路除妖' },
    ],
    { turnId: 'turn-2', lifeNumber: 1 }
  );
  const liAfterT2 = t2.npcs.find((x) => x.name === '李老倌');
  check('NPC 更新：李老倌好感累加至 +30（颇有好感）且新增林青婉', t2.npcs.length === 3 && liAfterT2?.affinity === 30 && N.getAffinityTier(liAfterT2.affinity).label === '颇有好感');
  check('变动胶囊文案含姓名与关系阶梯', t2.changes.some((c) => N.formatNpcChangePill(c).includes('李老倌') && N.formatNpcChangePill(c).includes('+15')));

  const rolledBack = N.rollbackNpcsByTurnId(t2.npcs, 'turn-2');
  const liAfterRollback = rolledBack.find((x) => x.name === '李老倌');
  check('撤回回滚：删除 turn-2 新增林青婉，并将李老倌精准回滚至 +15', rolledBack.length === 2 && !rolledBack.some((x) => x.name === '林青婉') && liAfterRollback?.affinity === 15 && liAfterRollback?.summary === '初遇赠药');

  // 4. 跨世演进：凡人自然老死，高阶修士在世留存
  const evolved = N.evolveNpcsForNewLife(t1.npcs, 2);
  const liNext = evolved.find((x) => x.name === '李老倌');
  const zhouNext = evolved.find((x) => x.name === '周执事');
  check('跨世演进：凡人 NPC 随岁月自然故去', liNext?.status === 'dead');
  check('跨世演进：通灵以上修士仍在世可跨世重逢', zhouNext?.status === 'alive');

  // 5. 动态上下文包含人物志与演戏指令
  const npcCtx = N.buildNpcsContext(t1.npcs, 1);
  check('动态上下文含人物志清单与按好感演戏指令', npcCtx.includes('李老倌') && npcCtx.includes('周执事') && npcCtx.includes('npc_updates'));

  // 6. 主角与 NPC 立绘自动拼词
  const heroPrompt = N.buildProtagonistPortraitPrompt(
    {
      lifeNumber: 1,
      age: 18,
      realm: '凡人',
      identity: { name: '周尘', gender: '男', origin: '落魄药童', faction: '散修', region: '青阳镇' },
      skills: [{ id: 's1', category: '随身物', name: '残缺青铜镜', level: '凡品' }],
    },
    '东方古典暗黑仙侠水墨厚涂立绘'
  );
  check('主角立绘自动拼词包含画风、性别、年龄、境界、出身与随身物', heroPrompt.includes('东方古典暗黑仙侠水墨厚涂立绘') && heroPrompt.includes('18岁') && heroPrompt.includes('落魄药童') && heroPrompt.includes('残缺青铜镜'));

  const npcPrompt = N.buildNpcPortraitPrompt(t1.npcs[0], '水墨厚涂');
  check('NPC 立绘自动拼词包含姓名身份与外貌衣着', npcPrompt.includes('水墨厚涂') && npcPrompt.includes('回春堂掌柜') && npcPrompt.includes('灰布长衫'));

  // 7. 导出存档剥离大图与 imageKey
  const stripped = N.stripPortraitsForExport({
    id: 'save-1',
    npcs: [{ ...t1.npcs[0], imageKey: 'save-1:npc:1', portraitDataUrl: 'data:image/webp;base64,AAA' }],
  });
  check('导出存档默认剥离立绘二进制 dataURL，保留人物元数据与轻量 imageKey', stripped.npcs[0].name === '李老倌' && stripped.npcs[0].imageKey === 'save-1:npc:1' && stripped.npcs[0].portraitDataUrl === undefined);
}


// ── NovelAI / FLUX 英文 Tag 提示词 & 默认画风前缀去「暗黑」迁移 ──
{
  const N = await import('../src/services/npcBook.ts');
  const I = await import('../src/services/imageGenClient.ts');
  const OLD = '东方古典暗黑仙侠水墨厚涂立绘，精致古风服饰，氛围光影，无文字水印';
  const NEW = I.DEFAULT_IMAGE_GEN_CONFIG.stylePrompt;
  check('新默认画风前缀不含「暗黑」且含清冷仙侠光影/五官清晰/柔和轮廓光', !NEW.includes('暗黑') && NEW.includes('清冷仙侠光影') && NEW.includes('五官清晰') && NEW.includes('柔和轮廓光'));

  const fs = await import('node:fs');
  const storageSrc = fs.readFileSync(new URL('../src/services/storage.ts', import.meta.url), 'utf8');
  check('storage.ts 的 loadApiConfig 对 localStorage 中的 stylePrompt 调用迁移函数', /stylePrompt: migrateStylePrompt\(parsed\?\.imageGen\?\.stylePrompt/.test(storageSrc));
  check('旧默认画风前缀加载时自动迁移为新默认', I.migrateStylePrompt(OLD) === NEW && I.migrateStylePrompt('  ' + OLD + ' ') === NEW);
  check('用户自定义画风前缀加载时保留不动', I.migrateStylePrompt('赛博水墨，霓虹古风') === '赛博水墨，霓虹古风' && I.migrateStylePrompt('') === NEW && I.migrateStylePrompt(undefined) === NEW);
  check('resolveImageGenConfig 同样迁移旧默认前缀', I.resolveImageGenConfig({ imageGen: { stylePrompt: OLD } }).stylePrompt === NEW && I.resolveImageGenConfig({ imageGen: { stylePrompt: '我的画风' } }).stylePrompt === '我的画风');

  check('Tag 模型判定不区分大小写匹配 nai/novelai/flux', I.isTagStyleImageModel('nai-diffusion-4.5-full') && I.isTagStyleImageModel('NovelAI-V4.5') && I.isTagStyleImageModel('black-forest-labs/FLUX.1-schnell') && !I.isTagStyleImageModel('Kwai-Kolors/Kolors') && !I.isTagStyleImageModel('gpt-image-1'));

  const hero = { lifeNumber: 1, age: 18, realm: '凡人', identity: { name: '周尘', gender: '男', origin: '落魄药童', faction: '散修', region: '青阳镇' }, skills: [{ id: 's1', category: '随身物', name: '青锋剑', level: '凡品' }] };
  const npcF = { id: 'n2', name: '林青婉', title: '青云宗外门弟子', gender: '女', realm: '通灵一重·初入', appearance: '青色道袍，眉目清冷，背负古朴木剑', personality: '外冷内热', affinity: 10, status: 'alive', metLife: 1, summary: 's', updatedAt: 0 };
  const npcM = { id: 'n1', name: '李老倌', title: '回春堂掌柜', gender: '男', realm: '凡人', appearance: '花白胡须，灰布长衫', personality: '世故', affinity: 20, status: 'alive', metLife: 1, summary: 's', updatedAt: 0 };
  const reqTags = ['upper body portrait, clear face, detailed eyes', 'soft rim lighting', 'masterpiece, best quality, very aesthetic, no text, no watermark'];
  for (const m of ['nai-diffusion-4.5-full', 'NovelAI-V4.5', 'black-forest-labs/FLUX.1-schnell']) {
    const hp = N.buildProtagonistPortraitPrompt(hero, NEW, { model: m });
    const np = N.buildNpcPortraitPrompt(npcF, NEW, { model: m });
    const nm = N.buildNpcPortraitPrompt(npcM, NEW, { model: m });
    check('Tag 模型 ' + m + '：主角拼词为英文 Tag（1boy/质量词）且不含暗黑', hp.includes('1boy, male focus') && reqTags.every((t) => hp.includes(t)) && !hp.includes('暗黑') && !/\bdark\b/i.test(hp) && hp.includes('holding sword'), hp);
    check('Tag 模型 ' + m + '：NPC 拼词为英文 Tag 并附带中文外貌特征', np.includes('1girl, female focus') && reqTags.every((t) => np.includes(t)) && np.includes('外貌与衣着：青色道袍，眉目清冷，背负古朴木剑') && !np.includes('暗黑') && nm.includes('elderly man'), np + ' || ' + nm);
  }
  const hk = N.buildProtagonistPortraitPrompt(hero, NEW, { model: 'Kwai-Kolors/Kolors' });
  const nk = N.buildNpcPortraitPrompt(npcF, NEW, { model: 'Kwai-Kolors/Kolors' });
  check('Kolors 继续输出无「暗黑」中文立绘提示词', hk.includes(NEW) && hk.includes('18岁') && !hk.includes('暗黑') && !hk.includes('1boy') && nk.includes('回春堂') === false ? nk.includes('青云宗外门弟子') && !nk.includes('暗黑') : nk.includes('青云宗外门弟子') && !nk.includes('暗黑'), hk + ' || ' + nk);
  const legacyHero = N.buildProtagonistPortraitPrompt(hero, OLD);
  check('无模型参数时保持中文拼词（兼容旧调用）', legacyHero.includes('18岁'));
}

console.log('\nSUMMARY: ' + pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
