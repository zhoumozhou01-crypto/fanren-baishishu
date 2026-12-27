import {
  JIUZHOU_LANDMARKS,
  JIUZHOU_REGIONS,
  REGION_BY_ID,
  resolveLocationMatch,
  type JiuzhouLandmark,
  type JiuzhouRegionId,
  type JiuzhouRiskLevel,
} from '../data/jiuzhouMap';
import type {
  DynamicMapLandmark,
  MapRegionOverride,
  MemoryItem,
  SaveSlot,
  WorldEvent,
} from '../types/game';

export type DynamicLandmarkKind = DynamicMapLandmark['kind'];

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 五大州内可落点的安全区域（SVG 坐标，viewBox 0 0 600 470）。海外四极分散，按方位拆成四块。 */
export const REGION_SAFE_AREAS: Record<JiuzhouRegionId, Box[]> = {
  beijiang: [{ x0: 186, y0: 46, x1: 392, y1: 116 }],
  zhongzhou: [{ x0: 222, y0: 168, x1: 384, y1: 300 }],
  qingzhou: [{ x0: 368, y0: 176, x1: 494, y1: 344 }],
  yinmai: [{ x0: 118, y0: 182, x1: 190, y1: 342 }],
  haiwai: [
    { x0: 40, y0: 64, x1: 128, y1: 112 },
    { x0: 34, y0: 200, x1: 92, y1: 308 },
    { x0: 192, y0: 394, x1: 308, y1: 436 },
    { x0: 492, y0: 318, x1: 546, y1: 370 },
  ],
};

const MIN_LANDMARK_DISTANCE = 24;

const GENERIC_PLACE_RE =
  /^(未知|未知之地|未知乡野|某处|原地|附近|此地|当地|途中|路上|家中|屋内|房中|客栈|野外|山中|林中|城中|城内|镇中|村中|坊中|无|暂无|不详)$/;

