import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpenCheck,
  Check,
  Download,
  RotateCcw,
  ScrollText,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import {
  APTITUDE_TIERS,
  BLOODLINE_TIERS,
  COMPREHENSION_TIERS,
  DESTINY_TRAITS,
  MAX_DESTINY_TRAITS,
  RATING_META,
  SINGLE_LIFE_OPTIONS,
  SINGLE_LIFE_TIER_GROUPS,
  SINGLE_LIFE_TOGGLES,
  computeInheritedRealm,
  hasInheritableRealm,
  isRealmInheritOption,
  HIGH_BIRTH_OPTION_IDS,
  YAO_SPECIES_PRESETS,
  getYaoSpeciesPreset,
  formatRealmForRace,
} from '../data/worldRules';
import { AncientCorners } from './AncientDecor';
import ClickSpark from './reactbits/ClickSpark';
import type { ReincarnationPurchasePlan } from '../services/stateEngine';
import type { CharacterRace, CharacterState, SettlementData } from '../types/game';

interface Props {
  open: boolean;
  state: CharacterState;
  settlement: SettlementData;
  onConfirmNextLife: (plan: ReincarnationPurchasePlan) => void | Promise<void>;
  /** 正在推演跨世演化（按钮显示轻柔提示并禁止重复点击） */
  evolving?: boolean;
  /** 天道结算官正在后台核定本世功过 */
  judging?: boolean;
  /** 后台辅助模型已配置，失败后才允许手动重新核定 */
  judgeAvailable?: boolean;
  /** 手动重新请天道核定本世功过 */
  onRetrySettlementJudge?: () => void;
  /** 仅手动重新核定失败时的简短原因；自动核算失败不传入 */
  judgeFailureReason?: string | null;
  onReviewStory?: () => void;
  onExportBackup?: () => Promise<void> | void;
  onOpenPoster?: () => void;
}

