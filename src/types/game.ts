export type ThemeMode = 'ink' | 'paper';

export type ApiProtocol = 'openai' | 'gemini';

export type EmbeddingProtocol = 'openai' | 'gemini';

/** 向量记忆某个预设独立保存的填写内容 */
export interface EmbeddingPresetProfile {
  protocol: EmbeddingProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface EmbeddingConfig {
  enabled: boolean;
  presetId: string;
  /** 按向量预设 ID 独立保存各自填过的 protocol / baseUrl / apiKey / model */
  presetProfiles?: Record<string, EmbeddingPresetProfile>;
  protocol: EmbeddingProtocol;
  reuseMainCredentials: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  topK: number;
  recentTurns: number;
}

export type ImageGenProtocol = 'openai-images' | 'chat-image';
export type ImageGenKeySource = 'custom' | 'chat' | 'embedding';
export type ImageGenSize = '768x1024' | '1024x1024' | '1024x768';

/** 立绘生图某个「协议 + 密钥来源」组合独立保存的填写内容 */
export interface ImageGenProfile {
  baseUrl: string;
  apiKey: string;
  model: string;
  stylePrompt: string;
}

export interface ImageGenConfig {
  protocol: ImageGenProtocol;
  keySource: ImageGenKeySource;
  baseUrl: string;
  apiKey: string;
  model: string;
  size: ImageGenSize;
  stylePrompt: string;
  /** 按「协议::密钥来源」独立保存各自填过的 baseUrl / apiKey / model / stylePrompt */
  profiles?: Record<string, ImageGenProfile>;
}

export type NarrativePerson = 'second' | 'third' | 'first';
export type WritingStyle = 'plain' | 'classical' | 'free';
export type StoryLength = 'brief' | 'short' | 'medium' | 'long';
export type ThinkingMode = 'default' | 'off' | 'low' | 'high';
export type BodyFontMode = 'serif' | 'sans';
/** 正文字号档位：小 / 标准 / 大 / 特大 */
export type StoryFontSize = 'sm' | 'md' | 'lg' | 'xl';

export type AmbientSoundMode = 'off' | 'rain' | 'wind' | 'furnace';

export interface AudioConfig {
  sfxEnabled: boolean;
  hapticsEnabled?: boolean;
  ambient: AmbientSoundMode;
  volume: number; // 0 ~ 100
}

/** 对话模型某个渠道预设独立保存的配置 */
export interface ApiPresetProfile {
  protocol: ApiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature?: number;
  /** 用户是否亲手调过温度（可选；旧档案没有此标记） */
  temperatureCustomized?: boolean;
  disableStreaming?: boolean;
  thinkingMode?: ThinkingMode;
}

/** 后台辅助模型（天道裁判 / 跨世演化）配置 */
export interface AuxModelConfig {
  /** chat 复用当前对话模型（默认）/ custom 独立配置按量快模型 */
  keySource: 'chat' | 'custom';
  protocol?: ApiProtocol;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}

/** 世界书加载模式：compact 精简自由（默认）/ modular 按需提速 / full 全量静态 */
export type WorldbookMode = 'compact' | 'modular' | 'full';

export interface ApiConfig {
  presetId: string;
  /** 按渠道预设 ID 独立保存各自的配置，切换预设互不覆盖 */
  presetProfiles?: Record<string, ApiPresetProfile>;
  protocol: ApiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  /** 关闭流式（中转站兼容模式）：开启后主对话直接走非流式请求，默认 false */
  disableStreaming?: boolean;
  /** 思考强度（控制首字速度）：default 默认不传 / off 极速少思考 / low 轻思考 / high 深思考 */
  thinkingMode?: ThinkingMode;
  /** 叙事人称：second 第二人称（你，默认）/ third 第三人称（他/她）/ first 第一人称（我） */
  narrativePerson?: NarrativePerson;
  /** 正文文风：plain 通俗大白话（默认）/ classical 典雅古风 */
  writingStyle?: WritingStyle;
  /** 单轮篇幅长度：brief 极简速推(200~350字) / short 精炼快速(400~600字) / medium 标准(600~900字，默认) / long 详尽长文(900~1300字) */
  storyLength?: StoryLength;
  /** 正文字体：serif 古风宋体（默认）/ sans 清爽黑体 */
  bodyFont?: BodyFontMode;
  /** 正文字号：sm 小 14px / md 标准 16px（默认）/ lg 大 18px / xl 特大 20px */
  storyFontSize?: StoryFontSize;
  /** 世界书加载模式（全局偏好，不随渠道预设切换而改变）：compact 精简自由（默认）/ modular 按需挂载 / full 全量静态 */
  worldbookMode?: WorldbookMode;
  /** 转生时启用 AI 推演沧海桑田（全局偏好，默认 true；关闭则只用本地保底，零调用） */
  crossLifeAiEvolution?: boolean;
  /** 启用暗骰天命判定（全局偏好，默认 true；纯本地随机，零额外调用） */
  fateDiceEnabled?: boolean;
  /** 后台辅助模型（天道裁判 / 跨世演化）配置（全局偏好，不随渠道预设切换而改变） */
  auxModel?: AuxModelConfig;
  /** 转生时启用 AI 推演沧海桑田（新字段，可选；未设置时沿用旧字段 crossLifeAiEvolution，默认 true） */
  enableCrossLifeEvolution?: boolean;
  /** 启用 AI 天道暗骰裁判（新字段，可选；未设置时沿用旧字段 fateDiceEnabled，默认 true） */
  enableAiFateJudge?: boolean;
  /** 显示每回合耗时与 Token 统计（默认 true） */
  showTurnStats?: boolean;
  /** 启用后台江湖暗线与记忆/前情精炼（默认 true；关闭则跳过回合后的后台自动调用，记忆阁手动整理仍可用） */
  enableHiddenDirector?: boolean;
  /** 启用九州纪元大劫（默认 true；关闭后不再酝酿或推进大劫） */
  enableWorldCalamity?: boolean;
  embedding: EmbeddingConfig;
  imageGen?: ImageGenConfig;
  audio?: AudioConfig;
}

export type MemoryCategory =
  | 'character'
  | 'location'
  | 'karma'
  | 'technique'
  | 'event'
  | 'vow';

export type MemoryStatus = 'active' | 'resolved';

/** 记忆可见性（信息差）：secret 仅主角独知 / known_by 仅部分 NPC 知情 / public 公开（默认，旧记忆缺省按 public） */
export type MemoryVisibility = 'secret' | 'known_by' | 'public';

export interface MemoryItem {
  id: string;
  saveId: string;
  lifeNumber: number;
  category: MemoryCategory;
  title: string;
  content: string;
  tags: string[];
  importance: 1 | 2 | 3 | 4 | 5;
  pinned: boolean;
  status: MemoryStatus;
  embedding: number[] | null;
  embeddingModel: string | null;
  createdAt: number;
  updatedAt: number;
  /** 自动抽取该记忆的回合（AI 消息 ID）；手动铭刻与轮回生平纪要不填 */
  sourceTurnId?: string;
  /** 将该既有记忆由 active 改为 resolved 的回合（AI 消息 ID） */
  resolvedByTurnId?: string;
  /** 后续回合就地修改本条记忆前的轻量快照（绑定修改回合 ID，用于撤回/重新生成还原） */
  previousSnapshots?: MemorySnapshot[];
  /** 关联核心实体名（如 ["紫衣门", "青云集", "北坡枯松"]），由模型输出或本地自动提取 */
  entities?: string[];
  /** 被哪条新记忆替代（旧事实过时）；检索时自动排除，记忆阁仍可查看 */
  supersededBy?: string;
  /** 标记 supersededBy 的回合（AI 消息 ID），用于撤回/重新生成时还原 */
  supersededByTurnId?: string;
  /** 信息差可见性（可选；缺省视为 public） */
  visibility?: MemoryVisibility;
  /** 仅当 visibility === 'known_by' 时记录知情 NPC 名字（去重、最多 8 人） */
  knownBy?: string[];
}

export interface MemorySnapshot {
  turnId: string;
  title: string;
  content: string;
  category: MemoryCategory;
  tags: string[];
  status: MemoryStatus;
  importance: 1 | 2 | 3 | 4 | 5;
  pinned: boolean;
  embedding: number[] | null;
  embeddingModel: string | null;
  updatedAt: number;
  resolvedByTurnId?: string;
  entities?: string[];
  /** 修改前的可见性（缺省视为 public） */
  visibility?: MemoryVisibility;
  /** 修改前的知情者名单 */
  knownBy?: string[];
}

export interface MemoryRelationInput {
  from: string;
  rel: string;
  to: string;
}

export interface MemoryUpdateInput {
  action?: 'add' | 'update';
  id?: string;
  category?: MemoryCategory | string;
  title: string;
  content: string;
  tags?: string[];
  importance?: number;
  status?: MemoryStatus;
  pinned?: boolean;
  /** 可选：本条记忆关联的核心实体名 */
  entities?: string[];
  /** 可选：本条记忆涉及的实体关系 */
  relations?: MemoryRelationInput[];
  /** 可选：被本条替代的旧记忆标题 */
  supersedes?: string | string[];
  /** 可选：信息差可见性 secret | known_by | public */
  visibility?: MemoryVisibility | string;
  /** 可选：知情 NPC 名字列表 */
  knownBy?: string[];
  known_by?: string[];
}

/** 实体关系图谱的一条边（按 saveId 隔离） */
export interface MemoryEdge {
  id: string;
  saveId: string;
  fromEntity: string;
  relation: string;
  toEntity: string;
  lifeNumber: number;
  weight: number;
  status: 'active' | 'resolved';
  /** 首次写入该边的回合（AI 消息 ID）；撤回/重新生成该回合时删除 */
  sourceTurnId?: string;
  /** 产生该边的记忆 ID（手动删除记忆时不强制清理） */
  sourceMemoryIds?: string[];
  updatedAt: number;
}

export interface MemoryRecallSnapshotItem {
  id: string;
  title: string;
  lifeNumber: number;
  category: MemoryCategory;
  score: number;
  pinned: boolean;
  status: MemoryStatus;
}

export interface RecalledTurnExcerpt {
  lifeNumber: number;
  turnIndex: number;
  excerpt: string;
  score: number;
}

export interface MemoryRecallSnapshot {
  engine: 'vector' | 'lexical';
  fallbackReason?: string;
  pinnedCount: number;
  recalledCount: number;
  items: MemoryRecallSnapshotItem[];
  /** 本回合捞回的往昔剧情原文片段数（可选，老存档没有） */
  excerptCount?: number;
  /** 本回合捞回的往昔剧情原文片段（可选） */
  excerpts?: RecalledTurnExcerpt[];
}

export type CharacterRace = 'human' | 'yao';

export type BackgroundQuality = '普通' | '精良' | '稀有' | '传世';

export interface BackgroundCard {
  id: string;
  title: string;
  quality: BackgroundQuality;
  initialRealm: string;
  initialAge: number;
  initialMaxAge: number;
  gender: '男' | '女';
  suggestedName: string;
  origin: string;
  faction: string;
  region: string;
  wealth: string;
  items: string[];
  skills: string[];
  summary: string;
  openingHook: string;
  /** 种族（可选，老存档/旧卡缺省视为人族） */
  race?: CharacterRace;
  /** 妖族本体种类（可选） */
  yaoSpecies?: string;
}

export type RatingGrade = '凡庸' | '坚韧' | '惊鸿' | '逆命' | '传世' | '绝巅';

export interface SkillEntry {
  name: string;
  category: '功法' | '秘术' | '百艺' | '随身物';
  rank?: string;
  /** 品阶，如 凡阶、黄阶下品、玄阶下品、三阶下品、中品法器、古宝残片；rank 专用于熟练度 */
  grade?: string;
  isPastLifeMemory?: boolean;
  note?: string;
  /** 是否设为「当前主修」，最多置顶 3 门 */
  isPrimary?: boolean;
  /** 是否已「封存/淘汰」，封存后不再发给 AI */
  archived?: boolean;
}

export interface KarmaEntry {
  id: string;
  title: string;
  detail: string;
  lifeCreated: number;
  resolved?: boolean;
}

export interface ReincarnationHeritage {
  aptitudeIndex: number;
  comprehensionIndex: number;
  bloodlineIndex: number;
  points: number;
  traits: string[];
  activeSingleLifeOptions: string[];
  singleLifeNotes?: string;
  /** 本世深度刻印的前世功法 / 秘术 / 百艺名称（可选，老存档没有） */
  imprintedSkillName?: string;
}

export interface IdentityInfo {
  name: string;
  gender: string;
  origin: string;
  faction: string;
  region: string;
  /** 种族（可选，缺省视为人族） */
  race?: CharacterRace;
  /** 妖族本体种类（可选，仅妖族有意义） */
  yaoSpecies?: string;
}

export interface CharacterState {
  lifeNumber: number;
  age: number;
  /** 不足 1 岁的小数年数累计（如数月 0.25、半年 0.5），满 1 进位到 age（可选，老存档缺省视为 0） */
  ageRemainder?: number;
  maxAge: number;
  hp: number;
  maxHp: number;
  realm: string;
  wealth: string;
  pillToxicity: number;
  heritage: ReincarnationHeritage;
  identity: IdentityInfo;
  skills: SkillEntry[];
  karma: KarmaEntry[];
  openingBackground: string;
}

export interface StateDeltaPill {
  label: string;
  tone: 'positive' | 'negative' | 'gold' | 'neutral';
}

export interface HighlightEvent {
  type: 'breakthrough' | 'treasure' | 'echo' | 'crisis';
  title: string;
  detail?: string;
}

/** 轮回点数逐条明细（天道结算官核算） */
export interface SettlementPointBreakdownItem {
  dimension: string;
  deed: string;
  points: number;
}

export interface SettlementData {
  summary: string;
  rating: RatingGrade;
  pointsEarned: number;
  causeOfDeath?: string;
  highlightEvents?: string[];
  /** 逐条点数明细（可选，老存档没有） */
  pointBreakdown?: SettlementPointBreakdownItem[];
  /** 是否已由天道结算官完成核算（可选，防止同一世重复调用） */
  judgedByAi?: boolean;
  /** 本世结算是否已经发起过一次天道核算（成功或失败都记为已尝试，避免反复重试） */
  judgeAttempted?: boolean;
}

export interface GameStatePayload {
  ageDelta?: number;
  age?: number;
  maxAgeDelta?: number;
  maxAge?: number;
  hp?: number;
  hpDelta?: number;
  maxHp?: number;
  realm?: string;
  identity?: Partial<IdentityInfo> | string;
  region?: string;
  faction?: string;
  wealth?: string;
  pillToxicityDelta?: number;
  pillToxicity?: number;
  addSkills?: (SkillEntry | string)[];
  removeSkills?: string[];
  skills?: (SkillEntry | string)[];
  addKarma?: (Partial<KarmaEntry> | string)[];
  resolveKarma?: string[];
  karma?: (Partial<KarmaEntry> | string)[];
  memory_updates?: MemoryUpdateInput[];
  memoryUpdates?: MemoryUpdateInput[];
  highlightEvent?: HighlightEvent | null;
  choices?: string[];
  triggerReincarnation?: boolean;
  ascended?: boolean;
  settlement?: Partial<SettlementData> | null;
  notes?: string[];
  event_updates?: EventUpdatesInput | EventUpdateAddInput[];
  eventUpdates?: EventUpdatesInput | EventUpdateAddInput[];
  npc_updates?: NpcUpdateInput[] | { upsert?: NpcUpdateInput[]; add?: NpcUpdateInput[]; update?: NpcUpdateInput[] };
  npcUpdates?: NpcUpdateInput[] | { upsert?: NpcUpdateInput[]; add?: NpcUpdateInput[]; update?: NpcUpdateInput[] };
}

export type WorldEventCategory = 'opportunity' | 'danger' | 'rumor' | 'commission' | 'realm';
export type WorldEventRisk = '低险' | '中险' | '高险';
export type WorldEventStatus = 'active' | 'resolved' | 'dismissed';

export interface WorldEvent {
  id: string;
  title: string;
  summary: string;
  location: string;
  category: WorldEventCategory;
  risk: WorldEventRisk;
  status: WorldEventStatus;
  lifeNumber: number;
  createdTurnId?: string;
  resolvedTurnId?: string;
  createdAt: number;
  /** 刷出后拖延未处理的回合数（旧存档缺省按 0） */
  turnsElapsed?: number;
  /** 前端兜底生成该事件的回合 ID（与 createdTurnId 一致，便于撤回/重生成回滚） */
  sourceTurnId?: string;
  /** 使本事件 turnsElapsed +1 的回合 ID 列表（用于撤回/重新生成精准回滚） */
  agedTurnIds?: string[];
}

export interface EventUpdateAddInput {
  id?: string;
  title?: string;
  summary?: string;
  description?: string;
  location?: string;
  category?: string;
  risk?: string;
}

export interface EventUpdatesInput {
  add?: Array<EventUpdateAddInput | string>;
  resolve?: Array<string | { id?: string; title?: string }>;
}

export interface AddedEventPill {
  id: string;
  title: string;
  category?: WorldEventCategory;
  risk?: WorldEventRisk;
}


export type NpcStatus = 'alive' | 'dead' | 'unknown';

export interface NpcSnapshot {
  turnId: string;
  title: string;
  gender: string;
  realm: string;
  appearance: string;
  personality: string;
  affinity: number;
  status: NpcStatus;
  summary: string;
  updatedAt: number;
  /** 可选：该回合修改前的近况图谋 */
  currentGoal?: string;
  /** 可选：该回合修改前的去向 */
  location?: string;
  /** 可选：该回合修改前的身心状态 */
  condition?: string;
  /** 可选：该回合修改前的年龄（岁） */
  age?: number;
  /** 可选：该回合修改前归档的前世旧情/旧怨，撤回时一并还原 */
  pastLifeAffinity?: number;
  /** 可选：该回合修改前，这份旧情产生于第几世 */
  pastLifeAffinityLife?: number;
}

export interface NpcProfile {
  id: string;
  name: string;
  title: string;
  gender: string;
  realm: string;
  appearance: string;
  personality: string;
  affinity: number;
  status: NpcStatus;
  metLife: number;
  summary: string;
  /** 该 NPC 自己眼下正在图谋或奔波的事（可选，最多 36 字） */
  currentGoal?: string;
  /** 当前大致所在地域或去向（可选，最多 20 字） */
  location?: string;
  /** 当下身心状态（可选，最多 20 字；空即康健） */
  condition?: string;
  /** 年龄（正整数岁数，可选；老存档没有） */
  age?: number;
  /** 归档的上一世旧情/旧怨数值，仅供人物志回看；老存档没有 */
  pastLifeAffinity?: number;
  /** 该旧情产生于第几世；老存档没有 */
  pastLifeAffinityLife?: number;
  imageKey?: string;
  sourceTurnId?: string;
  updatedAt: number;
  historySnapshots?: NpcSnapshot[];
}

export interface NpcUpdateInput {
  id?: string;
  name?: string;
  title?: string;
  gender?: string;
  realm?: string;
  appearance?: string;
  personality?: string;
  affinityDelta?: number;
  affinity_delta?: number;
  affinity?: number;
  status?: string;
  summary?: string;
  currentGoal?: string;
  current_goal?: string;
  location?: string;
  condition?: string;
  /** 年龄（正整数岁数，可选） */
  age?: number;
}

export interface NpcChangePill {
  id: string;
  name: string;
  kind: 'new' | 'up' | 'down' | 'dead' | 'update';
  delta?: number;
  affinity: number;
  relationLabel: string;
  tone: 'positive' | 'negative' | 'gold' | 'neutral';
}

export interface EraChronicle {
  year: number;
  lifeNumber: number;
  text: string;
  /** 跨世演化的关键故人变迁（精简，可选；新一世前 3 回合注入） */
  evolutionNpcNotes?: string[];
  /** 跨世演化来源（可选） */
  evolutionSource?: 'ai' | 'local_fallback';
  /** 跨世跨越的年数（可选） */
  yearJump?: number;
}

/** 暗骰结果档位：新版为 大失败 / 失手 / 险胜 / 顺遂 / 大成功；小挫折 / 平顺 为旧版档位，仅用于兼容旧存档 */
export type FateOutcome = '大失败' | '小挫折' | '平顺' | '顺遂' | '大成功' | '失手' | '险胜';

export interface FateRollModifier {
  label: string;
  value: number;
}

/** 暗骰天命结果（纯本地计算） */
export interface FateRollResult {
  rawRoll: number;
  modifier: number;
  finalRoll: number;
  outcome: FateOutcome;
  modifiers: FateRollModifier[];
  /** 触发原因（旧版为命中的意图关键词等；新版为裁判局势分析） */
  trigger: string;
  /** 新版标记：'ai_judge' 表示由 AI 天道裁判 + 本地真随机产生 */
  kind?: 'ai_judge' | 'realm_crush';
  /** AI 裁判定出的难度（15~92） */
  dc?: number;
  /** AI 裁判的局势分析 */
  reason?: string;
  onSuccessHint?: string;
  onFailHint?: string;
}

/** 每回合耗时与 Token 用量（可选，老存档没有该字段） */
export interface TurnPerformanceStats {
  /** 从点击发送到本回合结算完成的总耗时 */
  totalMs: number;
  /** 记忆检索耗时 */
  ragMs?: number;
  /** AI 天道暗骰裁判耗时；未触发时不填 */
  fateMs?: number;
  /** 主模型首字时间：从发起主模型请求到收到第一段可见正文 */
  ttftMs?: number;
  /** 主模型完整生成耗时 */
  llmMs: number;
  /** 静默 JSON 补抽耗时；未触发时不填 */
  repairMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  /** 缓存命中：DeepSeek prompt_cache_hit_tokens / OpenAI cached_tokens / Gemini cachedContentTokenCount */
  cachedTokens?: number;
  usageSource: 'api' | 'estimated';
  model?: string;
}

export interface StoryMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  stateSnapshotBefore?: CharacterState;
  /** 本回合开始前该存档已领取点数的成就 ID 快照（用于撤回/重生成同步回滚，可选） */
  claimedAchievementIdsBefore?: string[];
  /** 本回合前的九州纪年快照（用于撤回/重生成同步回滚） */
  worldYearBefore?: number;
  deltas?: StateDeltaPill[];
  highlightEvent?: HighlightEvent | null;
  choices?: string[];
  parseWarning?: boolean;
  /** 仅解析异常时保存的模型原始末尾片段（截断至约 1500 字） */
  rawTail?: string;
  /** 仅解析异常且静默补抽失败时保存的补抽诊断摘要 */
  repairDiag?: string;
  /** 本回合新增的随机事件（正文底部胶囊提示） */
  addedEvents?: AddedEventPill[];
  /** 本回合人物志好感/初遇/生死变动胶囊 */
  npcChanges?: NpcChangePill[];
  rawAction?: string;
  memoryRecall?: MemoryRecallSnapshot;
  /** 本回合触发的暗骰天命（仅用于回看；撤回时随消息一起丢弃） */
  fateRoll?: FateRollResult;
  /** 本回合耗时与 Token 用量（撤回/重新生成时随消息一起丢弃） */
  perfStats?: TurnPerformanceStats;
  /** 大跨度时间流逝后，后台推演出的江湖风声（1~2 条；撤回/重新生成时随消息一起丢弃） */
  evolutionRumors?: string[];
  /** 本回合开始前的纪元大劫状态快照（用于撤回/重生成同步回滚，可选） */
  calamitySnapshotBefore?: CalamitySnapshot;
}

