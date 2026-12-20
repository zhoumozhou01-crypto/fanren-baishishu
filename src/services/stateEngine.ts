import { BLOODLINE_TIERS, getRealmBaseMaxAge,
  getSingleLifeOptionMeta,
} from '../data/worldRules';
import type {
  CharacterState,
  GameStatePayload,
  KarmaEntry,
  PastLifeRecord,
  RatingGrade,
  SaveSlot,
  SettlementData,
  SkillEntry,
  StateDeltaPill,
} from '../types/game';

const VALID_RATINGS: RatingGrade[] = ['凡庸', '坚韧', '惊鸿', '逆命', '传世', '绝巅'];

function normalizeSkill(item: SkillEntry | string): SkillEntry {
  if (typeof item === 'string') {
    return { name: item.trim(), category: '随身物' };
  }
  const cat =
    item.category === '功法' ||
    item.category === '秘术' ||
    item.category === '百艺' ||
    item.category === '随身物'
      ? item.category
      : '功法';
  return {
    name: String(item.name || '无名秘法').trim(),
    category: cat,
    rank: item.rank ? String(item.rank) : undefined,
    isPastLifeMemory: Boolean(item.isPastLifeMemory),
    note: item.note ? String(item.note) : undefined,
  };
}

function normalizeKarma(item: Partial<KarmaEntry> | string, lifeNumber: number): KarmaEntry {
  if (typeof item === 'string') {
    return {
      id: 'karma-' + Math.random().toString(36).slice(2, 9),
      title: item.slice(0, 16),
      detail: item,
      lifeCreated: lifeNumber,
      resolved: false,
    };
  }
  return {
    id: item.id || 'karma-' + Math.random().toString(36).slice(2, 9),
    title: String(item.title || '因果伏笔').trim(),
    detail: String(item.detail || item.title || '').trim(),
    lifeCreated: item.lifeCreated ?? lifeNumber,
    resolved: Boolean(item.resolved),
  };
}

export function buildFallbackSettlement(state: CharacterState, cause?: string): SettlementData {
  let basePoints = 22;
  let rating: RatingGrade = '坚韧';
  if (state.realm.includes('羽化') || state.realm.includes('仙人')) {
    basePoints = 150;
    rating = '绝巅';
  } else if (
    state.realm.includes('金丹') ||
    state.realm.includes('法相') ||
    state.realm.includes('金身') ||
    state.realm.includes('十重')
  ) {
    basePoints = 110;
    rating = '传世';
  } else if (
    state.realm.includes('灵台') ||
    state.realm.includes('神通') ||
    state.realm.includes('神识')
  ) {
    basePoints = 80;
    rating = '逆命';
  } else if (state.realm.includes('通灵')) {
    basePoints = 55;
    rating = '惊鸿';
  } else if (state.realm.includes('先天') || state.realm.includes('后天')) {
    basePoints = 35;
    rating = '坚韧';
  } else if (state.realm.includes('武者')) {
    basePoints = 28;
    rating = '坚韧';
  }

  if (state.age <= 17 && state.realm === '凡人') {
    basePoints = 15;
    rating = '凡庸';
  }

  const deathReason =
    cause ||
    (state.age >= state.maxAge ? '寿元耗尽，大限已至' : '气血枯竭，道消身陨');

  return {
    summary: `第 ${state.lifeNumber} 世「${state.identity.name}」止步于${state.realm}，享年 ${state.age} 岁。${deathReason}。尘埃落定之际，《凡人百世书》金页翻涌，将此生因果收入卷中。`,
    rating,
    pointsEarned: basePoints,
    causeOfDeath: deathReason,
    highlightEvents: [`终局境界：${state.realm}`, `终老之地：${state.identity.region}`],
  };
}

export interface ApplyStateResult {
  nextState: CharacterState;
  deltas: StateDeltaPill[];
  triggeredReincarnation: boolean;
  ascended: boolean;
  settlement: SettlementData | null;
}

