export type ThemeMode = 'ink' | 'paper';

export type ApiProtocol = 'openai' | 'gemini';

export interface ApiConfig {
  presetId: string;
  protocol: ApiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
}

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
}

export type RatingGrade = '凡庸' | '坚韧' | '惊鸿' | '逆命' | '传世' | '绝巅';

export interface SkillEntry {
  name: string;
  category: '功法' | '秘术' | '百艺' | '随身物';
  rank?: string;
  isPastLifeMemory?: boolean;
  note?: string;
}

export interface KarmaEntry {
  id: string;
  title: string;
  detail: string;
  lifeCreated: number;
  resolved?: boolean;
}

export interface ReincarnationHeritage {
  aptitudeIndex: number;       // index into APTITUDE_TIERS
  comprehensionIndex: number;  // index into COMPREHENSION_TIERS
  bloodlineIndex: number;      // index into BLOODLINE_TIERS
  points: number;              // 轮回点数余额
  traits: string[];            // 已激活永久命格词条 IDs (max 5)
  activeSingleLifeOptions: string[]; // 本世已生效的单世定制项 IDs
  singleLifeNotes?: string;    // 玩家备注（如定向地域、刻印功法）
}

export interface IdentityInfo {
  name: string;
  gender: string;
  origin: string;
  faction: string;
  region: string;
}

export interface CharacterState {
  lifeNumber: number;         // 1..100
  age: number;
  maxAge: number;
  hp: number;
  maxHp: number;
  realm: string;
  wealth: string;
  pillToxicity: number;       // 0..100 丹毒积累
  heritage: ReincarnationHeritage;
  identity: IdentityInfo;
  skills: SkillEntry[];
  karma: KarmaEntry[];
  openingBackground: string;  // 第一世开局背景（或本世出身背景）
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

export interface SettlementData {
  summary: string;
  rating: RatingGrade;
  pointsEarned: number;
  causeOfDeath?: string;
  highlightEvents?: string[];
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
  highlightEvent?: HighlightEvent | null;
  choices?: string[];
  triggerReincarnation?: boolean;
  ascended?: boolean;
  settlement?: Partial<SettlementData> | null;
  notes?: string[];
}

export interface StoryMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  stateSnapshotBefore?: CharacterState;
  deltas?: StateDeltaPill[];
  highlightEvent?: HighlightEvent | null;
  choices?: string[];
  parseWarning?: boolean;
  rawAction?: string;
}

export interface PastLifeRecord {
  lifeNumber: number;
  name: string;
  finalRealm: string;
  finalAge: number;
  summary: string;
  rating: RatingGrade;
  pointsEarned: number;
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
  isEnded: boolean;
  endReason?: 'ascended' | 'exhausted_100';
}