/** 幕后暗线：后台导演从幕后势力视角推演出的隐患（主角暂不知情） */
export interface HiddenThread {
  id: string;
  title: string;
  detail: string;
  actor?: string;
  stage: 'brewing' | 'approaching' | 'triggered';
  createdLife: number;
  createdTurnId?: string;
  updatedAt: number;
  /** 已被导演判定了结（可选） */
  resolved?: boolean;
  /** 标记了结的回合（AI 消息 ID），撤回时还原 */
  resolvedByTurnId?: string;
  /** 推进阶段的回合（AI 消息 ID），撤回时还原 */
  advancedByTurnId?: string;
  /** 推进前的阶段，撤回时还原 */
  previousStage?: 'brewing' | 'approaching' | 'triggered';
}

export interface PastLifeRecord {
  lifeNumber: number;
  name: string;
  origin?: string;
  finalRealm: string;
  finalAge: number;
  finalWorldYear?: number;
  worldYear?: number;
  causeOfDeath?: string;
  portraitKey?: string;
  topSkills?: string[];
  summary: string;
  rating: RatingGrade;
  pointsEarned: number;
  /** 4 句专属古风挽诗/判词（AI 生成，可选） */
  epitaphPoem?: string;
  /** 60~100 字百年后江湖野史评价（AI 生成，可选，允许后人半真半假的误传或神化） */
  folkLegend?: string;
  /** 本世轮回点数逐条明细（可选，供回顾） */
  pointBreakdown?: SettlementPointBreakdownItem[];
}