export function applyGameStatePayload(
  prev: CharacterState,
  payload: GameStatePayload | null
): ApplyStateResult {
  if (!payload) {
    return {
      nextState: prev,
      deltas: [],
      triggeredReincarnation: false,
      ascended: false,
      settlement: null,
    };
  }

  const next: CharacterState = structuredClone(prev);
  const deltas: StateDeltaPill[] = [];

  if (typeof payload.age === 'number' && Number.isFinite(payload.age)) {
    const diff = Math.round(payload.age) - prev.age;
    next.age = Math.max(prev.age, Math.round(payload.age));
    if (diff > 0) deltas.push({ label: `岁月 +${diff}载`, tone: 'neutral' });
  } else if (typeof payload.ageDelta === 'number' && Number.isFinite(payload.ageDelta) && payload.ageDelta !== 0) {
    const d = Math.round(payload.ageDelta);
    next.age = Math.max(1, prev.age + d);
    if (d > 0) deltas.push({ label: `岁月 +${d}载`, tone: 'neutral' });
  }

  if (typeof payload.maxAge === 'number' && Number.isFinite(payload.maxAge)) {
    const diff = Math.round(payload.maxAge) - prev.maxAge;
    next.maxAge = Math.max(1, Math.round(payload.maxAge));
    if (diff !== 0) {
      deltas.push({
        label: `寿元上限 ${diff > 0 ? '+' : ''}${diff}岁`,
        tone: diff > 0 ? 'positive' : 'negative',
      });
    }
  } else if (typeof payload.maxAgeDelta === 'number' && Number.isFinite(payload.maxAgeDelta) && payload.maxAgeDelta !== 0) {
    const d = Math.round(payload.maxAgeDelta);
    next.maxAge = Math.max(1, prev.maxAge + d);
    deltas.push({
      label: `寿元上限 ${d > 0 ? '+' : ''}${d}岁`,
      tone: d > 0 ? 'positive' : 'negative',
    });
  }

  if (typeof payload.maxHp === 'number' && Number.isFinite(payload.maxHp) && payload.maxHp > 0) {
    const diff = Math.round(payload.maxHp) - prev.maxHp;
    next.maxHp = Math.round(payload.maxHp);
    if (diff > 0) deltas.push({ label: `气血上限 +${diff}`, tone: 'positive' });
  }

  if (typeof payload.hp === 'number' && Number.isFinite(payload.hp)) {
    const clamped = Math.max(0, Math.min(next.maxHp, Math.round(payload.hp)));
    const diff = clamped - prev.hp;
    next.hp = clamped;
    if (diff !== 0) {
      deltas.push({
        label: `气血 ${diff > 0 ? '+' : ''}${diff}`,
        tone: diff > 0 ? 'positive' : 'negative',
      });
    }
  } else if (typeof payload.hpDelta === 'number' && Number.isFinite(payload.hpDelta) && payload.hpDelta !== 0) {
    const clamped = Math.max(0, Math.min(next.maxHp, Math.round(prev.hp + payload.hpDelta)));
    const diff = clamped - prev.hp;
    next.hp = clamped;
    if (diff !== 0) {
      deltas.push({
        label: `气血 ${diff > 0 ? '+' : ''}${diff}`,
        tone: diff > 0 ? 'positive' : 'negative',
      });
    }
  }

  if (typeof payload.realm === 'string' && payload.realm.trim() && payload.realm.trim() !== prev.realm) {
    next.realm = payload.realm.trim();
    const realmMax = getRealmBaseMaxAge(next.realm, next.heritage.bloodlineIndex);
    if (realmMax > next.maxAge) {
      const gained = realmMax - next.maxAge;
      next.maxAge = realmMax;
      deltas.push({ label: `寿元 +${gained}岁`, tone: 'positive' });
    }
    deltas.push({ label: `破境：${next.realm}`, tone: 'gold' });
  }

  if (payload.identity && typeof payload.identity === 'object') {
    if (payload.identity.name) next.identity.name = payload.identity.name;
    if (payload.identity.origin) next.identity.origin = payload.identity.origin;
    if (payload.identity.faction) next.identity.faction = payload.identity.faction;
    if (payload.identity.region) next.identity.region = payload.identity.region;
  }
  if (typeof payload.region === 'string' && payload.region.trim() && payload.region.trim() !== prev.identity.region) {
    next.identity.region = payload.region.trim();
    deltas.push({ label: `行至：${next.identity.region}`, tone: 'neutral' });
  }
  if (typeof payload.faction === 'string' && payload.faction.trim()) {
    next.identity.faction = payload.faction.trim();
  }

  if (typeof payload.wealth === 'string' && payload.wealth.trim() && payload.wealth.trim() !== prev.wealth) {
    next.wealth = payload.wealth.trim();
    deltas.push({ label: `财物：${next.wealth}`, tone: 'gold' });
  }

  if (typeof payload.pillToxicity === 'number' && Number.isFinite(payload.pillToxicity)) {
    const clamped = Math.max(0, Math.min(100, Math.round(payload.pillToxicity)));
    const diff = clamped - prev.pillToxicity;
    next.pillToxicity = clamped;
    if (diff !== 0) {
      deltas.push({
        label: `丹毒 ${diff > 0 ? '+' : ''}${diff}`,
        tone: diff > 0 ? 'negative' : 'positive',
      });
    }
  } else if (typeof payload.pillToxicityDelta === 'number' && Number.isFinite(payload.pillToxicityDelta) && payload.pillToxicityDelta !== 0) {
    const d = Math.round(payload.pillToxicityDelta);
    next.pillToxicity = Math.max(0, Math.min(100, prev.pillToxicity + d));
    deltas.push({
      label: `丹毒 ${d > 0 ? '+' : ''}${d}`,
      tone: d > 0 ? 'negative' : 'positive',
    });
  }

  if (Array.isArray(payload.addSkills)) {
    for (const rawSkill of payload.addSkills) {
      const sk = normalizeSkill(rawSkill);
      const existsIdx = next.skills.findIndex((x) => x.name === sk.name);
      if (existsIdx >= 0) {
        next.skills[existsIdx] = { ...next.skills[existsIdx], ...sk, isPastLifeMemory: false };
      } else {
        next.skills.push(sk);
      }
      deltas.push({ label: `获得：${sk.name}`, tone: 'gold' });
    }
  }
  if (Array.isArray(payload.removeSkills)) {
    next.skills = next.skills.filter((s) => !payload.removeSkills?.includes(s.name));
  }

  if (Array.isArray(payload.addKarma)) {
    for (const rawK of payload.addKarma) {
      const k = normalizeKarma(rawK, next.lifeNumber);
      if (!next.karma.some((x) => x.title === k.title)) {
        next.karma.push(k);
        deltas.push({ label: `因果：${k.title}`, tone: 'gold' });
      }
    }
  }
  if (Array.isArray(payload.resolveKarma)) {
    next.karma = next.karma.map((k) =>
      payload.resolveKarma?.includes(k.title) ? { ...k, resolved: true } : k
    );
  }

  const ascended = Boolean(payload.ascended) || next.realm.includes('仙人');
  const dead = next.hp <= 0 || next.age >= next.maxAge || Boolean(payload.triggerReincarnation);

  let settlement: SettlementData | null = null;
  if (dead && !ascended) {
    const rawS = payload.settlement;
    const fallback = buildFallbackSettlement(next);
    const parsedRating: RatingGrade =
      rawS?.rating && VALID_RATINGS.includes(rawS.rating as RatingGrade)
        ? (rawS.rating as RatingGrade)
        : fallback.rating;
    const parsedPoints =
      typeof rawS?.pointsEarned === 'number' && Number.isFinite(rawS.pointsEarned) && rawS.pointsEarned >= 0
        ? Math.round(rawS.pointsEarned)
        : fallback.pointsEarned;
    settlement = {
      summary: rawS?.summary && rawS.summary.trim() ? rawS.summary.trim() : fallback.summary,
      rating: parsedRating,
      pointsEarned: parsedPoints,
      causeOfDeath: rawS?.causeOfDeath || fallback.causeOfDeath,
      highlightEvents:
        Array.isArray(rawS?.highlightEvents) && rawS.highlightEvents.length > 0
          ? rawS.highlightEvents
          : fallback.highlightEvents,
    };
  }

  return {
    nextState: next,
    deltas,
    triggeredReincarnation: dead && !ascended,
    ascended,
    settlement,
  };
}

