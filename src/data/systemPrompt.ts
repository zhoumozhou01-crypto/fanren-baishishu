import {
  APTITUDE_TIERS,
  BLOODLINE_TIERS,
  COMPREHENSION_TIERS,
  DESTINY_TRAITS,
  getSingleLifeOptionMeta,
  formatRealmForRace,
  locateRealmOnLadder,
} from './worldRules';
import { buildRebirthCustomizationDirective } from '../services/stateEngine';
import {
  FULL_WORLDBOOK_STATIC_PREFIX,
  STATIC_OUTPUT_PROTOCOL_PREFIX,
} from './worldbook';
import { MEMORY_CATEGORY_META, type ScoredMemoryItem } from '../services/memoryRag';
import type { FateRollResult, MemoryItem, NarrativePerson, SaveSlot, StoryLength, WorldbookMode, WritingStyle } from '../types/game';
import { buildWorldbookPrefix, type WorldbookModuleName } from './worldbookModules';
import { effectiveVisibility, normalizeKnownBy } from '../services/memoryDb';
import { formatFateDicePromptBlock } from '../services/fateDice';
import { buildActiveEventsContext } from '../services/worldEvents';
import { buildNpcsContext } from '../services/npcBook';
import { buildCalamityContext } from '../services/worldCalamity';
import { buildWorldYearContext, resolveWorldYear } from '../services/chronicle';
import { compressOldMessages } from '../services/stateEngine';
import { buildHiddenThreadsContext } from '../services/hiddenDirector';
import { stripGameStateForDisplay, stripTrailingChoiceBlock } from '../services/streamParser';
import type { PastLifeRecord, RecalledTurnExcerpt } from '../types/game';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface PromptMemoryContext {
  pinned: MemoryItem[];
  recalled: ScoredMemoryItem[];
  /** 与本回合相关的精简图谱关系链（最多 6 条） */
  relationLines?: string[];
  /** 双路召回捞回的往昔剧情原文片段（可选） */
  excerpts?: RecalledTurnExcerpt[];
}

/**
 * Pure static prefix placed at the very start of System Prompt for maximum Prompt Caching hit rate.
 * Contains ZERO dynamic variables.
 */
export const SYSTEM_PROMPT_STATIC_PREFIX = `${FULL_WORLDBOOK_STATIC_PREFIX}
${STATIC_OUTPUT_PROTOCOL_PREFIX}`;

/** 已了结记忆在提示词中只保留开头要点（最多约 60 字），完整内容仍保存在记忆阁 */
const RESOLVED_MEMORY_PROMPT_MAX_CHARS = 60;

function shortenResolvedMemoryContent(content: string): string {
  const text = (content || '').trim();
  if (text.length <= RESOLVED_MEMORY_PROMPT_MAX_CHARS) return text;
  const head = text.slice(0, RESOLVED_MEMORY_PROMPT_MAX_CHARS);
  const lastStop = Math.max(
    head.lastIndexOf('。'),
    head.lastIndexOf('；'),
    head.lastIndexOf('！'),
    head.lastIndexOf('？')
  );
  const kept = lastStop >= 20 ? head.slice(0, lastStop + 1) : head;
  return kept.replace(/[，、：\s]+$/, '') + '……';
}

/** 信息差前缀：secret / known_by 才标注，public 不加前缀以省字数 */
export function visibilityPrefixForPrompt(m: Pick<MemoryItem, 'visibility' | 'knownBy'>): string {
  const vis = effectiveVisibility(m);
  if (vis === 'secret') return '[仅主角独知·严禁NPC未获告知便知晓] ';
  if (vis === 'known_by') {
    const kb = normalizeKnownBy(m.knownBy);
    return kb.length > 0 ? `[仅知情者：${kb.join('、')}] ` : '[仅少数知情者知晓·其他NPC不知] ';
  }
  return '';
}

function formatMemoryLineForPrompt(m: MemoryItem): string {
  const cat = MEMORY_CATEGORY_META[m.category]?.label ?? '记事';
  const resolved = m.status === 'resolved';
  const st = resolved ? '【已了结】' : '';
  const content = resolved ? shortenResolvedMemoryContent(m.content) : m.content;
  return `- [第${m.lifeNumber}世 · ${cat}] ${visibilityPrefixForPrompt(m)}${m.title}${st}：${content}`;
}

const PAST_LIFE_ARCHIVE_TITLE_RE = /^第\s*(\d+)\s*世生平纪要$/;

function formatPastLifeLine(p: PastLifeRecord): string {
  return `第${p.lifeNumber}世「${p.name}」：终年${p.finalAge}岁，止步${p.finalRealm}，评定【${p.rating}】（+${p.pointsEarned}点）。${p.summary}`;
}

/**
 * 轮回时会自动生成「第 N 世生平纪要」记忆，内容与【前世纪要】里同一世的记录基本重复。
 * 若该世已在前世纪要中列出，则这条记忆不再重复发送；仅当记忆里额外记有死因 / 未了因果、
 * 而前世纪要中没有时，保留这一小段补充。手动铭刻或玩家改写过的内容不视为重复。
 */
function dedupePastLifeArchiveMemory(
  m: MemoryItem,
  pastLives: PastLifeRecord[]
): MemoryItem | null {
  const match = PAST_LIFE_ARCHIVE_TITLE_RE.exec((m.title || '').trim());
  if (!match) return m;
  const life = Number(match[1]);
  const record = pastLives.find((p) => p.lifeNumber === life);
  if (!record) return m;
  const content = (m.content || '').trim();
  if (!content.startsWith(`第${life}世「`)) return m;
  const summary = (record.summary || '').trim();
  if (summary && !content.includes(summary)) return m;
  const pastLine = formatPastLifeLine(record);
  const extras: string[] = [];
  const cause = /死因：([^。]*)。/.exec(content);
  if (cause && !pastLine.includes(cause[1].trim())) extras.push(cause[0]);
  const karma = /未了因果：[^。]*。/.exec(content);
  if (karma) extras.push(karma[0]);
  if (extras.length === 0) return null;
  return { ...m, content: extras.join('') };
}

export interface DynamicContextOptions {
  /** 本回合暗骰结果（纯本地）；null/undefined 表示本回合未触发 */
  fateRoll?: FateRollResult | null;
  /** 后台增强开关；false 时不使用 AI 前情脉络，回退本地摘要。缺省视为开启 */
  backgroundEnhanceEnabled?: boolean;
  /** 正文文风；free 时跳过本回合禁复读词与收尾避重。缺省按通俗/古风原样保留提醒 */
  writingStyle?: WritingStyle;
}