export interface SaveSlot {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  state: CharacterState;
  messages: StoryMessage[];
  pastLives: PastLifeRecord[];
  compressedMemory: string;
  pendingSettlement: SettlementData | null;
  /** 随机事件板（世间奇遇 / 江湖传闻） */
  worldEvents?: WorldEvent[];
  /** 人物志（NPC 羁绊与好感度档案） */
  npcs?: NpcProfile[];
  /** 九州纪年（玄历年份，第 1 世默认 301） */
  worldYear?: number;
  /** 跨世九州大势快报 */
  eraChronicles?: EraChronicle[];
  /** 当前存档已领取过一次性轮回点数奖励的成就 ID */
  claimedAchievementIds?: string[];
  isEnded: boolean;
  endReason?: 'ascended' | 'exhausted_100';
  /** 本世幕后暗线（可选，老存档没有） */
  hiddenThreads?: HiddenThread[];
  /** 上次后台暗线推演时的本世回合数（可选） */
  lastDirectorTurnCount?: number;
  /** AI 精炼的本世前情脉络（可选） */
  aiStoryRecap?: string;
  /** 上述前情脉络覆盖到的已滚出短期窗口的旧回合数（可选） */
  aiRecapUpToTurnCount?: number;
  /** 本世已身故、尚未写入前世记录的判词与野史（可选） */
  pendingLifeEpitaph?: { lifeNumber: number; epitaphPoem: string; folkLegend?: string };
  /** 本世中期分段前情摘要（可选，老存档没有） */
  midTermRecaps?: MidTermRecapEntry[];
  /** 本世长期前情大纲（可选，由较早的中期摘要归档浓缩而来） */
  longTermRecap?: string;
  /** 长期前情大纲覆盖到的本世回合序号（可选，用于撤回时判断是否需要清空） */
  longTermRecapToTurn?: number;
  /** 剧情中新长出的九州地标（可选，老存档没有） */
  dynamicLandmarks?: DynamicMapLandmark[];
  /** 跨世后大州风险与版图备注（可选，老存档没有） */
  mapRegionOverrides?: MapRegionOverride[];
  /** 当前进行中的九州纪元大劫（可选，老存档没有） */
  activeCalamity?: WorldCalamity | null;
  /** 上次纪元大劫结束的玄历年份（可选） */
  lastCalamityEndYear?: number;
  /** 历代纪元大劫档案（可选） */
  calamityHistory?: CalamityArchiveEntry[];
}