const REGION_ONLY_NAMES = new Set(
  JIUZHOU_REGIONS.flatMap((r) => [r.name, r.shortName, ...r.matchKeywords]).concat([
    '海外·极西荒漠',
    '四极荒海',
    '九州',
  ])
);

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function normalizePlaceName(raw: string): string {
  return String(raw || '')
    .replace(/[\s「」『』【】\[\]（）()《》<>“”"'‘’]/g, '')
    .replace(/^[·•・‧、，,。:：/／-]+|[·•・‧、，,。:：/／-]+$/g, '')
    .trim();
}

function isGenericPlace(name: string): boolean {
  if (!name || name.length < 2) return true;
  if (GENERIC_PLACE_RE.test(name)) return true;
  if (REGION_ONLY_NAMES.has(name)) return true;
  if (/未知/.test(name) && name.length <= 6) return true;
  return false;
}

/** 地名是否就是固定地标本身（含“青云集后巷”这类附着在固定地标上的写法） */
export function matchesFixedLandmark(name: string): JiuzhouLandmark | null {
  const n = normalizePlaceName(name);
  if (!n) return null;
  for (const lm of JIUZHOU_LANDMARKS) {
    if (n === lm.name) return lm;
    if (lm.matchKeywords.some((kw) => kw.length >= 2 && n.includes(kw))) return lm;
  }
  return null;
}

function regionFromText(text: string): JiuzhouRegionId | null {
  const hit = resolveLocationMatch(text);
  return hit.region?.id ?? hit.landmark?.regionId ?? null;
}

/**
 * 从「大州·具体地名」里拆出具体地名。
 * 例：中州圣域·云梦城外乱石洞 → 云梦城外乱石洞
 * 没有分隔符时，只有看起来像具体地点的整句才收录。
 */
export function extractSpecificPlace(text: string): { name: string; regionId: JiuzhouRegionId | null } | null {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const parts = raw
    .split(/[·•・‧/／|｜]/)
    .map((p) => normalizePlaceName(p))
    .filter(Boolean);

  let regionId = regionFromText(raw);
  let candidate = '';
  if (parts.length >= 2) {
    const tail = parts.slice(1).filter((p) => !isGenericPlace(p) && !REGION_ONLY_NAMES.has(p));
    candidate = tail[tail.length - 1] ?? '';
    if (!regionId) regionId = regionFromText(parts[0]);
  } else {
    const only = parts[0] ?? normalizePlaceName(raw);
    if (!isGenericPlace(only) && looksLikePlace(only)) candidate = only;
  }
  candidate = clipPlace(candidate);
  if (!candidate || isGenericPlace(candidate)) return null;
  if (matchesFixedLandmark(candidate)) return null;
  return { name: candidate, regionId };
}

const PLACE_HINT_RE =
  /(城|镇|村|邑|坊|市|集|街|巷|府|寨|坞|堡|关|渡|港|码头|门|宗|派|寺|观|阁|殿|宫|洞|窟|谷|山|峰|岭|林|渊|墓|墟|遗址|遗迹|秘境|岛|湖|河|潭|崖|坡|坪|院|庄|楼|铺|店|矿|阵)/;

function looksLikePlace(name: string): boolean {
  return PLACE_HINT_RE.test(name) && name.length <= 18;
}

function clipPlace(name: string): string {
  const n = normalizePlaceName(name);
  if (n.length <= 16) return n;
  return n.slice(0, 16);
}

export function inferLandmarkKind(name: string): DynamicLandmarkKind {
  const n = name || '';
  if (/(坊市|鬼市|集市|商会|黑市|市集|宝市|拍卖)/.test(n)) return 'market';
  if (/(遗迹|遗址|古墓|古墟|秘境|洞府|残阵|废墟|古刹)/.test(n)) return 'ruin';
  if (/(宗|门派|山门|寺|观|道观|书院)/.test(n) || /门$/.test(n)) return 'sect';
  if (/(妖|渊|险|荒|窟|禁地|魔|瘴|谷)/.test(n)) return 'wild';
  if (/(城|镇|村|邑|府|寨|庄|巷|街|码头|渡)/.test(n)) return 'town';
  if (/(坊|市|集|铺)/.test(n)) return 'market';
  if (/(阁|殿|宫)/.test(n)) return 'sect';
  return 'town';
}

function pickHaiwaiBoxes(name: string): Box[] {
  const all = REGION_SAFE_AREAS.haiwai;
  if (/(寒|冰|雪|极北|北原)/.test(name)) return [all[0]];
  if (/(西|荒漠|沙漠|太虚|裂隙)/.test(name)) return [all[1]];
  if (/(炎|火|火山|南疆|熔)/.test(name)) return [all[2]];
  if (/(海|东|岛|漩涡|洋)/.test(name)) return [all[3]];
  return all;
}

function boxesFor(name: string, regionId: JiuzhouRegionId): Box[] {
  if (regionId === 'haiwai') return pickHaiwaiBoxes(name);
  return REGION_SAFE_AREAS[regionId] ?? REGION_SAFE_AREAS.qingzhou;
}

function minDistance(p: { x: number; y: number }, others: Array<{ x: number; y: number }>): number {
  let best = Infinity;
  for (const o of others) {
    const d = Math.hypot(p.x - o.x, p.y - o.y);
    if (d < best) best = d;
  }
  return best;
}

/** 地名确定性哈希落点，再按最小距离在所属大州内避让已有地标 */
export function placeDynamicLandmark(
  name: string,
  regionId: JiuzhouRegionId,
  occupied: Array<{ x: number; y: number }>
): { x: number; y: number } {
  const boxes = boxesFor(name, regionId);
  const h = hashString(`${regionId}:${name}`);
  const box = boxes[h % boxes.length];
  const spanX = Math.max(1, box.x1 - box.x0);
  const spanY = Math.max(1, box.y1 - box.y0);
  const baseX = box.x0 + ((h % 997) / 997) * spanX;
  const baseY = box.y0 + (((h >>> 10) % 991) / 991) * spanY;

  const candidates: Array<{ x: number; y: number }> = [{ x: baseX, y: baseY }];
  for (let ring = 1; ring <= 7; ring++) {
    const steps = 8;
    for (let k = 0; k < steps; k++) {
      const ang = (k / steps) * Math.PI * 2 + ring * 0.41;
      const dist = ring * 11;
      candidates.push({
        x: clamp(baseX + Math.cos(ang) * dist, box.x0, box.x1),
        y: clamp(baseY + Math.sin(ang) * dist, box.y0, box.y1),
      });
    }
  }

  let best = candidates[0];
  let bestGap = -1;
  for (const c of candidates) {
    const gap = occupied.length === 0 ? Infinity : minDistance(c, occupied);
    if (gap >= MIN_LANDMARK_DISTANCE) {
      return { x: round1(c.x), y: round1(c.y) };
    }
    if (gap > bestGap) {
      bestGap = gap;
      best = c;
    }
  }
  return { x: round1(best.x), y: round1(best.y) };
}

function occupiedPoints(dynamic: DynamicMapLandmark[]): Array<{ x: number; y: number }> {
  return [
    ...JIUZHOU_LANDMARKS.map((lm) => ({ x: lm.x, y: lm.y })),
    ...dynamic.map((lm) => ({ x: lm.x, y: lm.y })),
  ];
}

function samePlace(a: string, b: string): boolean {
  const na = normalizePlaceName(a);
  const nb = normalizePlaceName(b);
  if (!na || !nb) return false;
  return na === nb || na.includes(nb) || nb.includes(na);
}

function alreadyKnown(name: string, dynamic: DynamicMapLandmark[]): boolean {
  if (matchesFixedLandmark(name)) return true;
  return dynamic.some((lm) => samePlace(lm.name, name) || samePlace(stripPastRelicPrefix(lm.name), name));
}

function stripPastRelicPrefix(name: string): string {
  return name.replace(/^第\s*\d+\s*世旧迹\s*[·•・]?\s*/, '');
}

function defaultRisk(regionId: JiuzhouRegionId): JiuzhouRiskLevel {
  return REGION_BY_ID[regionId]?.risk ?? '中险';
}

function makeLandmark(args: {
  name: string;
  regionId: JiuzhouRegionId;
  kind: DynamicLandmarkKind;
  life: number;
  turnId?: string;
  summary?: string;
  status?: DynamicMapLandmark['status'];
  isPastLifeTrace?: boolean;
  existing: DynamicMapLandmark[];
}): DynamicMapLandmark {
  const pos = placeDynamicLandmark(args.name, args.regionId, occupiedPoints(args.existing));
  const id = `dyn-${args.regionId}-${hashString(`${args.regionId}:${args.name}:${args.life}:${args.kind}`).toString(36)}`;
  const lm: DynamicMapLandmark = {
    id,
    name: args.name,
    regionId: args.regionId,
    x: pos.x,
    y: pos.y,
    kind: args.kind,
    risk: defaultRisk(args.regionId),
    status: args.status ?? 'normal',
    discoveredLife: args.life,
  };
  if (args.summary) lm.summary = args.summary;
  if (args.turnId) lm.discoveredTurnId = args.turnId;
  if (args.isPastLifeTrace) lm.isPastLifeTrace = true;
  return lm;
}

function memoryPlaceCandidates(mem: MemoryItem): string[] {
  const out: string[] = [];
  if (mem.title) out.push(mem.title);
  for (const ent of mem.entities ?? []) {
    if (ent) out.push(ent);
  }
  return out;
}

export interface DiscoverLandmarksInput {
  turnId: string;
  regionText?: string;
  locationMemories?: MemoryItem[];
  newEvents?: Array<Pick<WorldEvent, 'location' | 'title'> | { location?: string; title?: string }>;
  lifeNumber?: number;
}

/**
 * 每回合结算后，从当前位置、本回合地点记忆、新增事件地点里长出尚未收录的地标。
 * 纯本地，不调用模型。
 */
export function discoverLandmarksFromTurn(
  save: Pick<SaveSlot, 'dynamicLandmarks' | 'state'>,
  input: DiscoverLandmarksInput
): DynamicMapLandmark[] {
  const existing = Array.isArray(save.dynamicLandmarks) ? save.dynamicLandmarks.map((lm) => ({ ...lm })) : [];
  const life = input.lifeNumber ?? save.state?.lifeNumber ?? 1;
  const fallbackRegion: JiuzhouRegionId =
    regionFromText(input.regionText ?? save.state?.identity?.region ?? '') ?? 'qingzhou';

  const rawPlaces: Array<{ text: string; preferRegion?: JiuzhouRegionId | null }> = [];
  const regionText = input.regionText ?? save.state?.identity?.region ?? '';
  if (regionText) rawPlaces.push({ text: regionText });

  for (const mem of input.locationMemories ?? []) {
    if (!mem || mem.category !== 'location') continue;
    for (const text of memoryPlaceCandidates(mem)) rawPlaces.push({ text });
  }
  for (const ev of input.newEvents ?? []) {
    if (ev?.location) rawPlaces.push({ text: ev.location });
  }

  const next = [...existing];
  for (const item of rawPlaces) {
    const extracted = extractSpecificPlace(item.text);
    if (!extracted) continue;
    const regionId = extracted.regionId ?? item.preferRegion ?? fallbackRegion;
    if (alreadyKnown(extracted.name, next)) continue;
    next.push(
      makeLandmark({
        name: extracted.name,
        regionId,
        kind: inferLandmarkKind(extracted.name),
        life,
        turnId: input.turnId,
        summary: `剧情中新踏足的地点：${extracted.name}`,
        existing: next,
      })
    );
  }
  return next;
}

/** 撤回或重新生成时，去掉该回合新长出的地标。前世旧迹没有回合标记，不会被误删。 */
export function rollbackDynamicLandmarksByTurnId(
  landmarks: DynamicMapLandmark[] | undefined,
  turnId: string | null | undefined
): DynamicMapLandmark[] | undefined {
  if (!Array.isArray(landmarks)) return landmarks;
  if (!turnId) return landmarks;
  const next = landmarks.filter((lm) => lm.discoveredTurnId !== turnId);
  return next.length === landmarks.length ? landmarks : next;
}

function placeNameForRelic(regionText: string): { name: string; regionId: JiuzhouRegionId } {
  const extracted = extractSpecificPlace(regionText);
  const regionId = extracted?.regionId ?? regionFromText(regionText) ?? 'qingzhou';
  if (extracted) return { name: extracted.name, regionId };
  const fixed = matchesFixedLandmark(regionText);
  if (fixed) return { name: fixed.name, regionId: fixed.regionId };
  const parts = String(regionText || '')
    .split(/[·•・‧/／|｜]/)
    .map((p) => normalizePlaceName(p))
    .filter(Boolean);
  const tail = parts[parts.length - 1];
  if (tail && !isGenericPlace(tail)) return { name: clipPlace(tail), regionId };
  const regionName = REGION_BY_ID[regionId]?.shortName ?? '故地';
  return { name: regionName, regionId };
}

/** 转生时在上一世终局地点留下前世旧迹 */
export function leavePastLifeRelic(
  landmarks: DynamicMapLandmark[] | undefined,
  prevRegion: string,
  prevLifeNumber: number
): DynamicMapLandmark[] {
  const existing = Array.isArray(landmarks) ? landmarks.map((lm) => ({ ...lm })) : [];
  const place = placeNameForRelic(prevRegion);
  const name = `第${prevLifeNumber}世旧迹 · ${place.name}`;
  if (existing.some((lm) => lm.name === name)) return existing;
  const relic = makeLandmark({
    name,
    regionId: place.regionId,
    kind: 'past_relic',
    life: prevLifeNumber,
    summary: `第${prevLifeNumber}世终局之地。来世可回望或重游此处。`,
    isPastLifeTrace: true,
    existing,
  });
  // 若终局落在固定地标上，旧迹稍微错开，避免完全盖住原地标
  const fixed = matchesFixedLandmark(place.name) ?? matchesFixedLandmark(prevRegion);
  if (fixed) {
    const shifted = placeDynamicLandmark(name, place.regionId, [
      ...occupiedPoints(existing),
      { x: fixed.x, y: fixed.y },
    ]);
    relic.x = shifted.x;
    relic.y = shifted.y;
    relic.regionId = fixed.regionId;
  }
  return [...existing, relic];
}

export type MapChangeType = 'ruined' | 'boom' | 'new_ruin' | 'risk_up' | 'risk_down';

export interface CrossLifeMapChange {
  regionId?: JiuzhouRegionId;
  landmarkName: string;
  changeType: MapChangeType;
  note: string;
}

const CHANGE_TYPES: MapChangeType[] = ['ruined', 'boom', 'new_ruin', 'risk_up', 'risk_down'];
const REGION_IDS: JiuzhouRegionId[] = ['qingzhou', 'beijiang', 'zhongzhou', 'yinmai', 'haiwai'];

export function normalizeRegionId(raw: unknown): JiuzhouRegionId | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim();
  if ((REGION_IDS as string[]).includes(v)) return v as JiuzhouRegionId;
  return regionFromText(v) ?? undefined;
}

export function parseMapChanges(raw: unknown): CrossLifeMapChange[] {
  if (!Array.isArray(raw)) return [];
  const out: CrossLifeMapChange[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const changeType = typeof rec.changeType === 'string' ? rec.changeType.trim() : '';
    if (!CHANGE_TYPES.includes(changeType as MapChangeType)) continue;
    const landmarkName = clipPlace(typeof rec.landmarkName === 'string' ? rec.landmarkName : '') ||
      (changeType === 'risk_up' || changeType === 'risk_down' ? '' : '');
    const note = typeof rec.note === 'string' ? rec.note.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    const regionId = normalizeRegionId(rec.regionId);
    if (!landmarkName && !regionId) continue;
    out.push({
      landmarkName: landmarkName || (regionId ? REGION_BY_ID[regionId].shortName : '故地'),
      changeType: changeType as MapChangeType,
      note,
      ...(regionId ? { regionId } : {}),
    });
    if (out.length >= 2) break;
  }
  return out;
}

const RISK_LADDER: JiuzhouRiskLevel[] = ['低险', '中险', '高险', '绝地'];

function shiftRisk(current: JiuzhouRiskLevel, dir: 1 | -1): JiuzhouRiskLevel {
  const idx = RISK_LADDER.indexOf(current);
  const next = clamp((idx < 0 ? 1 : idx) + dir, 0, RISK_LADDER.length - 1);
  return RISK_LADDER[next];
}

function findDynamicByName(list: DynamicMapLandmark[], name: string): DynamicMapLandmark | undefined {
  const n = normalizePlaceName(name);
  return list.find((lm) => {
    const ln = normalizePlaceName(lm.name);
    const stripped = normalizePlaceName(stripPastRelicPrefix(lm.name));
    return ln === n || stripped === n || ln.includes(n) || n.includes(stripped);
  });
}

function upsertRegionOverride(
  overrides: MapRegionOverride[],
  regionId: JiuzhouRegionId,
  patch: { risk?: JiuzhouRiskLevel; statusNote?: string },
  life: number
): MapRegionOverride[] {
  const next = overrides.map((o) => ({ ...o }));
  const idx = next.findIndex((o) => o.regionId === regionId);
  if (idx >= 0) {
    next[idx] = {
      ...next[idx],
      ...patch,
      updatedLife: life,
    };
    return next;
  }
  next.push({ regionId, ...patch, updatedLife: life });
  return next;
}

function overlayFixedLandmark(
  list: DynamicMapLandmark[],
  fixed: JiuzhouLandmark,
  status: DynamicMapLandmark['status'],
  note: string,
  life: number
): DynamicMapLandmark[] {
  const id = `dyn-fixed-${fixed.id}`;
  const idx = list.findIndex((lm) => lm.id === id || normalizePlaceName(lm.name) === fixed.name);
  if (idx >= 0) {
    const copy = list.map((lm) => ({ ...lm }));
    copy[idx] = {
      ...copy[idx],
      status,
      summary: note || copy[idx].summary,
    };
    return copy;
  }
  const kind: DynamicLandmarkKind =
    fixed.kind === 'fortress' ? 'town' : fixed.kind === 'market' || fixed.kind === 'sect' || fixed.kind === 'ruin' || fixed.kind === 'wild' || fixed.kind === 'town'
      ? fixed.kind
      : 'town';
  return [
    ...list,
    {
      id,
      name: fixed.name,
      regionId: fixed.regionId,
      x: fixed.x,
      y: fixed.y,
      kind,
      risk: fixed.risk,
      status,
      summary: note || undefined,
      discoveredLife: life,
    },
  ];
}

/** 把跨世推演里的版图变迁写进动态地标与大州备注。不发起任何请求。 */
export function applyMapChanges(
  landmarks: DynamicMapLandmark[] | undefined,
  overrides: MapRegionOverride[] | undefined,
  changes: CrossLifeMapChange[] | undefined,
  lifeNumber: number
): { dynamicLandmarks: DynamicMapLandmark[]; mapRegionOverrides: MapRegionOverride[] } {
  let dynamic = Array.isArray(landmarks) ? landmarks.map((lm) => ({ ...lm })) : [];
  let regionOverrides = Array.isArray(overrides) ? overrides.map((o) => ({ ...o })) : [];
  const list = Array.isArray(changes) ? changes.slice(0, 2) : [];

  for (const change of list) {
    const note = change.note || '';
    const namedRegion = change.regionId ?? regionFromText(change.landmarkName) ?? undefined;

    if (change.changeType === 'risk_up' || change.changeType === 'risk_down') {
      const regionId = namedRegion ?? 'qingzhou';
      const prev = regionOverrides.find((o) => o.regionId === regionId)?.risk ?? defaultRisk(regionId);
      const risk = shiftRisk(prev, change.changeType === 'risk_up' ? 1 : -1);
      const statusNote =
        note ||
        (change.changeType === 'risk_up' ? '妖潮叩关·风险大增' : '风波渐平·风险稍减');
      regionOverrides = upsertRegionOverride(regionOverrides, regionId, { risk, statusNote }, lifeNumber);
      continue;
    }

    if (change.changeType === 'new_ruin') {
      const regionId = namedRegion ?? 'zhongzhou';
      const name = change.landmarkName || '上古秘境';
      if (dynamic.some((lm) => samePlace(lm.name, name))) {
        dynamic = dynamic.map((lm) =>
          samePlace(lm.name, name)
            ? { ...lm, status: 'secret_open', kind: lm.kind === 'past_relic' ? lm.kind : 'ruin', summary: note || lm.summary }
            : lm
        );
        continue;
      }
      dynamic = [
        ...dynamic,
        makeLandmark({
          name,
          regionId,
          kind: 'ruin',
          life: lifeNumber,
          summary: note || '上古秘境/新现遗迹',
          status: 'secret_open',
          existing: dynamic,
        }),
      ];
      continue;
    }

    const status: DynamicMapLandmark['status'] = change.changeType === 'ruined' ? 'ruined' : 'boom';
    const statusNote = note || (status === 'ruined' ? '已成废墟' : '繁华兴盛');
    const dyn = findDynamicByName(dynamic, change.landmarkName);
    if (dyn) {
      dynamic = dynamic.map((lm) =>
        lm.id === dyn.id ? { ...lm, status, summary: statusNote } : lm
      );
      continue;
    }
    const fixed = matchesFixedLandmark(change.landmarkName) ?? JIUZHOU_LANDMARKS.find((lm) => lm.name === change.landmarkName);
    if (fixed) {
      dynamic = overlayFixedLandmark(dynamic, fixed, status, statusNote, lifeNumber);
      continue;
    }
    // 旧地标尚未收录：仍记下这处变迁，作为动态地标
    const regionId = namedRegion ?? 'qingzhou';
    dynamic = [
      ...dynamic,
      makeLandmark({
        name: change.landmarkName,
        regionId,
        kind: status === 'ruined' ? 'ruin' : inferLandmarkKind(change.landmarkName),
        life: lifeNumber,
        summary: statusNote,
        status,
        existing: dynamic,
      }),
    ];
  }

  return { dynamicLandmarks: dynamic, mapRegionOverrides: regionOverrides };
}

export function effectiveRegionRisk(
  regionId: JiuzhouRegionId,
  overrides: MapRegionOverride[] | undefined
): JiuzhouRiskLevel {
  const hit = (overrides ?? []).find((o) => o.regionId === regionId);
  return hit?.risk ?? defaultRisk(regionId);
}
