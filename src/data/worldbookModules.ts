import {
  FULL_WORLDBOOK_STATIC_PREFIX,
  STATIC_OUTPUT_PROTOCOL_PREFIX,
} from './worldbook';
import { COMPACT_WORLDBOOK_STATIC_PREFIX } from './worldbookCompact';
import { JIUZHOU_LANDMARKS, JIUZHOU_REGIONS, type JiuzhouRegionId } from './jiuzhouMap';
import type { MemoryItem, SaveSlot, WorldbookMode } from '../types/game';

/**
 * 世界书按需模块化：把原 FULL_WORLDBOOK_STATIC_PREFIX 按章节标题切成若干「连续片段」。
 * 片段全部直接从原文 slice 出来，不新增、不改写任何一个字符；
 * 按原文顺序把全部片段拼回去，必须与原文完全一致。
 * src/data/worldbook.ts 本身不做任何修改。
 */

const W = FULL_WORLDBOOK_STATIC_PREFIX;

export type WorldbookPieceId =
  | 'core_ch1_ch2s1'
  | 'settlement_shop'
  | 'core_ch2s4'
  | 'realm_intro'
  | 'realm_mortal_tongling'
  | 'realm_yuhua_immortal'
  | 'realm_linggen'
  | 'region_intro'
  | 'region_qingzhou'
  | 'region_beijiang'
  | 'region_zhongzhou'
  | 'region_dark'
  | 'region_overseas'
  | 'region_npc_rule'
  | 'economy_craft'
  | 'dungeons_intro'
  | 'dungeon_1'
  | 'dungeon_2'
  | 'dungeon_3'
  | 'dungeon_4'
  | 'dungeon_5'
  | 'dungeon_6'
  | 'dungeon_7'
  | 'dungeon_8'
  | 'core_ch7s1'
  | 'world_events_lib'
  | 'core_ch8';

interface Boundary {
  id: WorldbookPieceId;
  marker: string;
  after?: string;
}

const BOUNDARIES: Boundary[] = [
  { id: 'core_ch1_ch2s1', marker: '# 一、世界总纲与时代底色' },
  { id: 'settlement_shop', marker: '## 2. 六维生平结算与点数发放' },
  { id: 'core_ch2s4', marker: '## 4. 跨世继承、重置与百世大限' },
  { id: 'realm_intro', marker: '# 三、修炼境界、破境铁律与寿元体系' },
  { id: 'realm_mortal_tongling', marker: '## 1. 武者境' },
  { id: 'realm_yuhua_immortal', marker: '## 3. 羽化境' },
  { id: 'realm_linggen', marker: '## 5. 灵根、功法品阶与修炼禁忌' },
  { id: 'region_intro', marker: '# 四、九州疆域、势力版图与生态格局' },
  { id: 'region_qingzhou', marker: '## 1. 青州与凡俗州府' },
  { id: 'region_beijiang', marker: '## 2. 北疆与镇妖关前线' },
  { id: 'region_zhongzhou', marker: '## 3. 中州圣域与修仙大宗' },
  { id: 'region_dark', marker: '## 4. 隐脉、暗网与魔道阴影' },
  { id: 'region_overseas', marker: '## 5. 海外仙岛与极西荒漠' },
  { id: 'region_npc_rule', marker: '*【NPC 行动铁律】' },
  { id: 'economy_craft', marker: '# 五、经济物价、丹药法宝与修仙百艺' },
  { id: 'dungeons_intro', marker: '# 六、各大秘境、古墓与绝地档案' },
  { id: 'dungeon_1', marker: '1. **刀祖古墓**', after: '# 六、' },
  { id: 'dungeon_2', marker: '2. **黑风妖渊**', after: '# 六、' },
  { id: 'dungeon_3', marker: '3. **太虚古墟**', after: '# 六、' },
  { id: 'dungeon_4', marker: '4. **寒渊灵窟**', after: '# 六、' },
  { id: 'dungeon_5', marker: '5. **焚天炎脉**', after: '# 六、' },
  { id: 'dungeon_6', marker: '6. **神衍遗址**', after: '# 六、' },
  { id: 'dungeon_7', marker: '7. **葬仙海眼**', after: '# 六、' },
  { id: 'dungeon_8', marker: '8. **无尽鬼市·暗拍场**', after: '# 六、' },
  { id: 'core_ch7s1', marker: '# 七、纯沙盒自由演化、跨世后手与动态事件库' },
  { id: 'world_events_lib', marker: '## 2. 动态世界事件库' },
  { id: 'core_ch8', marker: '# 八、AI 导演（DM）叙事引擎、属性联动与严格禁令' },
];