/** 纪元大劫阶段：山雨欲来 / 大劫降临 / 劫尽余波 */
export type WorldCalamityStage = 'omen' | 'outbreak' | 'aftermath';

/** 主角在这场纪元大劫中的位置。缺省视为旁观；harbinger 表示主角亲自掀起、接管或化身为劫子 / 源头 */
export type CalamityProtagonistRole = 'bystander' | 'savior' | 'harbinger';

export interface WorldCalamity {
  id: string;
  title: string;
  regionId: import('../data/jiuzhouMap').JiuzhouRegionId | 'all';
  stage: WorldCalamityStage;
  summary: string;
  impactNote: string;
  startedYear: number;
  stageChangedYear: number;
  stageTurns: number;
  startedTurnId?: string;
  /** 最近一次阶段变化所在回合（可选） */
  stageTurnId?: string;
  /** 大劫降临阶段被抬高风险的大州（可选） */
  raisedRegions?: import('../data/jiuzhouMap').JiuzhouRegionId[];
  /** 主角与此劫的关系（可选，老存档没有；缺省视为 bystander） */
  protagonistRole?: CalamityProtagonistRole;
}

export interface CalamityArchiveEntry {
  title: string;
  regionId: import('../data/jiuzhouMap').JiuzhouRegionId | 'all';
  startYear: number;
  endYear: number;
  outcome: string;
  /** 主角与此劫的关系（可选，老档案没有） */
  protagonistRole?: CalamityProtagonistRole;
}