export function buildDynamicContextBlock(
  save: SaveSlot,
  memoryContext?: PromptMemoryContext,
  dynamicOptions?: DynamicContextOptions
): string {
  const s = save.state;
  const apt = APTITUDE_TIERS[s.heritage.aptitudeIndex]?.name ?? '凡品下';
  const comp = COMPREHENSION_TIERS[s.heritage.comprehensionIndex]?.name ?? '平庸';
  const blood = BLOODLINE_TIERS[s.heritage.bloodlineIndex]?.name ?? '凡胎';
  const traits =
    s.heritage.traits
      .map((id) => DESTINY_TRAITS.find((t) => t.id === id)?.name ?? id)
      .join('、') || '无';
  const singleOpts =
    s.heritage.activeSingleLifeOptions
      .map((id) => getSingleLifeOptionMeta(id)?.name ?? id)
      .join('、') || '无';

  const incompleteSkillRe = /残卷|残方|残篇|残本|残缺|不全/;
  const isIncompleteSkill = (sk: (typeof s.skills)[number]) =>
    incompleteSkillRe.test(sk.name || '') || incompleteSkillRe.test(sk.note || '');
  const visibleSkills = s.skills
    .filter((sk) => sk.archived !== true)
    .map((sk, idx) => ({ sk, idx }))
    .sort((a, b) => {
      const ap = a.sk.isPrimary === true && a.sk.category !== '随身物' ? 0 : 1;
      const bp = b.sk.isPrimary === true && b.sk.category !== '随身物' ? 0 : 1;
      return ap - bp || a.idx - b.idx;
    })
    .map(({ sk }) => sk);
  const hasIncompleteSkill = visibleSkills.some(
    (sk) => sk.category !== '随身物' && isIncompleteSkill(sk)
  );
  const skillsText =
    visibleSkills.length > 0
      ? visibleSkills
          .map(
            (sk) =>
              `- [${sk.category}] ${sk.isPrimary === true && sk.category !== '随身物' ? '【当前主修】' : ''}${sk.name}${typeof sk.grade === 'string' && sk.grade.trim() ? `【${sk.grade.trim()}】` : ''}${sk.rank ? `（${sk.rank}）` : ''}${
                sk.isPastLifeMemory ? '【前世记忆·待重修】' : ''
              }${
                sk.category !== '随身物' && isIncompleteSkill(sk) ? '【残缺】' : ''
              }${sk.note ? `：${sk.note}` : ''}`
          )
          .join('\n') +
        (hasIncompleteSkill
          ? '\n（标有【残缺】的功法、秘术、百艺或丹方尚不完整。玩家可通过参悟推演，或寻获后续残页，将其补全升级为完整版本；补全后须用 removeSkills 移除旧残卷，并用 addSkills 写入完整版。）'
          : '')
      : '无';

  // 未了因果分层限流：只控制发给模型的内容，不改动存档里的原始 karma 数组
  const allKarma = Array.isArray(s.karma) ? s.karma : [];
  const activeKarma = allKarma.filter((k) => !k.resolved);
  const resolvedKarmaCount = allKarma.length - activeKarma.length;
  const clipKarmaDetail = (detail: unknown, max: number): string => {
    const text = typeof detail === 'string' ? detail.trim() : '';
    return text.length > max ? text.slice(0, max) : text;
  };
  // 当世未了因果：取最近最多 6 条，detail 裁剪在 80 字以内
  const currentLifeActive = activeKarma.filter((k) => k.lifeCreated === s.lifeNumber);
  const currentLifePicked = currentLifeActive.slice(-6);
  // 前世未了因果：优先挑选真实跨世物理后手/宝藏/深仇，其余按最新补齐，最多 4 条，detail 裁剪在 60 字以内
  const pastLifeActive = activeKarma.filter((k) => k.lifeCreated < s.lifeNumber);
  const crossLifeKeyRe = /暗窖|遗藏|宝|丹方|血仇|死仇|遗落|秘境|托孤|宿敌/;
  const isCrossLifeKey = (k: (typeof pastLifeActive)[number]) =>
    crossLifeKeyRe.test(`${k.title ?? ''} ${k.detail ?? ''}`);
  const pastKeyPicked = pastLifeActive.filter(isCrossLifeKey).slice(-4);
  const pastFillNeed = 4 - pastKeyPicked.length;
  const pastFillPicked =
    pastFillNeed > 0 ? pastLifeActive.filter((k) => !isCrossLifeKey(k)).slice(-pastFillNeed) : [];
  const pastPickedSet = new Set([...pastKeyPicked, ...pastFillPicked]);
  const pastLifePicked = pastLifeActive.filter((k) => pastPickedSet.has(k));
  const activeKarmaLines = [
    ...pastLifePicked.map(
      (k) => `- （第${k.lifeCreated}世）${k.title}：${clipKarmaDetail(k.detail, 60)}【未了】`
    ),
    ...currentLifePicked.map(
      (k) => `- （第${k.lifeCreated}世）${k.title}：${clipKarmaDetail(k.detail, 80)}【未了】`
    ),
  ];
  const omittedKarmaCount = activeKarma.length - pastLifePicked.length - currentLifePicked.length;
  const karmaText =
    allKarma.length === 0
      ? '暂无跨世因果'
      : [
          activeKarmaLines.length > 0 ? activeKarmaLines.join('\n') : '当前无未了因果',
          omittedKarmaCount > 0
            ? `（另有 ${omittedKarmaCount} 条较早/次要未了因果已折叠，需要时由记忆库按需召回）`
            : '',
          resolvedKarmaCount > 0
            ? `（另有已了结因果 ${resolvedKarmaCount} 条，已归档，勿再重复提及或炒冷饭。）`
            : '',
        ]
          .filter(Boolean)
          .join('\n');

  const pinnedForPrompt: MemoryItem[] = [];
  const pinnedIds = new Set<string>();
  const seenMemoryLines = new Set<string>();
  for (const m of memoryContext?.pinned ?? []) {
    const d = dedupePastLifeArchiveMemory(m, save.pastLives);
    if (!d) continue;
    const line = formatMemoryLineForPrompt(d);
    if (seenMemoryLines.has(line)) continue;
    seenMemoryLines.add(line);
    pinnedIds.add(m.id);
    pinnedForPrompt.push(d);
  }
  const recalledForPrompt: MemoryItem[] = [];
  for (const r of memoryContext?.recalled ?? []) {
    const m = r.item;
    if (pinnedIds.has(m.id)) continue;
    const d = dedupePastLifeArchiveMemory(m, save.pastLives);
    if (!d) continue;
    const line = formatMemoryLineForPrompt(d);
    if (seenMemoryLines.has(line)) continue;
    seenMemoryLines.add(line);
    recalledForPrompt.push(d);
  }

  const relationLines = (memoryContext?.relationLines ?? []).filter(Boolean).slice(0, 6);
  const relationLinesText =
    relationLines.length > 0 ? `【关系网】${relationLines.join('；')}

` : '';

  const pinnedMemoriesText =
    memoryContext && memoryContext.pinned.length > 0
      ? pinnedForPrompt.length > 0
        ? pinnedForPrompt.map(formatMemoryLineForPrompt).join('\n')
        : '暂无常驻置顶记忆'
      : '暂无常驻置顶记忆';

  const recalledMemoriesText =
    memoryContext && memoryContext.recalled.length > 0
      ? recalledForPrompt.length > 0
        ? recalledForPrompt.map(formatMemoryLineForPrompt).join('\n')
        : '本回合暂未召回额外记忆'
      : '本回合暂未召回额外记忆';

  const pastLivesUnique: PastLifeRecord[] = [];
  for (const p of save.pastLives) {
    if (!pastLivesUnique.some((x) => x.lifeNumber === p.lifeNumber)) pastLivesUnique.push(p);
  }
  const pastLivesText =
    pastLivesUnique.length > 0
      ? pastLivesUnique.map(formatPastLifeLine).join('\n')
      : '当前为第一世，尚无前世记录。';

  // 旧存档里可能累积了重复的压缩纪要；发送前按原文重建/去重，不改存档
  const localCompressed = compressOldMessages(save, 14);
  const enhanceOn = dynamicOptions?.backgroundEnhanceEnabled !== false;
  const aiRecap =
    enhanceOn && typeof save.aiStoryRecap === 'string'
      ? save.aiStoryRecap.trim()
      : '';
  const lifeNo = s.lifeNumber;
  const longTerm =
    enhanceOn && typeof save.longTermRecap === 'string' ? save.longTermRecap.trim() : '';
  const midTerms = enhanceOn
    ? (Array.isArray(save.midTermRecaps) ? save.midTermRecaps : [])
        .filter(
          (e) =>
            e &&
            typeof e.summary === 'string' &&
            e.summary.trim() &&
            (typeof e.lifeNumber !== 'number' || e.lifeNumber === lifeNo)
        )
        .slice()
        .sort((a, b) => a.fromTurn - b.fromTurn || a.toTurn - b.toTurn)
    : [];
  const segmentedParts: string[] = [];
  if (longTerm) segmentedParts.push('长期前情大纲：\n' + longTerm);
  // 旧版前情脉络覆盖的是更早的回合；长期大纲尚未吸收它时继续带上，避免老存档丢掉早年经过
  const legacyTo =
    aiRecap && typeof save.aiRecapUpToTurnCount === 'number' ? save.aiRecapUpToTurnCount : 0;
  const longTermAbsorbedLegacy =
    Boolean(longTerm) &&
    typeof save.longTermRecapToTurn === 'number' &&
    legacyTo > 0 &&
    save.longTermRecapToTurn >= legacyTo;
  if (aiRecap && (longTerm || midTerms.length > 0) && !longTermAbsorbedLegacy) {
    segmentedParts.push('此前前情脉络：\n' + aiRecap);
  }
  if (midTerms.length > 0) {
    segmentedParts.push(
      '中期分段摘要：\n' +
        midTerms.map((e) => '第' + e.fromTurn + '~' + e.toTurn + '回合：' + e.summary.trim()).join('\n')
    );
  }
  const useSegmented = segmentedParts.length > 0;
  const compressedForPrompt = useSegmented ? segmentedParts.join('\n\n') : aiRecap || localCompressed;
  const compressedLabel = useSegmented ? '本世前情：' : aiRecap ? '本世前情脉络：' : '本世早年压缩纪要：';

  const excerptLines = (memoryContext?.excerpts ?? [])
    .filter((x) => x && typeof x.excerpt === 'string' && x.excerpt.trim())
    .slice(0, 2)
    .map(
      (x) =>
        '第' + x.lifeNumber + '世·第' + x.turnIndex + '回合：' + x.excerpt.replace(/\s+/g, ' ').trim().slice(0, 160)
    );
  const excerptBlock =
    excerptLines.length > 0
      ? '\n\n【检索到的往昔剧情原文片段（防漏细节）】\n' + excerptLines.join('\n')
      : '';
  const hiddenThreadsBlock = buildHiddenThreadsContext(save.hiddenThreads, s.lifeNumber);
  const worldYear = resolveWorldYear(save);
  const worldYearLine = buildWorldYearContext(worldYear, save.eraChronicles, s.lifeNumber);
  const evolutionBlock = buildCrossLifeEvolutionOpeningBlock(save);
  const timeSkipReminder = buildPreviousTurnTimeSkipReminder(save);
  const freeWriting = normalizeWritingStyle(dynamicOptions?.writingStyle) === 'free';
  const slopReminder = freeWriting ? '' : buildSlopReminder(save.messages);
  const endingAvoidReminder = freeWriting ? '' : buildEndingAvoidReminder(save);

  // 历世最高境界：只读前世记录，不改存档。无法识别的境界跳过；没有任何可识别的前世境界时为 null
  const pastLifeRecords = Array.isArray(save.pastLives) ? save.pastLives : [];
  let pastMaxRealm: string | null = null;
  let pastMaxIdx = -1;
  for (const p of pastLifeRecords) {
    const realmText = typeof p?.finalRealm === 'string' ? p.finalRealm.trim() : '';
    if (!realmText) continue;
    const idx = locateRealmOnLadder(realmText);
    if (idx < 0) continue;
    if (idx > pastMaxIdx) {
      pastMaxIdx = idx;
      pastMaxRealm = realmText;
    }
  }
  const recultivationLines: string[] = ['【重修破境与资源铁律】'];
  if (pastMaxRealm) {
    recultivationLines.push(
      `【前世重修·破境不卡死关】主角历世最高曾达「${pastMaxRealm}」。凡重修不超过「${pastMaxRealm}」的境界（含灵台、金丹、金身等大关），主角神魂早已熟谙破境关窍，只要本世灵石、丹药或灵气积累充足，即可水到渠成直接突破；严禁再机械照搬首次破境门槛，硬卡「必须先买筑台灵液 / 结金丹 / 护法大阵」强行卡死玩家。`
    );
  }
  if (s.identity?.race === 'yao') {
    recultivationLines.push('妖族破境靠灵石、妖丹、血脉淬炼与天地灵物即可，严禁硬逼妖族必须去买人族的「结金丹」或「护法大阵」。');
  }
  recultivationLines.push('严禁「烧光玩家全部灵石/丹药却境界原地踏步」：玩家砸下大量灵石冲关时，若条件够就痛快破境；若真因首次冲击从未到过的超高大关而力有未逮，须及时收手并保留大部分灵石，绝不可把玩家灵石全烧成灰还让其一贫如洗。');
  const recultivationBlock = recultivationLines.join('\n');

  return `
---

# 十、当前局势动态上下文（每次推演实时刷新）

${worldYearLine}${buildCalamityContext(save)}${evolutionBlock}${timeSkipReminder}${slopReminder}

【当前角色八大核心属性实时快照】
1. 当前世数：第 ${s.lifeNumber} 世 / 100 世（${formatYearInline(worldYear)}）
2. 寿元：${s.age} / ${s.maxAge} 岁（当前丹毒：${s.pillToxicity}/100）
3. 气血灵力：${s.hp} / ${s.maxHp}
4. 修为境界：${formatRealmForRace(s.realm, s.identity?.race)}
5. 轮回底蕴：资质：${apt}｜悟性：${comp}｜血脉：${blood}｜轮回点数：${s.heritage.points}（永久命格：${traits}；本世定制项：${singleOpts}${s.heritage.singleLifeNotes ? `，备注：${s.heritage.singleLifeNotes}` : ''}）
6. 当世身份：${s.identity.name}（${s.identity.gender}），${s.identity.race === 'yao' ? `种族：妖族（本体：${s.identity.yaoSpecies || '山野小妖'}），` : ''}出身「${s.identity.origin}」，势力「${s.identity.faction}」，所在地域「${s.identity.region}」，财物「${s.wealth}」
7. 功法与秘术：
${skillsText}
8. 跨世因果与伏笔：
${karmaText}
${s.identity.race === 'yao' ? `
【妖族本体与修行铁律】主角真身是「${s.identity.yaoSpecies || '山野小妖'}」。日常斗法须贴合其爪牙、妖火、毒雾、根须、龟甲等本体与天赋弱点，勿写成凡人书生或武夫。低阶以兽形或半妖态活动，修为精进或得化形之物方可完整化人。入人族城镇坊市须收敛妖气，暴露易遭斩妖司围杀剥丹。妖域弱肉强食、血脉压制，可吞天材地宝、妖丹或修妖族功法破境。真实体型、空间尺度与收纳方式：严禁把妖怪写成“披着妖皮的人类”。巨型妖族（如龙、虎、熊、雕等数丈巨躯）不可写成“缩进普通石柱阴影”“穿行狭小窄巷”“抬手敲木门”，也不可把灵石袋、药瓶、油纸全塞进“腹下鳞缝”；其活动空间应贴合宏阔洞窟、殿宇、山野渊潭，随身物品以储物灵囊/须弥戒/系于角项间的法器或口衔爪持合理收纳。未化形前严禁出现人类穿衣、拱手、袖口等违和动作，一切行止、速度与威压须符合真实妖躯。龙、蛇、虎、狼、龟、雕等非直立妖躯在未化形前，严禁写成「迈步」「大步跨过门槛」「拱手」「拂袖」等人类双足动作，须改用游动、掠行、盘踞、踏爪、振翼等贴合真实体态的描写。妖域生态鼓励自由原创各州妖王部族、血脉派系与妖庭争霸，突出血脉返祖、妖丹淬炼、吞噬天材地宝与化形雷劫等妖修独有脉络，不要把妖族大部写成换皮的人族宗门。
` : ''}本世开局背景：${s.openingBackground}${(() => {
  const directive = buildRebirthCustomizationDirective(s);
  const imprinted = (s.heritage.imprintedSkillName ?? '').trim();
  const imprintLine = imprinted
    ? '\n\n【本世功法深度刻印】本世重点刻印了前世的「' + imprinted + '」。此门已以【百世书深度刻印·重修倍速】烙入神魂，主角重修此功法 / 百艺时进境倍速、触类旁通；请在剧情中体现这份深刻感悟，但重修仍须修为与条件达标，不可凭空直接大成。'
    : '';
  return (directive ? '\n\n' + directive : '') + imprintLine;
})()}

【常驻核心记忆】
${pinnedMemoriesText}

${relationLinesText}【检索到的前尘与当世记忆】
${recalledMemoriesText}${excerptBlock}

【信息差铁律】
NPC 只能基于 public（未标注）记忆、或自己名字列在「仅知情者」中的记忆来行动与说话；标注「仅主角独知」的记忆，其他任何 NPC 在未被告知或未亲眼撞破前都不得知晓、暗示或据此行动。
若主角当场泄露秘密或被撞破，请在 memory_updates 中更新该记忆（按原标题），并写 "visibility": "known_by" 与 "knownBy": ["知情NPC名"]，若已传开则写 "visibility": "public"。

【行动与成败】玩家所选的行动只表示主角想做什么，不表示一定成功；能不能做到、要付出什么代价，取决于双方实力、事先准备和当时处境。主角境界明显低于对手或追兵时，逃跑、硬拼、夺宝或脱身不能轻易成功。

【沙盒真实运转铁律】机缘不保底：探秘洞、遗迹或黑市未必有宝，或已被搜空、只剩旧线索；大机缘可被他人抢先，之后可交易、合作或争夺。传闻有真有假，也可能是陷阱；所知受地域、身份与人脉限制，偏远凡人不会凭空得知大宗高层密辛。重复低风险练功打杂，修为技艺收益递减直至瓶颈；破境须靠新资源、新环境、拜师或实战。

【开放势力拓展】世界书所列紫衣门、神衍门、郑家等只是九州冰山一角，严禁每世反复只拿这几个旧势力充数。请结合当前地域与境界自由原创本土宗门、魔道、黑市帮派、海外岛主或妖族大部，并将重要新势力写入 memory_updates 固化，便于跨世延续。
${(() => { const realmIdx = locateRealmOnLadder(typeof s.realm === 'string' ? s.realm : ''); return realmIdx >= 0 && realmIdx >= locateRealmOnLadder('通灵七重·金丹') ? '\n【高境与羽化生态指引】主角已踏入高阶修士之列，视野应超越凡俗与低阶坊市：可自由拓展大宗老祖与妖皇争道果、上古仙墟碎片、域外裂隙、逆天三境窥探天机招致的天威反噬、羽化巨头暗争飞升名额等高境格局与原创巨头势力，避免后期沦为空洞升级。\n' : ''; })()}
${recultivationBlock}\n\n【前世纪要与早年压缩记忆】\n${pastLivesText}${compressedForPrompt ? `\n\n${compressedLabel}\n${compressedForPrompt}` : ''}${hiddenThreadsBlock}

【记忆图谱可选字段】
memory_updates 每条可附带可选字段：entities（相关实体名数组）、relations（如 [{"from":"你","rel":"死仇","to":"紫衣门"}]）、supersedes（被本条新进展替代的旧记忆标题）；没有可不写。

【面板同步铁律】
1. 消耗品用完、损毁或交出务必写入 removeSkills 移除；数量减少时用同名就地更新（勿新旧并存）；丹药、符箓、令牌、玉简、法器等一律归类为「随身物」，勿误标为「功法」或「百艺」。炼丹、画符、炼器、服药、卖出或赠送消耗掉的任何药材、材料、符箓与丹药，必须逐一写入 removeSkills 扣除，不可只写 addSkills 而忘写 removeSkills。银两、铜钱、下品/中品/上品灵石统一只写在 wealth 财物字段，严禁写入 addSkills 随身物。
2. 阶段性因果办完务必及时写入 resolveKarma 结案，不要把同一条线拆成五六条重复因果。突破境界、开铺子、领月例、捡到纸条这类已发生的过去事实，严禁写成未了因果（写入 memory_updates 即可）。同一条剧情线只允许保留 1 条核心因果并原地更新，严禁拆成七八条重复因果；阶段性动作办完（如人赃并获、呈报完毕、线索查清）必须立刻写入 resolveKarma 结案。
3. 关键物品属性定锚铁律：每当主角获得重要丹药、丹方、法器、古宝或核心线索写入 addSkills 时，必须在 note 字段用十来个字写明已确定的核心属性（如“完整三阶丹方”“每粒值百余灵石”“古宝残片”），以便滚出短期窗口后依然牢记。
4. 既定事实禁反悔缩水：凡面板 note 或前文记忆中已明确交代过的物品品阶、完整度、估值与功效，后续盘点或交易时严禁擅自改口缩水（例如不可把“完整丹方”改口成“残缺”，不可把“每粒值上百灵石”改口成“三粒换几十”）；若遇黑市奸商刻意压价，须写明是对方黑心杀价而非物品本身缩水。
5. addSkills 写入功法、秘术、百艺或随身物时，尽量填上 grade 字段标明品阶（如“黄阶中品”、“玄阶下品”、“三阶下品”、“中品法器”、“古宝残片”），rank 用于熟练度（如“入门/小成/大成/圆满”）。
6. 【所得即明、勿留哑谜拖回合】主角当场拾获、搜刮或买到玉简、书信、丹方、丹药、法器或秘籍时，本回合正文必须顺手写清主角神识一扫或翻看后得知的核心内容、功效与真实品阶。写入 addSkills 时直接填好明确品阶 grade（如“凡品”、“黄阶中品”、“玄阶下品”、“三阶下品”、“中品法器”），严禁把刚入手的常规物品标成「待读」「待验」「未研读」「未标阶」，逼玩家再浪费一回合去查看或鉴定。仅极少数带有高阶禁制、确实超出主角当前修为无法当场看破的绝世古宝或封印玉简，才允许标为「封印中」，并在正文写明破封条件。
7. highlightEvent 中 type: "crisis"（生死大劫）仅限真正威胁主角性命、同阶或高阶强敌死斗、渡劫/灭顶之灾时填写；凡人毛贼、远低于主角境界的寻常挑衅或小风波一律填 null，绝不小题大做。只有主角真实境界低于对手时才能写“越阶斩杀”，主角境界高于对手时严禁写成“越阶”，也不要轻易发 type: "crisis"（生死大劫）高光卡。
8. 正文只围绕主角当前功法栏里列出的功法展开，不要主动替主角施展已封存/淘汰或面板里没有的功法（也不要在玩家没要求隐藏时默认一直收敛气息）。
9. 写入人物志 NPC 的 realm 时，尽量给出明确境界（如「通灵·七重」「通灵·八重」），不要写成「某重以上」「乃至更强」这类含糊后缀，避免主模型和暗骰裁判误判双方实力差；只有真正远超主角、完全看不透的绝世高人，才写「深不可测」。
10. 斗法与器物碰撞时，必须严格尊重功法与随身法宝标注的真实品阶（如法器、法宝、灵宝、古宝等）。高阶法宝/灵宝（尤其是本命法宝）绝不可被同阶或低阶对手的寻常兵器轻易震裂、损毁；只有遭遇明显高阶强敌、同级重宝硬撼，或本回合暗骰明确判为「大失败」时，核心法宝才允许受损。

【正文排版建议】
正文中人物说话用中文双引号“……”，不要像做笔记一样每段刻意加粗重点词，保持干净自然的小说阅读感（仅极少数招式名或器物专名可偶尔用书名号或【】）。
3~4 个行动选项只能写在 <game_state> 的 choices 数组中，**严禁在剧情正文里写出【……你决定：】或 1. 2. 3. 4. 行动选项列表**。${buildActiveEventsContext(save.worldEvents, s.lifeNumber)}${(() => {
    const recent = latestTurnTexts(save);
    return buildNpcsContext(save.npcs, s.lifeNumber, s.identity.region, recent.action + '\n' + recent.narrative);
  })()}${
    dynamicOptions?.fateRoll ? `\n\n${formatFateDicePromptBlock(dynamicOptions.fateRoll)}` : ''
  }${endingAvoidReminder ? `\n${endingAvoidReminder}` : ''}`;
}