export function compressOldMessages(save: SaveSlot, maxTurns = 14): string {
  const usable = save.messages.filter((m) => m.role === 'user' || m.role === 'assistant');
  const keepCount = maxTurns * 2;
  if (usable.length <= keepCount) return save.compressedMemory;

  const older = usable.slice(0, usable.length - keepCount);
  const snippets: string[] = [];
  for (let i = 0; i < older.length; i += 2) {
    const u = older[i];
    const a = older[i + 1];
    if (u && u.role === 'user') {
      const act = u.content.slice(0, 32).replace(/s+/g, '');
      const res = a ? a.content.slice(0, 68).replace(/s+/g, '') : '';
      snippets.push(`· 行动「${act}」→ ${res}…`);
    }
  }
  const merged = [save.compressedMemory, ...snippets.slice(-10)].filter(Boolean).join('\n');
  return merged.slice(-1400);
}

export interface ReincarnationPurchasePlan {
  aptitudeIndex: number;
  comprehensionIndex: number;
  bloodlineIndex: number;
  traits: string[];
  singleLifeOptions: string[];
  singleLifeNotes: string;
  remainingPoints: number;
}

export function executeReincarnation(
  save: SaveSlot,
  plan: ReincarnationPurchasePlan
): SaveSlot {
  const prev = save.state;
  const settlement = save.pendingSettlement ?? buildFallbackSettlement(prev);

  const pastRecord: PastLifeRecord = {
    lifeNumber: prev.lifeNumber,
    name: prev.identity.name,
    finalRealm: prev.realm,
    finalAge: prev.age,
    summary: settlement.summary,
    rating: settlement.rating,
    pointsEarned: settlement.pointsEarned,
  };

  if (prev.lifeNumber >= 100) {
    return {
      ...save,
      pastLives: [...save.pastLives, pastRecord],
      pendingSettlement: null,
      isEnded: true,
      endReason: 'exhausted_100',
      updatedAt: Date.now(),
    };
  }

  const nextLifeNumber = prev.lifeNumber + 1;
  const nextBaseMaxAge = BLOODLINE_TIERS[plan.bloodlineIndex]?.baseMaxAge ?? 80;

  const carriedSkills: SkillEntry[] = prev.skills
    .filter((sk) => sk.category !== '随身物')
    .map((sk) => ({
      ...sk,
      isPastLifeMemory: true,
      note: sk.note ? `${sk.note}（前世记忆·待重修）` : '前世记忆·待重修',
    }));

  const nextState: CharacterState = {
    lifeNumber: nextLifeNumber,
    age: 16,
    maxAge: nextBaseMaxAge,
    hp: 100,
    maxHp: 100,
    realm: '凡人',
    wealth: '铜钱数十文',
    pillToxicity: 0,
    heritage: {
      aptitudeIndex: plan.aptitudeIndex,
      comprehensionIndex: plan.comprehensionIndex,
      bloodlineIndex: plan.bloodlineIndex,
      points: plan.remainingPoints,
      traits: [...plan.traits],
      activeSingleLifeOptions: [...plan.singleLifeOptions],
      singleLifeNotes: plan.singleLifeNotes.trim() || undefined,
    },
    identity: {
      name: prev.identity.name,
      gender: prev.identity.gender,
      origin: plan.singleLifeOptions.includes('region_bias_sect')
        ? '轮回转世·修仙小族/边关将门/大宗山脚出身'
        : plan.singleLifeOptions.includes('region_bias_family')
          ? '轮回转世·书香/商贾/武林世家子弟'
          : plan.singleLifeOptions.includes('region_bias_prefecture')
            ? '轮回转世·定向州府寒门'
            : '轮回转世·新降凡尘',
      faction: plan.singleLifeOptions.includes('region_bias_sect')
        ? '宗门山脚/将门外围'
        : plan.singleLifeOptions.includes('region_bias_family')
          ? '地方世家'
          : '无门无派',
      region:
        plan.singleLifeNotes.trim() ||
        (plan.singleLifeOptions.includes('region_bias_sect')
          ? '中州大宗山脚 / 镇妖关外城'
          : plan.singleLifeOptions.includes('region_bias_family')
            ? '青州府城·世家宅院'
            : '青州·未知乡野'),
    },
    skills: carriedSkills,
    karma: [...prev.karma],
    openingBackground: (() => {
      const optNames = plan.singleLifeOptions
        .map((id) => getSingleLifeOptionMeta(id)?.name ?? id)
        .filter(Boolean);
      const optClause =
        optNames.length > 0
          ? `本世已启用单世定制项：【${optNames.join('】、【')}】${plan.singleLifeNotes.trim() ? `（补充意向：${plan.singleLifeNotes.trim()}）` : ''}。`
          : '';
      return `第 ${nextLifeNumber} 世转世重生，距前世已历数十年沧桑，宿慧于十六岁之年悄然苏醒。${optClause}`;
    })(),
  };

  return {
    ...save,
    state: nextState,
    messages: [],
    pastLives: [...save.pastLives, pastRecord],
    compressedMemory: '',
    pendingSettlement: null,
    updatedAt: Date.now(),
  };
}