export interface WorldbookPiece {
  id: WorldbookPieceId;
  start: number;
  end: number;
  text: string;
}

function splitPieces(): { pieces: WorldbookPiece[]; ok: boolean } {
  const starts: number[] = [];
  let ok = true;
  let cursor = 0;
  for (const b of BOUNDARIES) {
    let from = cursor;
    if (b.after) {
      const a = W.indexOf(b.after);
      if (a < 0) ok = false;
      else from = Math.max(from, a);
    }
    const idx = W.indexOf(b.marker, from);
    if (
      idx < 0 ||
      (starts.length === 0 && idx !== 0) ||
      (starts.length > 0 && idx <= starts[starts.length - 1])
    ) {
      ok = false;
      starts.push(starts.length > 0 ? starts[starts.length - 1] : 0);
      continue;
    }
    starts.push(idx);
    cursor = idx;
  }
  const pieces = BOUNDARIES.map((b, i) => {
    const start = starts[i];
    const end = i + 1 < starts.length ? starts[i + 1] : W.length;
    return { id: b.id, start, end, text: W.slice(start, end) };
  });
  if (pieces.map((p) => p.text).join('') !== W) ok = false;
  return { pieces, ok };
}

const SPLIT = splitPieces();

/** 切分是否无损。若为 false，模块化自动退回全量世界书，保证不丢设定。 */
export const WORLDBOOK_SPLIT_OK = SPLIT.ok;

export const WORLDBOOK_PIECES: readonly WorldbookPiece[] = SPLIT.pieces;

/** 取原文中 [startMarker, endMarker) 之间的一段原文摘录（找不到时返回空串） */
function excerpt(startMarker: string, endMarker: string, after?: string): string {
  const from = after ? Math.max(0, W.indexOf(after)) : 0;
  const s = W.indexOf(startMarker, from);
  if (s < 0) return '';
  const e = W.indexOf(endMarker, s + startMarker.length);
  if (e < 0) return '';
  return W.slice(s, e);
}

/** 精简物价丹毒锚点：两段均为世界书原文摘录（物价锚点 + 丹毒机制），未新写任何文字 */
export const ECONOMY_BRIEF_ANCHOR = [
  excerpt('- **修仙货币**', '  - 一件下品法器', '# 五、').trimEnd(),
  excerpt('- **丹毒机制**', '- **常见丹药分类**', '# 五、').trimEnd(),
]
  .filter(Boolean)
  .join('\n');

/** 暗网传闻简引：世界书原文摘录（隐脉暗网标题 + 神衍门余脉 + 无尽鬼市），未新写任何文字 */
export const DARK_RUMOR_BRIEF = excerpt('## 4. 隐脉、暗网与魔道阴影', '- **魔道残魂与古老器灵**').trimEnd();

export function normalizeWorldbookMode(v: unknown): WorldbookMode {
  if (v === 'full') return 'full';
  if (v === 'modular') return 'modular';
  return 'compact';
}

export interface WorldbookTurnInput {
  save: SaveSlot;
  /** 本回合玩家行动文本（开篇时为开篇指令） */
  actionText?: string;
  /** 是否为本世开篇回合 */
  isOpening?: boolean;
  pinnedMemories?: MemoryItem[];
  recalledMemories?: MemoryItem[];
}