/** 上一回合主角年龄跨过 1 岁及以上时，提醒主模型故人并未静止。 */
function buildPreviousTurnTimeSkipReminder(save: SaveSlot): string {
  const assistants = (save.messages ?? []).filter((m) => m.role === 'assistant');
  const last = assistants[assistants.length - 1];
  if (!last?.stateSnapshotBefore) return '';
  if ((last.stateSnapshotBefore.lifeNumber ?? save.state.lifeNumber) !== save.state.lifeNumber) return '';
  const before = last.stateSnapshotBefore.age;
  const after = save.state?.age;
  if (!Number.isFinite(before) || !Number.isFinite(after) || after - before < 1) return '';
  return '\n【岁月未停】上一回合过去了较长时间。世间众生并未静止，久别重逢的故人应有境遇、伤病或修为变化。';
}

const SLOP_PATTERNS: { label: string; re: RegExp }[] = [
  { label: '不是……而是……', re: /不是.*?而是/g },
  { label: '嘴角', re: /嘴角/g },
  { label: '瞳孔', re: /瞳孔/g },
  { label: '指节', re: /指节/g },
  { label: '喉结', re: /喉结/g },
  { label: '仿佛', re: /仿佛/g },
  { label: '凝固', re: /凝固/g },
  { label: '晦暗', re: /晦暗/g },
  { label: '冷笑', re: /冷笑/g },
  { label: '骤然', re: /骤然/g },
  { label: '微微', re: /微微/g },
  { label: '一丝', re: /一丝/g },
  { label: '不由得', re: /不由得/g },
  { label: '低沉', re: /低沉/g },
  { label: '沙哑', re: /沙哑/g },
];