export const ReincarnationModal: React.FC<Props> = ({
  open,
  state,
  settlement,
  onConfirmNextLife,
  evolving = false,
  judging = false,
  judgeAvailable = false,
  onRetrySettlementJudge,
  judgeFailureReason = null,
  onReviewStory,
  onExportBackup,
  onOpenPoster,
}) => {
  const basePoints = state.heritage.points + settlement.pointsEarned;

  const [aptIdx, setAptIdx] = useState(state.heritage.aptitudeIndex);
  const [compIdx, setCompIdx] = useState(state.heritage.comprehensionIndex);
  const [bloodIdx, setBloodIdx] = useState(state.heritage.bloodlineIndex);
  const [traits, setTraits] = useState<string[]>([...state.heritage.traits]);
  const [singleOpts, setSingleOpts] = useState<string[]>([]);
  const [singleNotes, setSingleNotes] = useState('');
  const [imprintPick, setImprintPick] = useState<string | null>(null);
  const [backupDone, setBackupDone] = useState(false);
  const [nextRace, setNextRace] = useState<CharacterRace>('human');
  const [nextYaoSpecies, setNextYaoSpecies] = useState('鬼狐');
  const confirmLockRef = useRef(false);

  // 前世终局境界：决定「前世修为继承」能否购买，以及各档起步境界预览
  const prevRealm = state.realm;
  const canInheritRealm = hasInheritableRealm(prevRealm);

  // 上一世可刻印的功法 / 秘术 / 百艺（随身物不可刻印），同名只列一次
  const imprintableSkills = useMemo(() => {
    const seen = new Set<string>();
    return (state.skills ?? []).filter((sk) => {
      if (!sk || sk.category === '随身物') return false;
      if (sk.category !== '功法' && sk.category !== '秘术' && sk.category !== '百艺') return false;
      const name = (sk.name || '').trim();
      if (!name || seen.has(name)) return false;
      seen.add(name);
      return true;
    });
  }, [state.skills]);
  const canImprint = imprintableSkills.length > 0;
  const imprintSelected = singleOpts.some((id) => id.startsWith('imprint_art'));
  const chosenImprintSkill =
    imprintPick && imprintableSkills.some((sk) => sk.name.trim() === imprintPick)
      ? imprintPick
      : (imprintableSkills[0]?.name.trim() ?? null);

  const spent = useMemo(() => {
    let total = 0;
    for (let i = state.heritage.aptitudeIndex + 1; i <= aptIdx; i++) {
      total += APTITUDE_TIERS[i].cost;
    }
    for (let i = state.heritage.comprehensionIndex + 1; i <= compIdx; i++) {
      total += COMPREHENSION_TIERS[i].cost;
    }
    for (let i = state.heritage.bloodlineIndex + 1; i <= bloodIdx; i++) {
      total += BLOODLINE_TIERS[i].cost;
    }
    for (const id of traits) {
      if (!state.heritage.traits.includes(id)) {
        total += DESTINY_TRAITS.find((t) => t.id === id)?.cost ?? 0;
      }
    }
    for (const id of singleOpts) {
      // 前世无可继承修为时，修为继承档即使曾被选中也不计费
      if (!canInheritRealm && isRealmInheritOption(id)) continue;
      // 前世没有可刻印的功法/百艺时，刻印档不计费
      if (!canImprint && id.startsWith('imprint_art')) continue;
      total += SINGLE_LIFE_OPTIONS.find((o) => o.id === id)?.cost ?? 0;
    }
    return total;
  }, [aptIdx, compIdx, bloodIdx, traits, singleOpts, state.heritage, canInheritRealm, canImprint]);

  const purchasedSingleOpts = singleOpts.filter(
    (id) =>
      (canInheritRealm || !isRealmInheritOption(id)) &&
      (canImprint || !id.startsWith('imprint_art'))
  );
  const highBirthSelected = singleOpts.some((id) =>
    (HIGH_BIRTH_OPTION_IDS as readonly string[]).includes(id)
  );


  const remaining = basePoints - spent;
  const ratingInfo = RATING_META[settlement.rating] ?? RATING_META['坚韧'];

  const nextApt = APTITUDE_TIERS[aptIdx + 1];
  const nextComp = COMPREHENSION_TIERS[compIdx + 1];
  const nextBlood = BLOODLINE_TIERS[bloodIdx + 1];

  const handleReset = () => {
    setAptIdx(state.heritage.aptitudeIndex);
    setCompIdx(state.heritage.comprehensionIndex);
    setBloodIdx(state.heritage.bloodlineIndex);
    setTraits([...state.heritage.traits]);
    setSingleOpts([]);
    setSingleNotes('');
    setNextRace('human');
    setNextYaoSpecies('鬼狐');
  };

  const toggleTrait = (id: string, cost: number) => {
    if (state.heritage.traits.includes(id)) return; // already permanently owned
    if (traits.includes(id)) {
      setTraits(traits.filter((x) => x !== id));
    } else {
      if (traits.length >= MAX_DESTINY_TRAITS) return;
      if (remaining < cost) return;
      setTraits([...traits, id]);
    }
  };

  const toggleSingleOpt = (id: string, cost: number) => {
    if (singleOpts.includes(id)) {
      setSingleOpts(singleOpts.filter((x) => x !== id));
    } else {
      if (remaining < cost) return;
      setSingleOpts([...singleOpts, id]);
    }
  };

  const selectSingleTier = (
    groupId: 'region_bias' | 'imprint_art' | 'realm_inherit' | 'time_jump',
    tierId: string,
    cost: number
  ) => {
    if (singleOpts.includes(tierId)) {
      setSingleOpts(singleOpts.filter((x) => x !== tierId));
      return;
    }
    if (groupId === 'realm_inherit' && !canInheritRealm) return;
    if (groupId === 'imprint_art' && !canImprint) return;
    const group = SINGLE_LIFE_TIER_GROUPS.find((g) => g.id === groupId);
    const groupIds = new Set(group?.tiers.map((t) => t.id) ?? []);
    const currentInGroup = singleOpts.find((x) => groupIds.has(x));
    const currentCost = currentInGroup
      ? (SINGLE_LIFE_OPTIONS.find((o) => o.id === currentInGroup)?.cost ?? 0)
      : 0;
    if (remaining + currentCost < cost) return;
    setSingleOpts([...singleOpts.filter((x) => !groupIds.has(x)), tierId]);
  };

  const isHundredth = state.lifeNumber >= 100;

  return (
    <div
      className={`fixed inset-0 z-50 bg-black/55 modal-backdrop-blur flex flex-col ${open ? '' : 'hidden'}`}
      aria-hidden={!open}
      role="dialog"
      aria-modal="true"
      aria-label="百世书轮回结算阁"
    >
      {/* Header */}
      <div className="safe-top glass-bar px-3.5 pt-2 pb-3 border-b border-[var(--glass-border)] flex flex-col gap-2">
        <div className="ios-drag-handle" aria-hidden="true" />
        <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold tracking-wider text-[var(--accent-gold)] whitespace-nowrap">
            百世书 · 轮回结算阁
          </h2>
          <p className="text-[11px] font-sans-ui text-[var(--text-secondary)] truncate">
            第 {state.lifeNumber} 世「{state.identity.name}」尘埃落定
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right font-sans-ui">
            <div className="text-[10px] text-[var(--text-muted)] whitespace-nowrap">可用点数</div>
            <div className="text-lg font-bold text-[var(--accent-gold)] leading-tight">{remaining}</div>
          </div>
          {onReviewStory && (
            <button
              type="button"
              data-testid="review-story-btn"
              onClick={onReviewStory}
              className="shrink-0 px-2.5 py-1.5 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface-2)]/80 text-[11px] font-sans-ui font-medium text-[var(--text-primary)] hover:border-[var(--accent-gold)] flex items-center gap-1"
              aria-label="回看剧情，暂缓结算"
              title="暂缓结算，回看剧情"
            >
              <BookOpen className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
              回看剧情
            </button>
          )}
        </div>
        </div>
      </div>

      {/* Scrollable Content */}
      <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 max-w-2xl w-full mx-auto space-y-5 pb-44">
        {/* Summary & Engraved Cinnabar Seal */}
        <section className="gold-frame ancient-card rounded-2xl p-5 overflow-hidden">
          <AncientCorners />
          <div className="relative z-10 flex items-start justify-between gap-3 mb-3.5">
            <div className="space-y-1.5 font-sans-ui text-xs min-w-0">
              <div className="text-[var(--text-secondary)]">
                终局修为：<strong className="text-[var(--accent-gold)]">{formatRealmForRace(state.realm, state.identity?.race)}</strong> · 享年{' '}
                <strong>{state.age}</strong> 岁
              </div>
              {settlement.causeOfDeath && (
                <div className="text-[var(--text-muted)]">死因：{settlement.causeOfDeath}</div>
              )}
              <div className="text-[var(--accent-jade)] font-semibold break-words">
                本世结算获得：+{settlement.pointsEarned} 轮回点数（总计 {basePoints} 点）
              </div>
              {judging && settlement.judgedByAi !== true && (
                <div
                  data-testid="settlement-judging"
                  className="text-[11px] text-[var(--text-muted)] animate-pulse break-words"
                >
                  百世书正在核定本世功过与点数…
                </div>
              )}
              {!judging && !settlement.judgedByAi && judgeAvailable && onRetrySettlementJudge && (
                <button
                  type="button"
                  data-testid="settlement-judge-retry"
                  onClick={() => onRetrySettlementJudge()}
                  className="mt-1 inline-flex max-w-full items-center gap-1 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] px-2 py-0.5 text-[11px] font-sans-ui text-[var(--accent-gold)] leading-snug break-words active:scale-[0.98] transition"
                >
                  <span className="min-w-0">✨ 重新请天道核定功过</span>
                </button>
              )}
              {!judging && judgeFailureReason && settlement.judgedByAi !== true && (
                <div
                  data-testid="settlement-judge-failure"
                  className="text-[11px] leading-relaxed text-[var(--text-muted)] break-words"
                >
                  本次核定未成功（{judgeFailureReason}），已保留原结算点数，可稍后再试
                </div>
              )}
            </div>
            <div
              key={open ? `seal-${state.lifeNumber}-${settlement.rating}` : 'seal-closed'}
              data-testid="settlement-rating-seal"
              className={`cinnabar-seal-engraved px-3.5 py-2.5 rounded-[4px] text-center shrink-0 select-none ${open ? 'seal-stamp-drop' : ''}`}
            >
              <div className="text-2xl font-bold leading-none tracking-[0.18em] pl-[0.14em]">
                {settlement.rating}
              </div>
              <div className="text-[9px] mt-1.5 tracking-[0.08em] opacity-90 border-t border-[var(--seal-ink)]/35 pt-1">
                {ratingInfo.subtitle}
              </div>
            </div>
          </div>

          <p className="relative z-10 text-sm leading-relaxed text-[var(--text-primary)] break-words">{settlement.summary}</p>
          {settlement.judgedByAi === true && Array.isArray(settlement.pointBreakdown) && settlement.pointBreakdown.length > 0 && (
            <div
              data-testid="settlement-point-breakdown"
              className="relative z-10 mt-3.5 pt-3 border-t border-[var(--border-subtle)]/70 min-w-0"
            >
              <div className="text-xs font-bold tracking-wider text-[var(--accent-gold)] mb-2">【本世功过核定清单】</div>
              <ul className="space-y-1.5">
                {settlement.pointBreakdown.map((item, idx) => (
                  <li
                    key={idx}
                    className="text-[12px] leading-relaxed text-[var(--text-secondary)] break-words [overflow-wrap:anywhere]"
                  >
                    <span className="text-[var(--accent-gold)]">{item.dimension}</span>
                    <span> · {item.deed} · </span>
                    <span className="text-[var(--accent-jade)] font-semibold whitespace-nowrap">+{item.points} 点</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {onOpenPoster && (
            <div className="relative z-10 mt-3.5 pt-3 border-t border-[var(--border-subtle)]/70 flex items-center justify-end">
              <button
                type="button"
                data-testid="generate-life-poster-btn"
                onClick={onOpenPoster}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-xs font-sans-ui font-semibold hover:bg-[var(--accent-gold)] hover:text-[var(--accent-gold-ink)] transition active:scale-[0.98]"
              >
                <ScrollText className="w-3.5 h-3.5 shrink-0" />
                <span>生成本世画卷</span>
              </button>
            </div>
          )}
        </section>

        {!isHundredth && (
          <>
            {/* Shop Header */}
            <div className="flex items-center justify-between font-sans-ui">
              <h3 className="text-sm font-bold text-[var(--accent-gold)] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                轮回加点商店（永久底蕴跨世保留）
              </h3>
              {(spent > 0 || nextRace === 'yao') && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-xs text-[var(--text-secondary)] hover:text-[var(--accent-gold)] flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  重置本次加点
                </button>
              )}
            </div>

            {/* 3 Core Permanent Upgrades */}
            <section className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-sans-ui">
              {/* Aptitude */}
              <div className="scroll-card rounded-2xl p-3.5 flex flex-col justify-between">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">灵根资质</div>
                  <div className="text-base font-bold text-[var(--text-primary)] mt-0.5">
                    {APTITUDE_TIERS[aptIdx].name}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    {APTITUDE_TIERS[aptIdx].desc}
                  </p>
                </div>
                <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
                  {nextApt ? (
                    <button
                      type="button"
                      disabled={remaining < nextApt.cost}
                      onClick={() => setAptIdx(aptIdx + 1)}
                      className="w-full py-2 px-2.5 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] text-xs font-semibold disabled:opacity-40"
                    >
                      升至【{nextApt.name}】({nextApt.cost}点)
                    </button>
                  ) : (
                    <div className="text-center text-xs text-[var(--accent-jade)] font-semibold py-1">
                      已达绝巅
                    </div>
                  )}
                </div>
              </div>

              {/* Comprehension */}
              <div className="scroll-card rounded-2xl p-3.5 flex flex-col justify-between">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">大道悟性</div>
                  <div className="text-base font-bold text-[var(--text-primary)] mt-0.5">
                    {COMPREHENSION_TIERS[compIdx].name}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    {COMPREHENSION_TIERS[compIdx].desc}
                  </p>
                </div>
                <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
                  {nextComp ? (
                    <button
                      type="button"
                      disabled={remaining < nextComp.cost}
                      onClick={() => setCompIdx(compIdx + 1)}
                      className="w-full py-2 px-2.5 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] text-xs font-semibold disabled:opacity-40"
                    >
                      升至【{nextComp.name}】({nextComp.cost}点)
                    </button>
                  ) : (
                    <div className="text-center text-xs text-[var(--accent-jade)] font-semibold py-1">
                      已达绝巅
                    </div>
                  )}
                </div>
              </div>

              {/* Bloodline */}
              <div className="scroll-card rounded-2xl p-3.5 flex flex-col justify-between">
                <div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    肉身血脉（凡境寿 {BLOODLINE_TIERS[bloodIdx].baseMaxAge} 载）
                  </div>
                  <div className="text-base font-bold text-[var(--text-primary)] mt-0.5">
                    {BLOODLINE_TIERS[bloodIdx].name}
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                    {BLOODLINE_TIERS[bloodIdx].desc}
                  </p>
                </div>
                <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)]">
                  {nextBlood ? (
                    <button
                      type="button"
                      disabled={remaining < nextBlood.cost}
                      onClick={() => setBloodIdx(bloodIdx + 1)}
                      className="w-full py-2 px-2.5 rounded-xl bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] text-xs font-semibold disabled:opacity-40"
                    >
                      升至【{nextBlood.name}】({nextBlood.cost}点)
                    </button>
                  ) : (
                    <div className="text-center text-xs text-[var(--accent-jade)] font-semibold py-1">
                      已达绝巅
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Destiny Traits */}
            <section className="font-sans-ui">
              <div className="flex items-center justify-between mb-2">
                <h4 className="text-xs font-bold text-[var(--text-primary)]">
                  永久命格词条（最多激活 {MAX_DESTINY_TRAITS} 个，当前 {traits.length}/{MAX_DESTINY_TRAITS}）
                </h4>
              </div>
              {traits.length >= MAX_DESTINY_TRAITS && (
                <div className="mb-2 px-2.5 py-1.5 rounded-lg bg-[var(--accent-seal-soft)] border border-[var(--accent-seal)]/40 text-[11px] text-[var(--accent-seal)]">
                  已达 {MAX_DESTINY_TRAITS} 个永久命格上限，其余未解锁词条暂不可选；取消已选词条后可重新选择。
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {DESTINY_TRAITS.map((t) => {
                  const ownedBefore = state.heritage.traits.includes(t.id);
                  const active = traits.includes(t.id);
                  const canAfford = active || (remaining >= t.cost && traits.length < MAX_DESTINY_TRAITS);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={ownedBefore || !canAfford}
                      onClick={() => toggleTrait(t.id, t.cost)}
                      className={`p-3 rounded-xl border text-left transition ${
                        active
                          ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] disabled:opacity-45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-bold text-xs text-[var(--text-primary)]">
                          【{t.name}】
                        </span>
                        <span className="text-[11px] font-semibold text-[var(--accent-gold)] flex items-center gap-0.5">
                          {ownedBefore ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              已永久持有
                            </>
                          ) : active ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              已选 ({t.cost}点)
                            </>
                          ) : (
                            `${t.cost} 点`
                          )}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {t.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Single Life Options */}
            <section className="font-sans-ui space-y-3">
              <div className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[var(--text-primary)]">下一世投胎种族</h4>
                  <span className="text-[11px] text-[var(--accent-jade)] shrink-0">免费选择，不消耗轮回点</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    ['human', '人族'],
                    ['yao', '妖族'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={`rebirth-race-${id}`}
                      onClick={() => {
                        setNextRace(id);
                        if (id === 'yao' && !nextYaoSpecies.trim()) setNextYaoSpecies('鬼狐');
                      }}
                      className={`py-2 rounded-xl border text-xs font-semibold ${
                        nextRace === id
                          ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {nextRace === 'yao' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1.5">
                      {YAO_SPECIES_PRESETS.map((preset) => {
                        const active = nextYaoSpecies.trim() === preset.name;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => setNextYaoSpecies(preset.name)}
                            className={`min-w-0 px-1 py-1.5 rounded-lg border text-[11px] leading-tight ${
                              active
                                ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                            }`}
                          >
                            <span className="block truncate">{preset.name}</span>
                            <span className="block truncate text-[10px] opacity-80">{preset.tag}</span>
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      value={nextYaoSpecies}
                      placeholder="自定义妖种，可手打任意妖怪名称"
                      onChange={(e) => setNextYaoSpecies(e.target.value)}
                      className="w-full min-w-0 rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs"
                    />
                    {(() => {
                      const preset = getYaoSpeciesPreset(nextYaoSpecies);
                      return (
                        <p className="text-[11px] leading-relaxed text-[var(--text-muted)] break-words">
                          {preset ? `${preset.name}：${preset.trait}` : '自定义妖种：下一世按你写下的本体投胎。'}
                        </p>
                      );
                    })()}
                  </div>
                )}
              </div>

              <h4 className="text-xs font-bold text-[var(--text-primary)]">
                单世定制项（仅对第 {state.lifeNumber + 1} 世生效）
              </h4>

              {/* Independent single-life toggles: 残物感应 25 / 天机遮蔽 40 / 随书渡灵 50 */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {SINGLE_LIFE_TOGGLES.map((opt) => {
                  const selected = singleOpts.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-single-opt={opt.id}
                      disabled={!selected && remaining < opt.cost}
                      onClick={() => toggleSingleOpt(opt.id, opt.cost)}
                      className={`p-3 rounded-xl border text-left transition ${
                        selected
                          ? 'border-[var(--accent-jade)] bg-[var(--accent-jade-soft)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] disabled:opacity-45'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-bold text-xs text-[var(--text-primary)]">
                          【{opt.name}】
                        </span>
                        <span className="text-[11px] font-semibold text-[var(--accent-jade)]">
                          {selected ? `已选 (${opt.cost}点)` : `${opt.cost} 点`}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                        {opt.desc}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Tiered single-choice groups: 转生定向微调 (20/35/60) & 功法/技艺深度刻印 (30/50/80/100) */}
              {SINGLE_LIFE_TIER_GROUPS.map((group) => {
                const groupIds = new Set(group.tiers.map((t) => t.id));
                const inheritBlocked = group.id === 'realm_inherit' && !canInheritRealm;
                const imprintBlocked = group.id === 'imprint_art' && !canImprint;
                const groupBlocked = inheritBlocked || imprintBlocked;
                const activeId = groupBlocked ? undefined : singleOpts.find((id) => groupIds.has(id));
                const activeCost = activeId
                  ? (group.tiers.find((t) => t.id === activeId)?.cost ?? 0)
                  : 0;
                return (
                  <div
                    key={group.id}
                    data-single-group={group.id}
                    className="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-bold text-xs text-[var(--text-primary)]">
                        【{group.name}】
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)]">
                        {activeId ? '已选定档位（再点可取消）' : '单选分档 · 可不选'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed mb-2 break-words">
                      {group.desc}
                    </p>
                    {group.id === 'realm_inherit' && (
                      <p
                        data-testid="realm-inherit-hint"
                        className={
                          'text-[11px] leading-relaxed mb-2 break-words ' +
                          (inheritBlocked ? 'text-[var(--accent-cinnabar,#c4362c)]' : 'text-[var(--text-muted)]')
                        }
                      >
                        {inheritBlocked
                          ? '前世为凡人，暂无修为可继承'
                          : '前世终局修为：' + prevRealm + '。各档起步境界如下，绝不超过前世。'}
                      </p>
                    )}
                    {imprintBlocked && (
                      <p
                        data-testid="imprint-empty-hint"
                        className="text-[11px] leading-relaxed mb-2 break-words text-[var(--accent-cinnabar,#c4362c)]"
                      >
                        前世未习功法/百艺，暂无可刻印条目
                      </p>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {group.tiers.map((tier) => {
                        const selected = activeId === tier.id;
                        const canSelect = !groupBlocked && (selected || remaining + activeCost >= tier.cost);
                        const inheritPreview =
                          group.id === 'realm_inherit' && !inheritBlocked
                            ? computeInheritedRealm(prevRealm, tier.id)
                            : null;
                        const shortLabel =
                          group.id === 'realm_inherit'
                            ? (tier.tierLabel ?? tier.name).split(' · ')[0]
                            : (tier.tierLabel ?? tier.name);
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            data-single-opt={tier.id}
                            disabled={!canSelect}
                            onClick={() => selectSingleTier(group.id, tier.id, tier.cost)}
                            className={`min-w-0 px-2.5 py-2 rounded-lg border text-left transition flex items-center justify-between gap-2 ${
                              groupBlocked ? 'opacity-45 cursor-not-allowed' : ''
                            } ${
                              selected
                                ? 'border-[var(--accent-jade)] bg-[var(--accent-jade-soft)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] disabled:opacity-45'
                            }`}
                          >
                            <span className="min-w-0 text-[11px] font-medium text-[var(--text-primary)] leading-snug break-words">
                              {group.id === 'realm_inherit' ? (
                                <>
                                  <span className="block">{tier.tierLabel ?? tier.name}</span>
                                  {inheritPreview && (
                                    <span className="block text-[10.5px] text-[var(--accent-gold)] break-words">
                                      {shortLabel} · 起步：{formatRealmForRace(inheritPreview.realm, nextRace)}
                                    </span>
                                  )}
                                  <span className="block text-[10px] text-[var(--text-muted)] break-words">
                                    {tier.desc}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span className="block">{tier.tierLabel ?? tier.name}</span>
                                  {(HIGH_BIRTH_OPTION_IDS as readonly string[]).includes(tier.id) && (
                                    <span className="block text-[10px] text-[var(--text-muted)] break-words">
                                      {tier.desc}
                                    </span>
                                  )}
                                </>
                              )}
                            </span>
                            <span className="text-[11px] font-semibold text-[var(--accent-jade)] shrink-0">
                              {selected ? `已选 (${tier.cost}点)` : `${tier.cost} 点`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {group.id === 'imprint_art' && !imprintBlocked && activeId && (
                      <div className="mt-2.5 min-w-0" data-testid="imprint-skill-picker">
                        <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed mb-1.5 break-words">
                          点选 1 门前世功法 / 秘术 / 百艺，作为本世深度刻印：
                        </p>
                        <div className="flex flex-wrap gap-1.5 min-w-0">
                          {imprintableSkills.map((sk) => {
                            const name = sk.name.trim();
                            const picked = chosenImprintSkill === name;
                            return (
                              <button
                                key={name}
                                type="button"
                                data-imprint-skill={name}
                                aria-pressed={picked}
                                onClick={() => setImprintPick(name)}
                                className={
                                  'max-w-full px-2.5 py-1 rounded-full border text-[11px] leading-snug break-words text-left transition ' +
                                  (picked
                                    ? 'border-[var(--accent-jade)] bg-[var(--accent-jade-soft)] text-[var(--text-primary)] font-semibold'
                                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]')
                                }
                              >
                                {name}
                                <span className="ml-1 text-[10px] text-[var(--text-muted)]">{sk.category}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {singleOpts.length > 0 && (
                <div className="mt-2.5">
                  <input
                    type="text"
                    value={singleNotes}
                    onChange={(e) => setSingleNotes(e.target.value)}
                    placeholder={
                      highBirthSelected
                        ? '选填：可写具体家族/宗门身份，如“青云宗金丹长老独子、中州皇室三皇子”…'
                        : '选填：如期望转生地域（如北疆镇妖关/青云集）或重点刻印功法名…'
                    }
                    className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs text-[var(--text-primary)]"
                  />
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* Bottom Confirm CTA + Backup Reminder */}
      <div className="fixed bottom-0 inset-x-0 px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-[var(--bg-surface)]/95 glass-bar-bottom border-t border-[var(--accent-gold-border)] font-sans-ui space-y-2">
        {onExportBackup && (
          <div
            data-testid="reincarnation-backup-strip"
            className="max-w-2xl mx-auto px-3 py-1.5 rounded-xl border border-[var(--accent-gold-border)]/70 bg-[var(--accent-gold-soft)]/55 flex items-center justify-between gap-2 text-[10.5px]"
          >
            <span className="text-[var(--text-secondary)] leading-snug min-w-0">
              本地存档保存在浏览器中，跨世前建议顺手导出一份以防误清缓存
            </span>
            <button
              type="button"
              data-testid="reincarnation-export-backup-btn"
              onClick={async () => {
                await onExportBackup();
                setBackupDone(true);
                window.setTimeout(() => setBackupDone(false), 3000);
              }}
              className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] text-[var(--accent-gold)] font-semibold hover:bg-[var(--accent-gold)] hover:text-[var(--accent-gold-ink)] transition"
            >
              {backupDone ? <Check className="w-3 h-3" /> : <Download className="w-3 h-3" />}
              <span>{backupDone ? '已导出备份' : '顺手导出备份 (.json)'}</span>
            </button>
          </div>
        )}
        <div className="max-w-2xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="text-[11.5px] text-[var(--text-secondary)] text-center sm:text-left tabular-nums break-words">
            已耗 <strong className="text-[var(--accent-gold)]">{spent}</strong> 点 · 结余{' '}
            <strong className="text-[var(--text-primary)]">{remaining}</strong> 点
            {remaining < 0 && <span className="block text-[var(--accent-cinnabar,#c4362c)]">核定后点数少于已选花费，请先减少加点</span>}
          </div>
          <ClickSpark
            sparkColor={['#cfa85f', '#f0cf84', '#e8cfa0']}
            sparkCount={12}
            sparkRadius={32}
            sparkSize={8}
            shape="star"
            duration={480}
            glow={0.4}
            className="w-full sm:w-auto shrink-0"
          >
            <button
              type="button"
              disabled={evolving || remaining < 0}
              aria-busy={evolving}
              data-testid="reincarnation-confirm"
              onClick={() => {
                if (confirmLockRef.current || evolving || remaining < 0) return;
                confirmLockRef.current = true;
                void Promise.resolve(
                  onConfirmNextLife({
                  aptitudeIndex: aptIdx,
                  comprehensionIndex: compIdx,
                  bloodlineIndex: bloodIdx,
                  traits,
                  singleLifeOptions: purchasedSingleOpts,
                  singleLifeNotes: singleNotes,
                  ...(purchasedSingleOpts.some((id) => id.startsWith('imprint_art')) && chosenImprintSkill
                    ? { imprintedSkillName: chosenImprintSkill }
                    : {}),
                  remainingPoints: remaining,
                  nextRace,
                  ...(nextRace === 'yao' ? { nextYaoSpecies: nextYaoSpecies.trim() || '山野小妖' } : {}),
                  })
                ).finally(() => {
                  confirmLockRef.current = false;
                });
              }}
              className="w-full sm:w-auto py-2.5 px-4 rounded-2xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold text-[13px] whitespace-nowrap flex items-center justify-center gap-1.5 shadow-md active:scale-[0.98] transition"
            >
              <BookOpenCheck className="w-4 h-4 shrink-0" />
              {evolving ? (
                <span data-testid="reincarnation-evolving" className="animate-pulse">正在推演数十载沧海桑田…</span>
              ) : isHundredth
                ? '合上终页 · 见证百世终局'
                : `翻开下一页，开启第 ${state.lifeNumber + 1} 世`}
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </ClickSpark>
        </div>
      </div>
    </div>
  );
};