export type WorldbookModuleName =
  | 'CORE_OVERVIEW'
  | 'REALM_MORTAL_TONGLING'
  | 'REALM_YUHUA_IMMORTAL'
  | 'SETTLEMENT_SHOP'
  | 'REGION_QINGZHOU'
  | 'REGION_BEIJIANG'
  | 'REGION_ZHONGZHOU'
  | 'REGION_DARK'
  | 'REGION_DARK_BRIEF'
  | 'REGION_OVERSEAS'
  | 'ECONOMY_CRAFT'
  | 'ECONOMY_BRIEF_ANCHOR'
  | 'DUNGEONS'
  | 'WORLD_EVENTS_LIB'
  | 'OUTPUT_PROTOCOL';

const REGION_ORDER: JiuzhouRegionId[] = ['qingzhou', 'beijiang', 'zhongzhou', 'yinmai', 'haiwai'];

const REGION_PIECE: Record<JiuzhouRegionId, WorldbookPieceId> = {
  qingzhou: 'region_qingzhou',
  beijiang: 'region_beijiang',
  zhongzhou: 'region_zhongzhou',
  yinmai: 'region_dark',
  haiwai: 'region_overseas',
};

const REGION_MODULE: Record<JiuzhouRegionId, WorldbookModuleName> = {
  qingzhou: 'REGION_QINGZHOU',
  beijiang: 'REGION_BEIJIANG',
  zhongzhou: 'REGION_ZHONGZHOU',
  yinmai: 'REGION_DARK',
  haiwai: 'REGION_OVERSEAS',
};

const DUNGEON_KEYWORDS: Record<number, string[]> = {
  1: ['刀祖古墓', '刀祖'],
  2: ['黑风妖渊', '妖渊'],
  3: ['太虚古墟', '古墟'],
  4: ['寒渊灵窟', '寒渊'],
  5: ['焚天炎脉', '焚天'],
  6: ['神衍遗址'],
  7: ['葬仙海眼', '海眼'],
  8: ['暗拍场', '暗拍'],
};

const DUNGEON_GENERIC = ['秘境', '古墓', '绝地', '险地', '遗迹'];

const ECONOMY_KEYWORDS = ['坊市', '买', '卖', '灵石', '丹', '符', '阵', '器', '宝', '交易', '拍卖', '炼丹', '画符'];

const SETTLEMENT_KEYWORDS = ['轮回', '转世', '百世书结算', '点数', '结算', '坐化', '兑换'];

const YUHUA_KEYWORDS = ['羽化', '飞升', '仙人'];

const RISK_EVENT_KEYWORDS = ['黑市', '鬼市', '坊市', '交易', '灵石', '重宝', '夜路', '山林', '妖兽', '邪修', '押镖', '仇家', '追查', '突破', '冲关', '受伤'];

const MOVE_KEYWORDS = ['前往', '赶往', '动身', '启程', '离开', '出发', '远行', '上路', '赶路', '跋涉'];

function regionsInText(text: string): Set<JiuzhouRegionId> {
  const out = new Set<JiuzhouRegionId>();
  const s = String(text || '');
  if (!s) return out;
  for (const r of JIUZHOU_REGIONS) {
    if (r.matchKeywords.some((kw) => s.includes(kw))) out.add(r.id);
  }
  for (const lm of JIUZHOU_LANDMARKS) {
    if (lm.matchKeywords.some((kw) => s.includes(kw))) out.add(lm.regionId);
  }
  // 「魔道残魂」「古老器灵」在世界书中属于隐脉暗网一节
  if (/魔道|残魂|器灵|猫胆|玄龟/.test(s)) out.add('yinmai');
  return out;
}

function includesAny(text: string, kws: string[]): boolean {
  return kws.some((k) => text.includes(k));
}

type RealmBand = 'low' | 'gold' | 'high' | 'unknown';

export function classifyRealmBand(realm: string): RealmBand {
  const r = String(realm || '').trim();
  if (!r) return 'unknown';
  if (/羽化|仙人|飞升/.test(r)) return 'high';
  if (/金丹|金身|法相|知命|信命|改命|逆天/.test(r)) return 'gold';
  if (/凡人|武者|武徒|后天|先天|通灵|入门|初窥|凝神|神识|神通|灵台|江湖/.test(r)) return 'low';
  return 'unknown';
}