/** 扫描最近 3 轮正文，找出出现至少 2 次的套话，最多 5 个。纯本地，不调用接口。 */
export function detectRecentSlopWords(messages: ChatMessage[] | { role: string; content: string }[]): string[] {
  const recent = (messages ?? [])
    .filter((m) => m && m.role === 'assistant' && typeof m.content === 'string')
    .slice(-3);
  if (recent.length === 0) return [];
  const text = recent.map((m) => m.content).join('\n');
  const hits: { label: string; count: number }[] = [];
  for (const item of SLOP_PATTERNS) {
    const count = text.match(item.re)?.length ?? 0;
    if (count >= 2) hits.push({ label: item.label, count });
  }
  return hits
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((h) => h.label);
}

function buildSlopReminder(messages: SaveSlot['messages']): string {
  const words = detectRecentSlopWords(messages ?? []);
  if (words.length === 0) return '';
  return `\n【本回合禁复读词】前几轮已高频出现：${words.join('、')}，本回合禁止再次使用，换用具体动作或直白说法。`;
}


/** 取上一轮正文的最后一段。先去掉可能残留的状态块和选项尾巴，只用于本次请求。 */
function lastNarrativeParagraph(content: string): string {
  const narrative = stripGameStateForDisplay(stripTrailingChoiceBlock(content || '', false).cleanedText || '');
  const parts = narrative
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

/**
 * 本地结尾防复读：上一轮正文最后一段若出现问号，或出现在世 NPC 的名字，
 * 本回合在动态上下文末尾附一句避重提醒。不写入存档，不调用接口。
 */
export function buildEndingAvoidReminder(save: SaveSlot): string {
  const assistants = (save.messages ?? []).filter(
    (m) => m && m.role === 'assistant' && typeof m.content === 'string'
  );
  const last = assistants[assistants.length - 1];
  if (!last) return '';
  const paragraph = lastNarrativeParagraph(last.content);
  if (!paragraph) return '';
  const asked = /[？?]/.test(paragraph);
  const living = (Array.isArray(save.npcs) ? save.npcs : [])
    .filter(
      (n) =>
        n &&
        n.status === 'alive' &&
        typeof n.name === 'string' &&
        n.name.trim().length >= 2
    )
    .map((n) => n.name.trim())
    .sort((a, b) => b.length - a.length);
  const names: string[] = [];
  let rest = paragraph;
  for (const name of living) {
    if (names.includes(name) || !rest.includes(name)) continue;
    names.push(name);
    rest = rest.split(name).join('');
  }
  if (!asked && names.length === 0) return '';
  if (names.length > 0) {
    const askedBit = asked ? '或以发问收尾' : '';
    return `【本回合收尾避重】上一回合文末已出现「${names.join('、')}」${askedBit}，本回合严禁再安排其在最后一段出场，也不要用“接下来怎么走”式问句结尾，请用干脆的动作、具体异常细节或刚露头的新动向收笔，不要把同一 NPC 再拉到文末发问。`;
  }
  return '【本回合收尾避重】上一回合文末以发问收尾，本回合不要再用“接下来怎么走”式问句结尾，请用干脆的动作、具体异常细节或刚露头的新动向收笔，不要把同一 NPC 再拉到文末发问。';
}

/** 新一世前 3 回合注入跨世演化摘要与关键故人变迁（精简 200 字内） */
export function buildCrossLifeEvolutionOpeningBlock(save: SaveSlot): string {
  const life = save.state?.lifeNumber ?? 1;
  if (life <= 1) return '';
  const turnsSoFar = (save.messages ?? []).filter((m) => m.role === 'assistant').length;
  if (turnsSoFar >= 3) return '';
  const chronicle = [...(save.eraChronicles ?? [])].reverse().find((c) => c.lifeNumber === life);
  if (!chronicle || !chronicle.evolutionSource) return '';
  const notes = (chronicle.evolutionNpcNotes ?? []).filter(Boolean);
  let body = `沧海桑田：${chronicle.text}`;
  if (notes.length > 0) body += `\n故人：${notes.join('；')}`;
  if (body.length > 200) body = body.slice(0, 199) + '…';
  return `\n【跨世演化 · 前世之后的江湖变迁（本世开篇参考）】\n${body}`;
}

function formatYearInline(year: number): string {
  return `玄历${Math.round(year)}年`;
}

export function normalizeNarrativePerson(p: unknown): NarrativePerson {
  return p === 'third' || p === 'first' ? p : 'second';
}

/** 人称铁律（动态区，不改动静态世界书前缀） */
export function buildPersonRule(person: unknown, gender?: string): string {
  const p = normalizeNarrativePerson(person);
  if (p === 'third') {
    const pron = gender === '女' ? '她' : gender === '男' ? '他' : '他/她';
    return `【叙事人称铁律 · 第三人称】剧情旁白统一使用第三人称（结合主角性别使用「${pron}」或角色姓名）来称呼主角，不混用第二人称「你」或第一人称「我」。`;
  }
  if (p === 'first') {
    return '【叙事人称铁律 · 第一人称】剧情旁白统一使用第一人称「我」展开内心与行动描写（如“我推开木门”“我心头微沉”），仅在他人对话或落款中可称呼主角姓名，不擅自切换为第二人称「你」或第三人称「他/她」。';
  }
  return '【叙事人称铁律 · 第二人称】剧情旁白必须严格使用第二人称「你」来称呼主角（如“你推开木门”“你心头微沉”），仅在他人对话或落款中可称呼主角姓名，严禁在旁白中擅自切换为第三人称「他/她」或反复用主角全名替代「你」。';
}

function shortPersonRule(person: unknown, gender?: string): string {
  const p = normalizeNarrativePerson(person);
  if (p === 'third') {
    const pron = gender === '女' ? '她' : gender === '男' ? '他' : '他/她';
    return `旁白统一使用第三人称「${pron}」或角色姓名称呼主角，不混用「你」或「我」。`;
  }
  if (p === 'first') return '旁白统一使用第一人称「我」，不擅自切换为「你」或「他/她」。';
  return '旁白必须严格使用第二人称「你」称呼主角，严禁切换为第三人称「他/她」或反复用主角全名替代「你」。';
}

/** 成年人亲密场面的直白写法。通俗大白话、典雅古风，以及两处结尾提醒共用，避免前后说法打架。 */
const INTIMATE_SCENE_STYLE = `这种场面只写成年人之间，而且双方都是自愿的成年人；写法以直白、淫荡为主，不能委婉、跳过或概括。通俗大白话和典雅古风都按这个写：典雅古风在别处仍用古典白话，亲密场面本身也必须直白露骨，不能因为古风就改回含蓄。用词要极其丰富、淫荡、粗鄙而激烈，大量描写交合过程、女方的呻吟和淫语、肉体状态、当下的动作，以及嘴、小穴和后庭的状态。女方说到性器官时，称呼要更淫荡：肉棒叫作大鸡巴，菊穴叫作骚屁眼，胸部叫作奶子，臀部叫作骚尻，小穴叫作骚逼；呻吟和淫语里要大量使用这些叫法，并加上“~”。必须详细描写女方的互动行为、台词和内心想法。用优美、诱惑的词句和比喻，详细描写穿着，包括头饰、外衣、内衣、丝袜、内裤等，以及这些衣着在互动过程中的变化；按当场实际穿着来写。用诱惑、带着欲望的词句，描写外貌、嘴唇、胸部、臀部、表情、腰肢、背脊、手脚、脖子、头发、双眼、呻吟、舌头、鼻子、小穴、后庭、大腿、小腿，以及它们在互动过程中的变化。参照成人向写法、中国古典神话小说的笔法和露骨的情话，用特写描写性器官的外形和质感、性行为过程、性交体位、性交技巧、体液、体液流向、身体反应、衣着细节、包裹和插入、动作、神态、心理和身体细节，要写得淫秽、直白、详尽、细腻、毫不避讳，并写清性器官和体液的名称、质地、大小、气味、形状、状态和体液流向，以及互动的详细细节，前后动态连贯。描写性爱过程和性器官时必须使用直白词汇。性器官可用：乳房、乳头、屁眼、阴部、阴唇、阴户、阴蒂、阴道、阴阜、小穴、屁股、后穴、阴茎、肉棒、马眼、肛门、直肠、冠状沟、蛋蛋、鸡巴等。体液可用：淫液、泪液、汗液、唾液、精液。不要用「云雨」「巫山」「温香软玉」「共赴」「一番缠绵」这类含糊说法代替正在发生的事，也不要淡出成暗示。这里的粗鄙、激烈只指用词和描写，不要写成强迫或违背意愿。`;

/** 白描冷峻仙侠文风铁律（动态区，不改动静态世界书前缀） */
export const STYLE_RULE_BLOCK = `【白描冷峻仙侠文风铁律】
1. 通顺白描优先，严禁拗口与语病：采用自然流畅、有市井烟火气与修仙冷峻感的古典白话（类似成熟凡人流网文），严禁为凹古风生造生僻拗口词、残缺短语或不通顺的倒装，不可错字漏字或过度文青晦涩。
2. 对话与现场：多以活人神态、贴合身份的江湖对话与现实利害推进剧情，善用感官白描；交涉、交易、威胁或套话用现场对话演出，不写「某某说了一大堆」式汇报。动作对话落地到具体器物、银钱、伤痛和市井细节，少用抽象形容词。
3. 玩家刚选的行动必须写成这一回合的主场景：按发生顺序写清当场有谁、做了什么、说了什么、场面怎样推进；不要用一句概括代替过程（如只写「倒真把苦头忘了大半」就结束）。闲逛、吃喝、交际、休整同样写当场经过；无关的重复过程（扯皮、跑腿）可简写，但不能因此带过所选行动。修为、财物、线索等进展只能在所选行动写清后带出；支线、偷听来的消息或新线索也只能在其后出现，不能挤掉它的篇幅。
4. 篇幅与节奏：每回合正文约 600~1000 字，与所选行动无关的过场可略精简；日常铺陈 2~3 句一段，关键转折、杀机或破局瞬间用短句独立成段。
5. 严禁 AI 套话与战报说明腔：严禁以「你没有……」作为段落起手式（尤其首段第一句），勿堆砌「骤然」「微微」「不由得」「一丝」等口水词；严禁夹带【真实判定】、战报小标题或说明书腔，数值与物品变化交由末尾 <game_state> 处理。严禁“不是……而是……”“没有……只有……”“与其说……不如说……”这类排比转折句式；严禁油腻微动作套词（嘴角勾起一抹弧度、瞳孔骤缩、指节发白、喉结滚动、空气仿佛凝固、眼神晦暗不明、声音低沉沙哑、死一般的寂静）。
6. 遵循【因果真实法则】：主角在安全处安稳闭关、炼丹画符、养伤休整，且未结怨、未露财时，尊重玩家节奏，允许安稳推进数月或数载并收获进展，绝不平白“刚解决一个麻烦立刻又踹门塞来一个新麻烦”；一旦露财怀璧、出入黑市险地、结仇或已有暗线隐患，危机、盯梢、黑吃黑或报复须顺着真实利害自然爆发，不为让玩家安稳发育而抹平风险。
7. 收笔与【防模板收尾铁律】：其余回合不必写死成句号，不替玩家规划下一步。严禁末尾强行升华、喊口号或写预告式短句排比（如“真正的风暴才刚刚开始。”）；严禁每回合末段都安排同一位 NPC 走过来发问“接下来打算怎么走 / 要不要去某某地方”引出选项（选项已有底部按钮）。收尾方式每回合须有变化：可落在具体异常细节、他人私心流露、刚露头的新局或干脆的动作瞬间，也可停在独处环境、手头物件、一声响动或事情完成那一刻；玩家未主动找的 NPC 不必强行刷脸。
8. 成年人之间的亲密或情爱场面，须把过程本身按顺序写出，包括动作推进、双方反应、对话和感受；不淡出，不用「事后」「一番云雨之后」或一句概括跳过，过程写完前不切到穿衣、喝茶或讲剧情。亲密场面的直白写法仅在本回合行动或上一轮正文涉及亲密场面时另行完整附上。
【小说戏剧感与起承转合】人心拉扯与潜台词：交易、探话、拜访、谈判或结伴时，写出各人私心、试探、装糊涂、留后手与利益交换，不要一问一答走流程式白给信息。合理小波折与反差：非纯安稳闭关回合，办事中允许合情理的插曲或反差（如货主变卦加价、熟人截胡），有起承转合，不平铺直叙。活扣：非纯安稳闭关回合，主场景写完后，结尾可落在让人心头一动的具体细节或刚露头的局面上（如袖口露出的熟人信物、门缝塞进的无名便签）。「一事速结、严禁套娃」：常规办事、交易、探查、疗伤、寻物或局部冲突，1~2 回合内必须给出干脆明确的结果并办结；小波折须在当前回合内当场见分晓，严禁横生枝节拖到下一回合。活扣只引出新线索或新局面，不得推翻或拖长刚办成的事。「严禁套路复读与廉价逃脱」：严禁连续多回合重复同一桥段或线索道具（如连着几轮门缝塞纸条、抓一个小喽啰跑一个又牵出同伙）；同一冲突线推进 2~3 回合后必须阶段性大收官并切换新场景/新主题，绝不困在原地反复抓内鬼。严禁廉价放跑杂鱼：主角境界或血脉明显占优时，追击低阶目标应干脆拿下，不要为拖剧情让杂鱼次次靠迷烟或低阶遁符逃脱。
【正面文风样板 · 古典白描】仅模仿行文质感与节奏，严禁照抄剧情。
陈老道把药锄靠在墙边，抖了抖袖口的土：“后山那株紫芝，昨夜叫人挖走了，坑还是新的。”你蹲下去看，泥里留着半枚靴印，边上掉了一截麻绳。他叹道：“这绳结是坊市货郎的打法，不是本门常用的。”你把麻绳收进怀里，起身往坊市去。`;

export const STYLE_TAIL_REMINDER =
  `正文用通顺白描的古典白话，约 600~1000 字；玩家刚选的行动必须写成这一回合的主场景，按顺序写清当场有谁、做了什么、说了什么，不要用一句概括带过，支线或偷听来的消息只能写在所选行动之后且不能挤掉它；若玩家选定的行动是成年人之间的亲密或情爱场面，要把过程本身按顺序写出来，包括动作推进、双方反应、对话和感受，不要淡出，不要用「事后」「一番云雨之后」或一句概括跳过，也不要在过程写完前切到穿衣、喝茶或讲剧情；旁边的消息或新线索只能在这段过程写完之后再出现，不能代替它；${INTIMATE_SCENE_STYLE}节奏张弛有度，遵循【因果真实法则】（安全处安稳闭关且未结怨露财时绝不平白踹门塞麻烦；一旦露财怀璧、出入黑市险地、结仇或已有暗线隐患，危机、盯梢、黑吃黑或报复须顺着真实利害自然爆发，不为让玩家安稳发育而抹平风险）；勿以「你没有…」起手，勿堆砌「骤然」「微微」等口水词，勿写战报说明腔或【真实判定】。交互写出利益拉扯与合情理的小波折，非闭关回合可用具体细节留一个小说活扣，避免平铺直叙的流水账。`;

export interface WorldbookPromptOptions {
  /** 世界书加载模式：modular 按需提速（默认）/ full 全量静态 */
  worldbookMode?: WorldbookMode;
  /** 本回合玩家行动文本 */
  actionText?: string;
  /** 是否为本世开篇回合 */
  isOpening?: boolean;
}

/** 返回本回合系统提示词开头的世界书部分；full 模式与原来的 SYSTEM_PROMPT_STATIC_PREFIX 完全一致 */
export function buildWorldbookPrefixForTurn(
  save: SaveSlot,
  memoryContext?: PromptMemoryContext,
  options?: WorldbookPromptOptions
): { text: string; mode: WorldbookMode; modules: WorldbookModuleName[] } {
  return buildWorldbookPrefix(options?.worldbookMode, {
    save,
    actionText: options?.actionText,
    isOpening: options?.isOpening,
    pinnedMemories: memoryContext?.pinned,
    recalledMemories: memoryContext?.recalled?.map((r) => r.item),
  });
}

export function buildSystemPrompt(
  save: SaveSlot,
  memoryContext?: PromptMemoryContext,
  narrativePerson?: NarrativePerson,
  writingStyle?: WritingStyle,
  storyLength?: StoryLength,
  worldbookOptions?: WorldbookPromptOptions,
  dynamicOptions?: DynamicContextOptions
): string {
  const prefix = buildWorldbookPrefixForTurn(save, memoryContext, worldbookOptions).text;
  // 固定的人称与文风规则紧跟世界书，放在每回合都变的动态上下文之前，便于接口缓存前缀。
  return `${prefix}

${buildPersonRule(narrativePerson, save.state.identity.gender)}

${(() => {
    // 真实游戏路径：本回合行动由 worldbookOptions.actionText 传入；缺省时回退存档里最近一条玩家行动。
    const recent = latestTurnTexts(save);
    const turnAction =
      typeof worldbookOptions?.actionText === 'string' && worldbookOptions.actionText.trim()
        ? worldbookOptions.actionText
        : recent.action;
    return buildStyleRule(writingStyle, storyLength, turnAction, recent.narrative);
  })()}
${buildDynamicContextBlock(save, memoryContext, { ...dynamicOptions, writingStyle })}`;
}

export function buildChatMessages(save: SaveSlot, maxTurns = 6): ChatMessage[] {
  const usable = save.messages.filter(
    (m) => m.role === 'user' || m.role === 'assistant'
  );
  const slice = usable.slice(-maxTurns * 2);
  return slice.map((m) => {
    if (m.role === 'user') return { role: 'user' as const, content: m.content };
    // 旧存档里可能存有正文末尾重复的「【……你决定：】+ 1. 2. 3. 4.」选项列表，发给模型前剥掉；
    // 选项本身已由界面按钮提供，剥掉不会丢失剧情。只改请求，不改存档。
    const cleaned = stripTrailingChoiceBlock(m.content, false).cleanedText.trim();
    return { role: 'assistant' as const, content: cleaned || m.content };
  });
}

/** 末尾轻量格式提醒：附加在发给模型的最后一条用户消息尾部（不改动静态世界书前缀，不影响 Prompt Caching） */
export const GAME_STATE_FORMAT_REMINDER =
  '（文末必须严格输出合法 JSON 格式的 <game_state>...</game_state>，字符串内双引号需转义，不要用 Markdown 代码块包裹；3~4 个行动选项只能写在 <game_state> 的 choices 数组中，严禁在剧情正文里写出【……你决定：】或 1. 2. 3. 4. 行动选项列表。memory_updates 可选附带 \"visibility\": \"secret|known_by|public\", \"knownBy\": [\"知情NPC名\"]。）';

/** 给请求消息列表的最后一条用户消息追加格式提醒与当前人称铁律；若末尾不是用户消息则补一条用户提醒。仅作用于请求，不写入存档。 */
export function appendFormatReminder(
  messages: ChatMessage[],
  narrativePerson?: NarrativePerson,
  gender?: string,
  writingStyle?: WritingStyle,
  extraReminder = '',
  storyLength?: StoryLength
): ChatMessage[] {
  const range = getStoryLengthRange(storyLength);
  const briefNote = briefLengthNote(storyLength);
  const reminder =
    `（文末必须输出合法 JSON 的 <game_state>...</game_state>，不要用代码块包裹。3~4 个行动选项只写在 choices 里，严禁在剧情正文里写出选项列表。\n` +
    `${shortPersonRule(narrativePerson, gender)}正文约 ${range} 字。${briefNote}` +
    `\n同一反派或查案抓内鬼线一旦头目伏诛或已连演 2~3 回合，严禁再靠「灭口、失踪狱卒/杂役、还有幕后黑手」无限续杯，必须干脆大收官并切入全新剧情方向。` +
    '\n玩家输入均代表主角当场的行动或对在场人物说的话（不是向旁白提问，也不是把决定权交给模型）；若玩家只是发问、试探或征求意见（如「你打算怎么做」），须写主角向在场人物开口发问及对方的回应，严禁替主角越权拍板、跳过交涉或擅自代打后续大动作。' +
    `${extraReminder ? '\n' + extraReminder : ''}` +
    '\n本回合服药、耗符、送出或损毁的随身物务必写入 removeSkills（数量减少用同名更新）；经历数月或半年时 ageDelta 可填 0.25 或 0.5，勿填 0 吞掉时间。）';
  const out = messages.map((m) => ({ ...m }));
  const last = out[out.length - 1];
  if (last && last.role === 'user') {
    const isOpeningInstruction =
      last.content.startsWith('【启卷入世】') || /^【第\s*\d+\s*世重开】/.test(last.content);
    const currentContent = isOpeningInstruction
      ? last.content
      : `【主角本回合的行动或对在场人物的发言】\n${last.content}`;
    last.content = `${currentContent}\n\n${reminder}`;
    return out;
  }
  out.push({ role: 'user', content: reminder });
  return out;
}

/** 自由叙事 · 无束缚：只留极简叙事指引，不带通俗/古风的密文风禁令。 */
export const FREE_STYLE_RULE_BLOCK =
  '【自由叙事模式】用自然生动、有代入感的修仙小说笔法自由推进剧情（每回合正文约 600~1000 字），贴合玩家所选行动、场景气氛与人物性格顺势展开（日常可轻松鲜活、遇险自然紧张），不写战报腔或系统说明书腔；数值、物品与选项均交由末尾 <game_state> 处理。人物交谈尽量用直接对话并加中文双引号“……”，功法典籍用《……》，关键丹药、法宝、秘境或特殊名物可用【……】，便于界面高亮阅读。';

export function normalizeWritingStyle(v: unknown): WritingStyle {
  return v === 'free' ? 'free' : v === 'classical' ? 'classical' : 'plain';
}

/** 通俗大白话网文风铁律（默认，动态区，不改动静态世界书前缀） */
export const PLAIN_STYLE_RULE_BLOCK = `【通俗大白话网文风铁律】
1. 大白话讲透事情：用顺口、直白、通俗的现代网文白话写修仙故事（像《凡人修仙传》那样好懂），不打哑谜；严禁半文言、晦涩古文、故作高深的谜语或暗喻。物品、丹药、功法、线索或危险，直接说明用途、价钱、风险或和谁有关。
2. 对话与现场：人物说话口语接地气（不用现代网络热梗）。交涉、交易、威胁或套话用简短、带性格的现场对话演出，不写「某某说了一大堆」式汇报；斗法博弈直写招数、底牌与结果。动作对话落地到具体器物、银钱、伤痛和市井细节，少用抽象形容词。
3. 玩家刚选的行动必须写成这一回合的主场景：按发生顺序写清当场有谁、做了什么、说了什么、场面怎样推进；不要用一句概括代替过程（如只写「倒真把苦头忘了大半」就结束）。闲逛、吃喝、交际、休整同样写当场经过；无关的重复过程（扯皮、跑腿）可简写，但不能因此带过所选行动。修为、财物、线索等进展只能在所选行动写清后带出；支线、偷听来的消息或新线索也只能在其后出现，不能挤掉它的篇幅。
4. 篇幅：每回合正文约 600~1000 字，每段 2~3 句。
5. 严禁 AI 套话与战报说明腔：严禁以「你没有……」作为段落起手式（尤其首段第一句），勿堆砌「骤然」「微微」「不由得」「一丝」等口水词；严禁夹带【真实判定】、战报小标题或说明书腔，数值与物品变化交由末尾 <game_state> 处理。严禁“不是……而是……”“没有……只有……”“与其说……不如说……”这类排比转折句式；严禁油腻微动作套词（嘴角勾起一抹弧度、瞳孔骤缩、指节发白、喉结滚动、空气仿佛凝固、眼神晦暗不明、声音低沉沙哑、死一般的寂静）。
6. 遵循【因果真实法则】：主角在安全处安稳闭关、炼丹画符、养伤休整，且未结怨、未露财时，尊重玩家节奏，允许安稳推进数月或数载并收获进展，绝不平白“刚解决一个麻烦立刻又踹门塞来一个新麻烦”；一旦露财怀璧、出入黑市险地、结仇或已有暗线隐患，危机、盯梢、黑吃黑或报复须顺着真实利害自然爆发，不为让玩家安稳发育而抹平风险。
7. 收笔与【防模板收尾铁律】：其余回合不必写死成句号，不替玩家规划下一步。严禁末尾强行升华、喊口号或写预告式短句排比（如“真正的风暴才刚刚开始。”）；严禁每回合末段都安排同一位 NPC 走过来发问“接下来打算怎么走 / 要不要去某某地方”引出选项（选项已有底部按钮）。收尾方式每回合须有变化：可落在具体异常细节、他人私心流露、刚露头的新局或干脆的动作瞬间，也可停在独处环境、手头物件、一声响动或事情完成那一刻；玩家未主动找的 NPC 不必强行刷脸。
8. 成年人之间的亲密或情爱场面，须把过程本身按顺序写出，包括动作推进、双方反应、对话和感受；不淡出，不用「事后」「一番云雨之后」或一句概括跳过，过程写完前不切到穿衣、喝茶或讲剧情。亲密场面的直白写法仅在本回合行动或上一轮正文涉及亲密场面时另行完整附上。
【小说戏剧感与起承转合】人心拉扯与潜台词：交易、探话、拜访、谈判或结伴时，写出各人私心、试探、装糊涂、留后手与利益交换，不要一问一答走流程式白给信息。合理小波折与反差：非纯安稳闭关回合，办事中允许合情理的插曲或反差（如货主变卦加价、熟人截胡），有起承转合，不平铺直叙。活扣：非纯安稳闭关回合，主场景写完后，结尾可落在让人心头一动的具体细节或刚露头的局面上（如袖口露出的熟人信物、门缝塞进的无名便签）。「一事速结、严禁套娃」：常规办事、交易、探查、疗伤、寻物或局部冲突，1~2 回合内必须给出干脆明确的结果并办结；小波折须在当前回合内当场见分晓，严禁横生枝节拖到下一回合。活扣只引出新线索或新局面，不得推翻或拖长刚办成的事。「严禁套路复读与廉价逃脱」：严禁连续多回合重复同一桥段或线索道具（如连着几轮门缝塞纸条、抓一个小喽啰跑一个又牵出同伙）；同一冲突线推进 2~3 回合后必须阶段性大收官并切换新场景/新主题，绝不困在原地反复抓内鬼。严禁廉价放跑杂鱼：主角境界或血脉明显占优时，追击低阶目标应干脆拿下，不要为拖剧情让杂鱼次次靠迷烟或低阶遁符逃脱。
【正面文风样板 · 通俗网文】仅模仿行文质感与节奏，严禁照抄剧情。
李掌柜把算盘往柜台上一推：“这瓶聚气散，三十两，少一文都不卖。”你摸出钱袋，里面只剩二十二两碎银，又把一块缺了角的下品灵石搁上去。他捏起来对着灯看了看，皱眉说：“灵石成色一般，再添二两。”你把二两银子拍在桌上，拿了药就走。门外雨还没停，鞋底沾了一层泥。`;

export const PLAIN_STYLE_TAIL_REMINDER =
  `正文用通俗直白的大白话网文风，把事情和关键信息直接讲透、不打哑谜，约 600~1000 字，每段 2~3 句；玩家刚选的行动必须写成这一回合的主场景，按顺序写清当场有谁、做了什么、说了什么，不要用一句概括带过，支线或偷听来的消息只能写在所选行动之后且不能挤掉它；若玩家选定的行动是成年人之间的亲密或情爱场面，要把过程本身按顺序写出来，包括动作推进、双方反应、对话和感受，不要淡出，不要用「事后」「一番云雨之后」或一句概括跳过，也不要在过程写完前切到穿衣、喝茶或讲剧情；旁边的消息或新线索只能在这段过程写完之后再出现，不能代替它；${INTIMATE_SCENE_STYLE}多写现场对话与具体经过、少转述；节奏张弛有度，遵循【因果真实法则】（安全处安稳闭关且未结怨露财时绝不平白踹门塞麻烦；一旦露财怀璧、出入黑市险地、结仇或已有暗线隐患，危机、盯梢、黑吃黑或报复须顺着真实利害自然爆发，不为让玩家安稳发育而抹平风险）；勿以「你没有…」起手，勿堆砌「骤然」「微微」等口水词，勿写战报说明腔或【真实判定】。交互写出利益拉扯与合情理的小波折，非闭关回合可用具体细节留一个小说活扣，避免平铺直叙的流水账。`;

export function normalizeStoryLength(v: unknown): StoryLength {
  return v === 'brief' || v === 'short' || v === 'long' ? v : 'medium';
}

export function getStoryLengthRange(v: unknown): string {
  const len = normalizeStoryLength(v);
  if (len === 'brief') return '200~350';
  if (len === 'short') return '400~600';
  if (len === 'long') return '900~1300';
  return '600~900';
}

/** 极简速推时附加的短提醒；其他篇幅不附加，避免改变原有写法。 */
const BRIEF_LENGTH_NOTE = '极简干练，2~3 短段直写核心行动、对话与结果，不堆环境闲笔。';

function briefLengthNote(storyLength?: unknown): string {
  return normalizeStoryLength(storyLength) === 'brief' ? BRIEF_LENGTH_NOTE : '';
}

const INTIMATE_STYLE_TRIGGER_RE = /双修|亲密|情爱|同房|缠绵|欢好|拥吻|抚摸|褪衣|宽衣|床榻|洞房|春宵|温存|亲吻|交合|合欢/;

/** 本回合玩家输入或上一轮正文涉及亲密/情爱/双修场面时，才注入完整的亲密场面直白写法。 */
export function shouldInjectIntimateStyle(actionText?: string, recentNarrative?: string): boolean {
  return (
    (typeof actionText === 'string' && INTIMATE_STYLE_TRIGGER_RE.test(actionText)) ||
    (typeof recentNarrative === 'string' && INTIMATE_STYLE_TRIGGER_RE.test(recentNarrative))
  );
}

/** 从存档消息里取最近一条玩家行动与最近一轮正文（只读，不改存档）。 */
function latestTurnTexts(save: SaveSlot): { action: string; narrative: string } {
  const msgs = Array.isArray(save?.messages) ? save.messages : [];
  let action = '';
  let narrative = '';
  for (let i = msgs.length - 1; i >= 0 && (!action || !narrative); i--) {
    const m = msgs[i];
    if (!m || typeof m.content !== 'string') continue;
    if (!narrative && m.role === 'assistant') narrative = m.content;
    if (!action && m.role === 'user') action = m.content;
  }
  return { action, narrative };
}

export function buildStyleRule(
  style: unknown,
  storyLength?: unknown,
  actionText?: string,
  recentNarrative?: string
): string {
  const range = getStoryLengthRange(storyLength);
  const normalizedStyle = normalizeWritingStyle(style);
  const base =
    normalizedStyle === 'free'
      ? FREE_STYLE_RULE_BLOCK
      : normalizedStyle === 'classical'
        ? STYLE_RULE_BLOCK
        : PLAIN_STYLE_RULE_BLOCK;
  const text = base.replace(/600~1000/g, range);
  const note = briefLengthNote(storyLength);
  let body = note ? text + '\n' + note : text;
  if (shouldInjectIntimateStyle(actionText, recentNarrative)) body += '\n' + INTIMATE_SCENE_STYLE;
  return '【动态配置优先】若本段文风、篇幅字数或下方动态上下文的命格/破境规则与前文静态世界书存在差异，一律以本段及下方动态上下文为准。\n' + body;
}

export function styleTailReminder(style: unknown, storyLength?: unknown): string {
  const range = getStoryLengthRange(storyLength);
  const base = normalizeWritingStyle(style) === 'classical' ? STYLE_TAIL_REMINDER : PLAIN_STYLE_TAIL_REMINDER;
  const text = base.replace(/600~1000/g, range);
  const note = briefLengthNote(storyLength);
  return note ? text + note : text;
}
