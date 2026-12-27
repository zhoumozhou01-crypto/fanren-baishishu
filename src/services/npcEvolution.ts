import type { ApiConfig, NpcProfile, NpcUpdateInput } from '../types/game';
import { requestAuxJsonCompletion, resolveAuxModelConfig } from './llmClient';
import { applyNpcUpdates } from './npcBook';

export const NPC_TIME_SKIP_TEMPERATURE = 0.7;
export const NPC_TIME_SKIP_MAX_TOKENS = 600;
export const NPC_TIME_SKIP_TIMEOUT_MS = 8000;

export interface LivingNpcEvolutionResult {
  updates: NpcUpdateInput[];
  rumors: string[];
}

function clip(text: unknown, max: number): string {
  const t = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? t.slice(0, max) : t;
}

const normName = (n: string) => n.replace(/[\s【】\[\]「」《》]/g, '').toLowerCase();

/** 在世的重要人物：人物志只收重要 NPC，这里只取仍在世的。 */
export function listLivingImportantNpcs(npcs: NpcProfile[] | undefined): NpcProfile[] {
  const list = Array.isArray(npcs) ? npcs : [];
  return list
    .filter((n) => n && typeof n.name === 'string' && n.name.trim() && n.status === 'alive')
    .sort((a, b) => Math.abs(b.affinity || 0) - Math.abs(a.affinity || 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function shouldEvolveLivingNpcs(ageDelta: number, npcs: NpcProfile[] | undefined): boolean {
  return Number.isFinite(ageDelta) && ageDelta >= 1 && listLivingImportantNpcs(npcs).length > 0;
}

function normalizeEvolutionPayload(raw: unknown, allowedNames: Set<string>): LivingNpcEvolutionResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const listRaw = Array.isArray(obj.npcs)
    ? obj.npcs
    : Array.isArray(obj.npc_updates)
      ? obj.npc_updates
      : Array.isArray(obj.updates)
        ? obj.updates
        : [];
  const updates: NpcUpdateInput[] = [];
  for (const item of listRaw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const name = clip(row.name, 24);
    if (!name || !allowedNames.has(normName(name))) continue;
    const update: NpcUpdateInput = { name };
    const realm = clip(row.realm, 24);
    const condition = clip(row.condition, 20);
    const location = clip(row.location, 20);
    const goal = clip(row.currentGoal ?? row.current_goal, 36);
    const summary = clip(row.summary ?? row.note, 220);
    const status = clip(row.status, 12);
    if (realm) update.realm = realm;
    if (condition) update.condition = condition;
    if (location) update.location = location;
    if (goal) update.currentGoal = goal;
    if (summary) update.summary = summary;
    if (status) update.status = status;
    if (realm || condition || location || goal || summary || status) updates.push(update);
  }
  const rumorRaw = Array.isArray(obj.rumors) ? obj.rumors : [];
  const rumors = rumorRaw
    .map((item) => {
      if (typeof item === 'string') return clip(item, 80);
      if (item && typeof item === 'object') return clip((item as Record<string, unknown>).text, 80);
      return '';
    })
    .filter(Boolean)
    .slice(0, 2);
  if (updates.length === 0 && rumors.length === 0) return null;
  return { updates, rumors };
}

/**
 * 当世单回合跨过 1 年及以上时，后台推演在世重要 NPC 各自的变故。
 * 未配置辅助模型、超时或失败时返回 null，调用方静默跳过。
 */
export async function evolveLivingNpcsOnTimeSkip(params: {
  apiConfig: ApiConfig;
  ageDelta: number;
  worldYear: number;
  npcs: NpcProfile[] | undefined;
  signal?: AbortSignal;
}): Promise<LivingNpcEvolutionResult | null> {
  try {
    if (!shouldEvolveLivingNpcs(params.ageDelta, params.npcs)) return null;
    if (!resolveAuxModelConfig(params.apiConfig)) return null;
    const picked = listLivingImportantNpcs(params.npcs).slice(0, 6);
    const allowed = new Set(picked.map((n) => normName(n.name)));
    const roster = picked.map((n) => {
      const row: {
        name: string;
        title: string;
        realm: string;
        condition: string;
        currentGoal: string;
        summary: string;
        age?: number;
      } = {
        name: n.name,
        title: clip(n.title, 24) || '身份未记',
        realm: n.realm || '凡人',
        condition: n.condition?.trim() || '康健',
        currentGoal: n.currentGoal?.trim() || '',
        summary: clip(n.summary, 60),
      };
      if (typeof n.age === 'number' && Number.isFinite(n.age) && n.age > 0) row.age = Math.round(n.age);
      return row;
    });
    const systemPrompt =
      '你是修仙界的旁观记录者。只根据给出的年数和人物近况，推演这些年里各人自己遇上的事，不要围着主角编。' +
      '结果必须是 JSON 对象：{"npcs":[{"name":"原名","realm":"可选新境界","condition":"可选状态","location":"可选去向","currentGoal":"可选新图谋","status":"可选 alive/dead/unknown","summary":"可选一句近况"}],"rumors":["可选江湖传闻"]}。' +
      'npcs 只能写名单里的原名。没有变化的人可以不写。rumors 最多 2 条，写成外人听得到的江湖传闻。不要输出 JSON 以外的文字。' +
      '【现实演化铁律】停滞是常态，严禁时间一过就全员自动破境。流逝 1~5 年时，绝大多数人境界保持不变，不要写 realm 字段，只演化去向、图谋、伤病、生计奔波或人际变故。' +
      '突破严格看家底、靠山、年龄与流逝年数。底层穷散修、泼皮、无靠山凡人缺灵石、缺丹药、缺高阶功法，常年卡死瓶颈、为生计发愁、带伤衰弱甚至老死才是常态；仅极少数拼死夺得机缘者才偶有小进。' +
      '宗门核心、修仙世家嫡系或有丰厚产业者更有资源稳步修炼，但也受限于年岁、寿元瓶颈与派系倾轧，同样可能卡境、冲关失败重伤或境界跌落。';
    const userPrompt =
      `本次流逝年数：${Math.round(params.ageDelta)}年\n` +
      `当前纪年：玄历${Math.round(params.worldYear)}年\n` +
      `在世重要人物：\n${roster
        .map(
          (n) =>
            `- ${n.name}｜身份：${n.title}｜境界：${n.realm}｜岁数：${n.age != null ? `${n.age}岁` : '未记'}｜状态：${n.condition}｜近况图谋：${n.currentGoal || '未记'}｜简述：${n.summary || '未记'}`
        )
        .join('\n')}\n` +
      '按修仙界的残酷现实推演这几年里他们各自发生了什么。停滞是常态，严禁时间一过就全员自动破境：流逝 1~5 年时，绝大多数人境界保持不变，不要写 realm 字段，只演化去向、图谋、伤病、生计奔波或人际变故。' +
      '突破严格看身份家底、靠山、年龄与流逝年数。底层穷散修、泼皮、无靠山凡人缺灵石、缺丹药、缺高阶功法，常年卡死瓶颈、为生计发愁、带伤衰弱甚至老死才是常态；仅极少数拼死夺得机缘者才偶有小进。' +
      '宗门核心、修仙世家嫡系或有丰厚产业者更有资源稳步修炼，但也受限于年岁、寿元瓶颈与派系倾轧，同样可能卡境、冲关失败重伤或境界跌落。' +
      '也允许冲击瓶颈失败重伤、夺宝残废或陨落、完成旧目标换了新图谋、远走他乡，或凡人自然衰老；极少数人才可能抢先夺得某处坊市/秘境机缘或宝物（可在 rumors 传闻中体现）。';
    const raw = await requestAuxJsonCompletion<unknown>({
      apiConfig: params.apiConfig,
      systemPrompt,
      userPrompt,
      maxTokens: NPC_TIME_SKIP_MAX_TOKENS,
      temperature: NPC_TIME_SKIP_TEMPERATURE,
      timeoutMs: NPC_TIME_SKIP_TIMEOUT_MS,
      signal: params.signal,
    });
    return normalizeEvolutionPayload(raw, allowed);
  } catch {
    return null;
  }
}

/** 把演化增量写回人物志，并沿用本回合 ID，便于撤回时一起还原。 */
export function applyLivingNpcEvolution(
  npcs: NpcProfile[] | undefined,
  updates: NpcUpdateInput[],
  ctx: { turnId: string; lifeNumber: number }
): NpcProfile[] {
  if (!Array.isArray(updates) || updates.length === 0) return Array.isArray(npcs) ? npcs : [];
  const known = new Set((Array.isArray(npcs) ? npcs : []).map((n) => normName(n.name)));
  const safe = updates.filter((u) => known.has(normName(String(u.name ?? ''))));
  return applyNpcUpdates(npcs, safe, ctx).npcs;
}