function memoryText(list: MemoryItem[] | undefined): string {
  return (list ?? [])
    .map((m) => `${m.title || ''} ${m.content || ''} ${(m.tags ?? []).join(' ')}`)
    .join('\n');
}

export interface ModularWorldbookResult {
  text: string;
  modules: WorldbookModuleName[];
  dungeons: number[];
}

/** 按当前局势挑选世界书模块，按原文顺序拼装（片段之间不插入任何新字符） */
export function buildModularWorldbook(input: WorldbookTurnInput): ModularWorldbookResult {
  const { save } = input;
  const s = save.state;
  const action = String(input.actionText ?? '');
  const recalled = memoryText(input.recalledMemories);
  const pinned = memoryText(input.pinnedMemories);
  const activeEvents = (save.worldEvents ?? []).filter(
    (e) => e.status === 'active' && e.lifeNumber === s.lifeNumber
  );
  const eventsText = activeEvents.map((e) => `${e.title} ${e.summary} ${e.location}`).join('\n');
  const assistants = save.messages.filter((m) => m.role === 'assistant');
  const recentStory = assistants
    .slice(-2)
    .map((m) => m.content)
    .join('\n');
  const isOpening = Boolean(input.isOpening) || assistants.length === 0;
  const turnNumber = assistants.length + 1; // 本世第几回合（开篇为第 1 回合）
  const placeText = [s.identity.region, s.identity.faction, s.identity.origin].filter(Boolean).join(' ');

  const selected = new Set<WorldbookPieceId>();
  const modules: WorldbookModuleName[] = [];
  const add = (...ids: WorldbookPieceId[]) => ids.forEach((id) => selected.add(id));

  // 常驻核心
  add('core_ch1_ch2s1', 'core_ch2s4', 'core_ch7s1', 'core_ch8');
  modules.push('CORE_OVERVIEW');

  // 境界（第三章引言与灵根功法禁忌随任一境界模块一起带上）
  const band = classifyRealmBand(s.realm);
  const loadMortal = band === 'low' || band === 'gold' || band === 'unknown';
  const loadYuhua =
    band === 'gold' || band === 'high' || band === 'unknown' || includesAny(action, YUHUA_KEYWORDS);
  add('realm_intro', 'realm_linggen');
  if (loadMortal) {
    add('realm_mortal_tongling');
    modules.push('REALM_MORTAL_TONGLING');
  }
  if (loadYuhua) {
    add('realm_yuhua_immortal');
    modules.push('REALM_YUHUA_IMMORTAL');
  }

  // 结算与轮回商店
  const hpRatio = s.maxHp > 0 ? s.hp / s.maxHp : 1;
  const nearDeath = hpRatio <= 0.35 || s.age >= s.maxAge - 3;
  if (nearDeath || Boolean(save.pendingSettlement) || includesAny(action, SETTLEMENT_KEYWORDS)) {
    add('settlement_shop');
    modules.push('SETTLEMENT_SHOP');
  }

  // 地域：当前所在大区 + 本回合行动 / 召回记忆 / 置顶记忆 / 活跃事件提及的大区
  const currentRegions = regionsInText(placeText);
  const mentioned = regionsInText([action, recalled, pinned, eventsText].join('\n'));
  const regions = new Set<JiuzhouRegionId>([...currentRegions, ...mentioned]);
  if (currentRegions.size === 0) {
    // 当前所在地识别不出所属大区：宁可多带，五大区全部挂载
    REGION_ORDER.forEach((id) => regions.add(id));
  }
  add('region_intro', 'region_npc_rule');
  for (const id of REGION_ORDER) {
    if (regions.has(id)) {
      add(REGION_PIECE[id]);
      modules.push(REGION_MODULE[id]);
    }
  }
  const darkFull = regions.has('yinmai');
  if (!darkFull) modules.push('REGION_DARK_BRIEF');

  // 经济与百艺
  const economyFull = isOpening || includesAny([action, recentStory].join('\n'), ECONOMY_KEYWORDS);
  if (economyFull) {
    add('economy_craft');
    modules.push('ECONOMY_CRAFT');
  } else {
    modules.push('ECONOMY_BRIEF_ANCHOR');
  }

  // 秘境
  const dungeonScan = [placeText, action, recalled, pinned, eventsText, recentStory].join('\n');
  const dungeons: number[] = [];
  for (let k = 1; k <= 8; k++) {
    if (includesAny(dungeonScan, DUNGEON_KEYWORDS[k])) dungeons.push(k);
  }
  if (dungeons.length === 0 && includesAny([placeText, action, eventsText].join('\n'), DUNGEON_GENERIC)) {
    for (let k = 1; k <= 8; k++) dungeons.push(k);
  }
  if (dungeons.length > 0) {
    add('dungeons_intro');
    dungeons.forEach((k) => add(`dungeon_${k}` as WorldbookPieceId));
    modules.push('DUNGEONS');
  }

  // 动态事件库：跨世开篇、每逢第 5/10/15… 回合、换地
  const crossLifeOpening = isOpening && s.lifeNumber > 1;
  const lastAssistant = assistants[assistants.length - 1];
  const prevRegion = lastAssistant?.stateSnapshotBefore?.identity?.region;
  const regionChanged = Boolean(prevRegion && prevRegion !== s.identity.region);
  const movedByAction =
    includesAny(action, MOVE_KEYWORDS) && [...mentioned].some((id) => !currentRegions.has(id));
  // 涉险 / 是非语境：本回合行动、最近 2 轮正文、活跃暗线或记忆中出现时按需加载
  const hiddenThreadText = (save.hiddenThreads ?? [])
    .filter((t) => t && !t.resolved && t.createdLife === s.lifeNumber)
    .map((t) => `${t.title} ${t.detail} ${t.actor ?? ''}`)
    .join('\n');
  const riskContext = [action, recentStory, hiddenThreadText, recalled, pinned, eventsText].join('\n');
  const riskySituation = RISK_EVENT_KEYWORDS.some((kw) => riskContext.includes(kw));
  if (
    crossLifeOpening ||
    (!isOpening && turnNumber % 5 === 0) ||
    regionChanged ||
    movedByAction ||
    riskySituation
  ) {
    add('world_events_lib');
    modules.push('WORLD_EVENTS_LIB');
  }

  // 按原文顺序输出；暗网简引放在暗网一节原来的位置，物价锚点放在第五章原来的位置
  const parts: string[] = [];
  for (const p of SPLIT.pieces) {
    if (selected.has(p.id)) {
      parts.push(p.text);
      continue;
    }
    if (p.id === 'region_dark' && !darkFull && DARK_RUMOR_BRIEF) {
      parts.push(DARK_RUMOR_BRIEF + '\n\n');
    }
    if (p.id === 'economy_craft' && !economyFull && ECONOMY_BRIEF_ANCHOR) {
      parts.push(ECONOMY_BRIEF_ANCHOR + '\n\n');
    }
  }
  modules.push('OUTPUT_PROTOCOL');
  return { text: parts.join(''), modules, dungeons };
}

/**
 * 系统提示词开头的世界书部分（含第九章输出协议）。
 * full：与原来完全相同；modular：按局势拼装的模块 + 原样的输出协议。
 */
export function buildWorldbookPrefix(
  mode: unknown,
  input: WorldbookTurnInput
): { text: string; mode: WorldbookMode; modules: WorldbookModuleName[] } {
  const m = normalizeWorldbookMode(mode);
  if (m === 'compact') {
    return {
      text: COMPACT_WORLDBOOK_STATIC_PREFIX,
      mode: 'compact',
      modules: [],
    };
  }
  if (m === 'full' || !WORLDBOOK_SPLIT_OK) {
    return {
      text: `${FULL_WORLDBOOK_STATIC_PREFIX}\n${STATIC_OUTPUT_PROTOCOL_PREFIX}`,
      mode: 'full',
      modules: [],
    };
  }
  const mod = buildModularWorldbook(input);
  return {
    text: `${mod.text}\n${STATIC_OUTPUT_PROTOCOL_PREFIX}`,
    mode: 'modular',
    modules: mod.modules,
  };
}