/** 回合开始前的大劫相关状态 */
export interface CalamitySnapshot {
  activeCalamity: WorldCalamity | null;
  lastCalamityEndYear?: number;
  calamityHistory: CalamityArchiveEntry[];
  mapRegionOverrides?: MapRegionOverride[];
}

/** 中期分段前情摘要：把刚滚出短期原文窗口的若干旧回合压成一条 */
export interface MidTermRecapEntry {
  id: string;
  lifeNumber: number;
  fromTurn: number;
  toTurn: number;
  summary: string;
  createdAt: number;
  /** 该摘要覆盖的回合消息 ID（可选，撤回时精确判断） */
  turnIds?: string[];
}

/** 剧情或跨世变迁长出的九州地标 */
export interface DynamicMapLandmark {
  id: string;
  name: string;
  regionId: import('../data/jiuzhouMap').JiuzhouRegionId;
  x: number;
  y: number;
  kind: 'town' | 'market' | 'sect' | 'ruin' | 'wild' | 'past_relic';
  risk?: import('../data/jiuzhouMap').JiuzhouRiskLevel;
  status?: 'normal' | 'ruined' | 'boom' | 'secret_open';
  summary?: string;
  discoveredLife: number;
  discoveredTurnId?: string;
  isPastLifeTrace?: boolean;
}

/** 跨世后某个大州的风险与版图备注 */
export interface MapRegionOverride {
  regionId: import('../data/jiuzhouMap').JiuzhouRegionId;
  risk?: import('../data/jiuzhouMap').JiuzhouRiskLevel;
  statusNote?: string;
  updatedLife: number;
}
