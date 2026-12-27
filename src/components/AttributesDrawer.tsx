import React, { useState } from 'react';
import {
  Award,
  BookMarked,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Edit3,
  Flame,
  Heart,
  History,
  MapPin,
  Palette,
  Plus,
  RotateCcw,
  ScrollText,
  Star,
  Shield,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  ALL_REALMS,
  YAO_SPECIES_PRESETS,
  formatRaceLabel,
  formatRealmForRace,
  APTITUDE_TIERS,
  BLOODLINE_TIERS,
  COMPREHENSION_TIERS,
  DESTINY_TRAITS,
  MAX_DESTINY_TRAITS,
  getSingleLifeOptionMeta,
} from '../data/worldRules';
import type { AchievementStore } from '../services/achievements';
import { getCodexLandmarkIds, type CodexStore } from '../services/codex';
import { formatWorldYear } from '../services/chronicle';
import { autoResolveStaleKarma, detectGradeInText, resolveSkillGrade, stripGradeFromSkillName } from '../services/stateEngine';
import type { CharacterState, DynamicMapLandmark, MapRegionOverride, NpcProfile, PastLifeRecord, WorldCalamity, WorldEvent } from '../types/game';
import { AchievementsPanel } from './AchievementsPanel';
import { JiuzhouMapPanel } from './JiuzhouMapPanel';
import { AncientSilhouette, PortraitLightbox } from './PortraitPromptModal';

interface Props {
  open: boolean;
  state: CharacterState;
  pastLives: PastLifeRecord[];
  worldYear?: number;
  achievementStore?: AchievementStore;
  codexStore?: CodexStore;
  protagonistPortraitUrl?: string | null;
  /** 点开大图时显示的图片（有原图时为原图）；未提供时用 protagonistPortraitUrl */
  protagonistPortraitLightboxUrl?: string | null;
  npcCount?: number;
  onClose: () => void;
  onUpdateState: (next: CharacterState) => void;
  onOpenNpcBook?: () => void;
  onOpenProtagonistPortrait?: () => void;
  onPlayPageTurn?: () => void;
  onTravelTo?: (destinationName: string) => void;
  /** 从功法卡片发起一回合行动（修炼 / 参悟补全 / 融合推演），由正常回合交给主模型 */
  onSkillAction?: (actionText: string) => void;
  /** 正在推演或待结算时，禁止从面板发起新回合 */
  skillActionDisabled?: boolean;
  onOpenPastLifePoster?: (record: PastLifeRecord) => void;
  dynamicLandmarks?: DynamicMapLandmark[];
  mapRegionOverrides?: MapRegionOverride[];
  activeCalamity?: WorldCalamity | null;
  worldEvents?: WorldEvent[];
  npcs?: NpcProfile[];
  claimedAchievementIds?: string[];
  onClaimAchievementRewards?: () => void;
}

export const AttributesDrawer: React.FC<Props> = ({
  open,
  state,
  pastLives,
  worldYear,
  achievementStore = { unlocked: {} },
  codexStore = { entries: {} },
  protagonistPortraitUrl,
  protagonistPortraitLightboxUrl,
  npcCount = 0,
  onClose,
  claimedAchievementIds,
  onClaimAchievementRewards,
  onUpdateState,
  onOpenNpcBook,
  onOpenProtagonistPortrait,
  onPlayPageTurn,
  onTravelTo,
  onSkillAction,
  skillActionDisabled = false,
  onOpenPastLifePoster,
  dynamicLandmarks,
  mapRegionOverrides,
  activeCalamity,
  worldEvents,
  npcs,
}) => {
  const [editing, setEditing] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'attrs' | 'map' | 'achievements'>('attrs');
  const [draft, setDraft] = useState<CharacterState>(state);
  const [newSkillName, setNewSkillName] = useState('');
  const [newKarmaTitle, setNewKarmaTitle] = useState('');
  const [showResolvedKarma, setShowResolvedKarma] = useState(false);
  const [portraitLightboxOpen, setPortraitLightboxOpen] = useState(false);
  const [skillBagTab, setSkillBagTab] = useState<'skills' | 'bag'>('skills');
  /** null 表示跟随默认：前世待重修超过 3 条时折叠 */
  const [pastSkillsOpen, setPastSkillsOpen] = useState<boolean | null>(null);
  const [skillFilter, setSkillFilter] = useState<'all' | 'arts' | 'craft' | 'fragment'>('all');
  const [archivedSkillsOpen, setArchivedSkillsOpen] = useState(false);
  const [fusionMode, setFusionMode] = useState(false);
  /** 融合推演已勾选的功法下标（最多 2 门） */
  const [fusionPicks, setFusionPicks] = useState<number[]>([]);
  const [primaryHint, setPrimaryHint] = useState('');
  const [karmaCleanupHint, setKarmaCleanupHint] = useState('');

  if (!open) return null;

  const s = editing ? draft : state;
  const activeKarma = s.karma.filter((k) => !k.resolved);
  const resolvedKarma = s.karma.filter((k) => k.resolved);
  const staleKarmaCleanup = autoResolveStaleKarma(s.karma, s.lifeNumber);
  const codexLandmarkIds = getCodexLandmarkIds(codexStore);
  const apt = APTITUDE_TIERS[s.heritage.aptitudeIndex]?.name ?? '凡品下';
  const comp = COMPREHENSION_TIERS[s.heritage.comprehensionIndex]?.name ?? '平庸';
  const blood = BLOODLINE_TIERS[s.heritage.bloodlineIndex]?.name ?? '凡胎';

  const startEdit = () => {
    setDraft(structuredClone(state));
    setDrawerTab('attrs');
    setEditing(true);
  };

  const saveEdit = () => {
    // 规整数值，避免空输入导致 NaN
    const safeAge = Number.isFinite(draft.age) ? Math.max(0, Math.round(draft.age)) : state.age;
    const safeMaxAge = Number.isFinite(draft.maxAge) ? Math.max(1, Math.round(draft.maxAge)) : state.maxAge;
    const safeMaxHp = Number.isFinite(draft.maxHp) ? Math.max(1, Math.round(draft.maxHp)) : state.maxHp;
    const safeHp = Number.isFinite(draft.hp) ? Math.min(safeMaxHp, Math.round(draft.hp)) : state.hp;
    onUpdateState({ ...draft, age: safeAge, maxAge: safeMaxAge, maxHp: safeMaxHp, hp: safeHp });
    setEditing(false);
  };

  const agePct = Math.min(100, Math.max(0, (s.age / Math.max(1, s.maxAge)) * 100));
  const hpPct = Math.min(100, Math.max(0, (s.hp / Math.max(1, s.maxHp)) * 100));
  const displayWorldYear =
    typeof worldYear === 'number' && Number.isFinite(worldYear)
      ? Math.round(worldYear)
      : 301 + Math.max(0, s.lifeNumber - 1) * 45;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 modal-backdrop-blur"
      role="dialog"
      aria-modal="true"
      aria-label="八大核心属性面板"
    >
      <div className="glass-drawer drawer-slide-in w-full max-w-md h-full flex flex-col border-l-0 sm:border-l border-[var(--glass-border)] rounded-none sm:rounded-l-3xl overflow-hidden">
        {/* Header */}
        <div className="safe-top glass-bar px-4 pt-2 pb-3 border-b border-[var(--glass-border)] flex flex-col gap-2">
          <div className="ios-drag-handle" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <BookMarked className="w-4 h-4 text-[var(--accent-gold)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-[var(--text-primary)] truncate leading-tight">
                {drawerTab === 'map'
                  ? '九州舆图 · 百世足迹'
                  : drawerTab === 'achievements'
                    ? '问道图鉴'
                    : '八大核心属性面板'}
              </h2>
              <div className="text-[10px] font-sans-ui text-[var(--text-muted)] tabular-nums leading-tight">
                {formatWorldYear(displayWorldYear)} · 第 {s.lifeNumber} 世
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 font-sans-ui shrink-0">
            {drawerTab === 'attrs' &&
              (editing ? (
                <button
                  type="button"
                  onClick={saveEdit}
                  className="h-8 px-2.5 rounded-lg bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  保存微调
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startEdit}
                  className="h-8 px-2.5 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Edit3 className="w-3.5 h-3.5 shrink-0" />
                  手动微调
                </button>
              ))}
            <button
              type="button"
              onClick={() => {
                setEditing(false);
                setDrawerTab('attrs');
                onClose();
              }}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
              aria-label="关闭属性面板"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          </div>
        </div>

        {/* Top Sibling Tab Strip */}
        <div
          className={`px-2.5 pt-2.5 pb-2 border-b border-[var(--border-subtle)] grid gap-1 font-sans-ui overflow-x-auto ${
            onOpenNpcBook ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          <button
            type="button"
            data-testid="drawer-tab-attrs"
            onClick={() => setDrawerTab('attrs')}
            className={`py-1.5 px-1 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              drawerTab === 'attrs'
                ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)]'
            }`}
          >
            <BookMarked className="w-3 h-3 shrink-0" />
            <span>八大面板</span>
          </button>
          <button
            type="button"
            data-testid="drawer-tab-map"
            onClick={() => {
              if (drawerTab !== 'map') onPlayPageTurn?.();
              setEditing(false);
              setDrawerTab('map');
            }}
            className={`py-1.5 px-1 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              drawerTab === 'map'
                ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)]'
            }`}
          >
            <Compass className="w-3 h-3 shrink-0 text-[var(--accent-gold)]" />
            <span>九州图</span>
          </button>
          <button
            type="button"
            data-testid="drawer-tab-achievements"
            onClick={() => {
              if (drawerTab !== 'achievements') onPlayPageTurn?.();
              setEditing(false);
              setDrawerTab('achievements');
            }}
            className={`py-1.5 px-1 rounded-xl text-[11px] font-bold border flex items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0 ${
              drawerTab === 'achievements'
                ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)]'
            }`}
          >
            <Award className="w-3 h-3 shrink-0 text-[var(--accent-gold)]" />
            <span>问道图鉴</span>
          </button>
          {onOpenNpcBook && (
            <button
              type="button"
              data-testid="drawer-switch-npcbook-btn"
              onClick={() => {
                onClose();
                onOpenNpcBook();
              }}
              className="py-1.5 px-1 rounded-xl text-[11px] font-bold border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)] flex items-center justify-center gap-0.5 transition whitespace-nowrap shrink-0"
            >
              <Users className="w-3 h-3 text-[var(--accent-gold)] shrink-0" />
              <span>人物{npcCount > 0 ? `(${npcCount})` : ''}</span>
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-4 font-sans-ui text-xs">
          {drawerTab === 'map' ? (
            <JiuzhouMapPanel
              state={state}
              pastLives={pastLives}
              codexLandmarkIds={codexLandmarkIds}
              dynamicLandmarks={dynamicLandmarks}
              mapRegionOverrides={mapRegionOverrides}
              activeCalamity={activeCalamity}
              worldEvents={worldEvents}
              npcs={npcs}
              onTravelTo={
                onTravelTo
                  ? (dest) => {
                      setDrawerTab('attrs');
                      onClose();
                      onTravelTo(dest);
                    }
                  : undefined
              }
            />
          ) : drawerTab === 'achievements' ? (
            <AchievementsPanel
              store={achievementStore}
              codexStore={codexStore}
              claimedAchievementIds={claimedAchievementIds}
              onClaimAchievementRewards={onClaimAchievementRewards}
            />
          ) : (
            <>
          {onOpenProtagonistPortrait && (
            <div className="rounded-xl p-3 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] flex items-center gap-3">
              {protagonistPortraitUrl ? (
                <button
                  type="button"
                  data-testid="attr-protagonist-portrait-img-btn"
                  aria-label="查看主角立绘大图"
                  onClick={(e) => {
                    e.stopPropagation();
                    setPortraitLightboxOpen(true);
                  }}
                  className="shrink-0 w-14 h-[72px] rounded-xl overflow-hidden border border-[var(--accent-gold-border)]"
                >
                  <img
                    src={protagonistPortraitUrl}
                    alt={s.identity.name}
                    className="w-full h-full object-cover"
                  />
                </button>
              ) : (
                <AncientSilhouette
                  gender={s.identity.gender}
                  className="shrink-0 w-14 h-[72px] rounded-xl border border-[var(--border-subtle)]"
                />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                  第 {s.lifeNumber} 世 · {s.identity.name}
                </div>
                <div className="text-[11px] font-sans-ui text-[var(--accent-gold)] truncate">
                  {formatRealmForRace(s.realm, s.identity?.race)} · {s.identity.gender} · {s.age}岁
                </div>
                <button
                  type="button"
                  data-testid="attr-draw-protagonist-btn"
                  onClick={() => {
                    onClose();
                    onOpenProtagonistPortrait();
                  }}
                  className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[11px] font-sans-ui font-semibold"
                >
                  <Palette className="w-3 h-3" />
                  {protagonistPortraitUrl ? '查看 / 重绘立绘' : '绘制当前世形象'}
                </button>
              </div>
            </div>
          )}
          {editing && (
            <div
              className="rounded-xl px-3 py-2.5 bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] space-y-2"
              aria-live="polite"
            >
              <div className="text-[11px] text-[var(--accent-gold)] font-medium">
                修改后需点击顶部「保存微调」才会生效；下方进度条为实时预览。若保存后气血 ≤ 0 或年龄 ≥ 寿元上限，将自动进入轮回结算。
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-[var(--text-secondary)] mb-0.5">
                  <span>寿元预览</span>
                  <span>
                    {Number.isFinite(draft.age) ? draft.age : '—'}/{Number.isFinite(draft.maxAge) ? draft.maxAge : '—'}岁
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent-gold)] transition-all"
                    style={{ width: `${agePct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[10px] text-[var(--text-secondary)] mb-0.5">
                  <span>气血预览</span>
                  <span>
                    {Number.isFinite(draft.hp) ? draft.hp : '—'}/{Number.isFinite(draft.maxHp) ? draft.maxHp : '—'}
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-[var(--bg-surface-2)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--accent-seal)] transition-all"
                    style={{ width: `${hpPct}%` }}
                  />
                </div>
              </div>
              {(draft.hp <= 0 || draft.age >= draft.maxAge) && (
                <div className="text-[11px] font-semibold text-[var(--accent-seal)]">
                  ⚠ 当前预览已满足身死 / 寿尽条件，保存后将进入【百世书 · 轮回结算阁】
                </div>
              )}
            </div>
          )}
          {/* 1. 当前世数 & 4. 修为境界 */}
          <div className="gold-frame rounded-2xl p-3.5">
            <div className="flex items-center justify-between mb-2">
              <span className="seal-stamp px-2 py-0.5 rounded text-[11px] font-bold">
                第 {s.lifeNumber} 世 / 100 世
              </span>
              <span className="text-[11px] text-[var(--text-muted)]">一、当前世数 · 四、修为境界</span>
            </div>

            {editing ? (
              <div className="grid grid-cols-2 gap-2 mt-2">
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">修为境界</label>
                  <select
                    value={ALL_REALMS.includes(draft.realm) ? draft.realm : ''}
                    onChange={(e) => setDraft({ ...draft, realm: e.target.value })}
                    className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--accent-gold)]"
                  >
                    {ALL_REALMS.map((r) => (
                      <option key={r} value={r}>
                        {formatRealmForRace(r, draft.identity?.race ?? s.identity?.race)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--text-secondary)] mb-1">轮回点数</label>
                  <input
                    type="number"
                    min={0}
                    value={draft.heritage.points}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        heritage: { ...draft.heritage, points: Math.max(0, Number(e.target.value) || 0) },
                      })
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-baseline justify-between mt-1">
                <div className="text-lg font-bold font-serif text-[var(--accent-gold)]">
                  {formatRealmForRace(s.realm, s.identity?.race)}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  轮回点数：<strong className="text-[var(--accent-gold)]">{s.heritage.points}</strong>
                </div>
              </div>
            )}
          </div>

          {/* 2. 寿元 & 3. 气血灵力 */}
          <div className="scroll-card rounded-2xl p-3.5 space-y-3">
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-[var(--accent-gold)]" />
                  二、寿元
                </span>
                <span className="text-[var(--text-secondary)]">
                  {s.age} / {s.maxAge} 岁（丹毒 {s.pillToxicity}/100）
                </span>
              </div>
              <div className="h-2 rounded-full bar-track overflow-hidden">
                <div
                  className="h-full rounded-full bar-fill-elastic bar-lifespan"
                  style={{ width: `${agePct}%` }}
                />
              </div>
              {editing && (
                <div className="grid grid-cols-3 gap-2 mt-2">
                  <div>
                    <label className="text-[10px] text-[var(--text-muted)]">当前年龄</label>
                    <input
                      type="number"
                      value={draft.age}
                      onChange={(e) => setDraft({ ...draft, age: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--text-muted)]">寿元上限</label>
                    <input
                      type="number"
                      value={draft.maxAge}
                      onChange={(e) => setDraft({ ...draft, maxAge: Number(e.target.value) || 1 })}
                      className="w-full px-2 py-1 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--text-muted)]">丹毒</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={draft.pillToxicity}
                      onChange={(e) =>
                        setDraft({ ...draft, pillToxicity: Math.min(100, Math.max(0, Number(e.target.value) || 0)) })
                      }
                      className="w-full px-2 py-1 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                    />
                  </div>
                </div>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1">
                  <Heart className="w-3.5 h-3.5 text-[var(--accent-seal)]" />
                  三、气血灵力
                </span>
                <span className="text-[var(--text-secondary)]">
                  {s.hp} / {s.maxHp}
                </span>
              </div>
              <div className="h-2 rounded-full bar-track overflow-hidden">
                <div
                  className={`h-full rounded-full bar-fill-elastic ${s.maxHp > 0 && s.hp / s.maxHp < 0.3 ? 'bar-hp-critical low-hp-pulse' : 'bar-hp'}`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
              {editing && (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div>
                    <label className="text-[10px] text-[var(--text-muted)]">当前气血</label>
                    <input
                      type="number"
                      value={draft.hp}
                      onChange={(e) => setDraft({ ...draft, hp: Number(e.target.value) || 0 })}
                      className="w-full px-2 py-1 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-[var(--text-muted)]">气血上限</label>
                    <input
                      type="number"
                      value={draft.maxHp}
                      onChange={(e) => setDraft({ ...draft, maxHp: Number(e.target.value) || 1 })}
                      className="w-full px-2 py-1 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 5. 轮回底蕴 */}
          <div className="scroll-card rounded-2xl p-3.5 space-y-2.5">
            <div className="font-semibold text-[var(--accent-gold)] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              五、轮回底蕴（跨世永久保留）
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl p-2 bg-[var(--bg-surface-2)]">
                <div className="text-[10px] text-[var(--text-muted)]">资质</div>
                <div className="font-bold text-[var(--text-primary)] mt-0.5">{apt}</div>
              </div>
              <div className="rounded-xl p-2 bg-[var(--bg-surface-2)]">
                <div className="text-[10px] text-[var(--text-muted)]">悟性</div>
                <div className="font-bold text-[var(--text-primary)] mt-0.5">{comp}</div>
              </div>
              <div className="rounded-xl p-2 bg-[var(--bg-surface-2)]">
                <div className="text-[10px] text-[var(--text-muted)]">血脉</div>
                <div className="font-bold text-[var(--text-primary)] mt-0.5">{blood}</div>
              </div>
            </div>

            <div>
              <div className="text-[11px] text-[var(--text-muted)] mb-1">
                永久命格词条（{s.heritage.traits.length}/{MAX_DESTINY_TRAITS}）
              </div>
              {s.heritage.traits.length === 0 ? (
                <div className="text-[var(--text-muted)]">尚未激活（轮回结算阁可解锁）</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {s.heritage.traits.map((id) => {
                    const trait = DESTINY_TRAITS.find((t) => t.id === id);
                    return (
                      <span
                        key={id}
                        className="px-2 py-0.5 rounded-lg bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-[var(--accent-gold)] font-medium"
                      >
                        【{trait?.name ?? id}】
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {s.heritage.activeSingleLifeOptions.length > 0 && (
              <div>
                <div className="text-[11px] text-[var(--text-muted)] mb-1">本世生效定制项</div>
                <div className="flex flex-wrap gap-1.5">
                  {s.heritage.activeSingleLifeOptions.map((id) => {
                    const opt = getSingleLifeOptionMeta(id);
                    return (
                      <span
                        key={id}
                        className="px-2 py-0.5 rounded-lg bg-[var(--accent-jade-soft)] text-[var(--accent-jade)]"
                      >
                        {opt?.name ?? id}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 6. 当世身份 */}
          <div className="scroll-card rounded-2xl p-3.5 space-y-2">
            <div className="font-semibold text-[var(--accent-gold)] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5" />
              六、当世身份与财物
            </div>
            {editing ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    ['human', '人族'],
                    ['yao', '妖族'],
                  ] as const).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      data-testid={`attrs-race-${id}`}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          identity: {
                            ...draft.identity,
                            race: id,
                            yaoSpecies:
                              id === 'yao'
                                ? (draft.identity.yaoSpecies || '').trim() || '鬼狐'
                                : draft.identity.yaoSpecies,
                          },
                        })
                      }
                      className={`py-1.5 rounded-lg border text-[11px] font-medium ${
                        (draft.identity.race === 'yao' ? 'yao' : 'human') === id
                          ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {draft.identity.race === 'yao' && (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-3 gap-1.5">
                      {YAO_SPECIES_PRESETS.map((preset) => {
                        const active = (draft.identity.yaoSpecies || '').trim() === preset.name;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              setDraft({
                                ...draft,
                                identity: { ...draft.identity, race: 'yao', yaoSpecies: preset.name },
                              })
                            }
                            className={`min-w-0 px-1 py-1 rounded-lg border text-[11px] leading-tight ${
                              active
                                ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                            }`}
                          >
                            <span className="block truncate">{preset.name}</span>
                          </button>
                        );
                      })}
                    </div>
                    <input
                      type="text"
                      value={draft.identity.yaoSpecies || ''}
                      placeholder="自定义妖种"
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          identity: { ...draft.identity, race: 'yao', yaoSpecies: e.target.value },
                        })
                      }
                      className="w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                    />
                  </div>
                )}
                <input
                  type="text"
                  value={draft.identity.name}
                  onChange={(e) =>
                    setDraft({ ...draft, identity: { ...draft.identity, name: e.target.value } })
                  }
                  placeholder="姓名"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={draft.identity.region}
                  onChange={(e) =>
                    setDraft({ ...draft, identity: { ...draft.identity, region: e.target.value } })
                  }
                  placeholder="所在地域"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={draft.identity.faction}
                  onChange={(e) =>
                    setDraft({ ...draft, identity: { ...draft.identity, faction: e.target.value } })
                  }
                  placeholder="势力职位"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                />
                <input
                  type="text"
                  value={draft.wealth}
                  onChange={(e) => setDraft({ ...draft, wealth: e.target.value })}
                  placeholder="财物灵石"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                />
              </div>
            ) : (
              <div className="space-y-1 text-[var(--text-secondary)]">
                <div>姓名：{s.identity.name}（{s.identity.gender}）</div>
                {s.identity.race === 'yao' && (
                  <div>种族：{formatRaceLabel(s.identity)}</div>
                )}
                <div>出身：{s.identity.origin}</div>
                <div>势力：{s.identity.faction}</div>
                <div>地域：{s.identity.region}</div>
                <div className="text-[var(--accent-gold)]">财物：{s.wealth}</div>
              </div>
            )}
          </div>

          {/* 7. 功法与百艺 */}
          {(() => {
            const indexed = s.skills.map((sk, idx) => ({ sk, idx }));
            const bagEntries = indexed.filter(({ sk }) => sk.category === '随身物');
            const skillEntries = indexed.filter(({ sk }) => sk.category !== '随身物');
            const isPastLifeSkill = (sk: (typeof s.skills)[number]) => Boolean(sk.isPastLifeMemory) || (typeof sk.note === 'string' && sk.note.includes('前世记忆'));
            const currentSkills = skillEntries.filter(({ sk }) => !isPastLifeSkill(sk));
            const pastSkills = skillEntries.filter(({ sk }) => isPastLifeSkill(sk));
            const pastOpen = pastSkillsOpen ?? pastSkills.length <= 3;
            type SkillItem = (typeof s.skills)[number];
            const isFragmentSkill = (sk: SkillItem) =>
              /残卷|残方|残篇|残本|残缺|不全/.test(`${sk.name || ''} ${sk.note || ''}`);

            const gradeOf = (sk: SkillItem) => resolveSkillGrade(sk);
            const gradeBadge = (sk: SkillItem) => {
              const g = gradeOf(sk);
              return (
                <span
                  className={`skill-grade-badge skill-grade-${g.tier}`}
                  title={g.marked ? `品阶：${g.label}` : '未标明品阶'}
                >
                  {g.label}
                </span>
              );
            };
            const displaySkillName = (sk: SkillItem) => {
              const g = gradeOf(sk);
              return g.marked ? stripGradeFromSkillName(sk.name, g.label) : sk.name;
            };
            const rankIsGradeOnly = (sk: SkillItem) => {
              const rank = (sk.rank || '').trim();
              if (!rank) return false;
              if (/粗通|入门|初窥|初成|小成|大成|精通|熟练|圆满|巅峰|大圆满|通大半|初步参悟|火候通明/.test(rank)) return false;
              return Boolean(detectGradeInText(rank));
            };
            const gradeEditor = (sk: SkillItem, idx: number) =>
              editing ? (
                <label className="mt-1 flex items-center gap-1.5 min-w-0 text-[10px] text-[var(--text-muted)]">
                  <span className="shrink-0">品阶</span>
                  <input
                    type="text"
                    value={sk.grade ?? ''}
                    placeholder={gradeOf(sk).marked ? gradeOf(sk).label : '如 玄阶下品'}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const value = e.target.value;
                      setDraft({
                        ...draft,
                        skills: draft.skills.map((item, i) => {
                          if (i !== idx) return item;
                          const next = { ...item };
                          if (value.trim()) next.grade = value;
                          else delete next.grade;
                          return next;
                        }),
                      });
                    }}
                    className="min-w-0 flex-1 px-2 py-1 rounded-md bg-[var(--bg-page)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-primary)]"
                    aria-label={'编辑' + sk.name + '的品阶'}
                  />
                </label>
              ) : null;
            const byGradeDesc = (a: { sk: SkillItem; idx: number }, b: { sk: SkillItem; idx: number }) =>
              gradeOf(b.sk).tier - gradeOf(a.sk).tier || a.idx - b.idx;

            const bareSkillName = (name: string) => name.replace(/[《》「」]/g, '').trim() || name;
            const canAct = Boolean(onSkillAction) && !skillActionDisabled && !editing;

            const needsInspect = (sk: SkillItem) =>
              /待读|待验|未修|封印/.test(`${sk.rank || ''} ${sk.note || ''}`);
            const inspectActionText = (sk: SkillItem) => {
              const name = bareSkillName(sk.name);
              const blob = `${sk.rank || ''} ${sk.note || ''}`;
              if (/封印/.test(blob)) {
                return `取出随身的「${name}」，仔细查探其上的封印，弄清能否解开以及破封的条件`;
              }
              return `取出随身的「${name}」，仔细查探或使用，弄清它记载的内容、功效与真实品阶`;
            };

            const renderEntry = ({ sk, idx }: { sk: SkillItem; idx: number }) => (
              <div
                key={sk.name + '-' + idx}
                className="flex items-start justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--bg-surface-2)] min-w-0"
              >
                <div className="min-w-0 break-words">
                  <div className="flex items-center flex-wrap gap-1.5">
                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-page)] text-[var(--text-muted)]">
                      {sk.category}
                    </span>
                    <span className="font-medium text-[var(--text-primary)] break-words">{displaySkillName(sk)}</span>
                    {gradeBadge(sk)}
                    {sk.rank && !rankIsGradeOnly(sk) && <span className="text-[10px] text-[var(--accent-gold)]">{sk.rank}</span>}
                    {isPastLifeSkill(sk) && (
                      <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--accent-seal-soft)] text-[var(--accent-seal)]">
                        前世记忆·待重修
                      </span>
                    )}
                  </div>
                  {sk.note && !isPastLifeSkill(sk) && (
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5 break-words">{sk.note}</div>
                  )}
                  {gradeEditor(sk, idx)}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {!editing && needsInspect(sk) && onSkillAction && (
                    <button
                      type="button"
                      disabled={!canAct}
                      onClick={() => startSkillTurn(inspectActionText(sk))}
                      className="h-6 px-1.5 rounded-md border border-[var(--accent-gold-border)] text-[10px] leading-none whitespace-nowrap text-[var(--accent-gold)] shrink-0 disabled:opacity-40"
                      aria-label={'查探或使用' + sk.name}
                    >
                      查探/使用
                    </button>
                  )}
                  {editing && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          skills: draft.skills.filter((_, i) => i !== idx),
                        })
                      }
                      className="p-1 text-[var(--accent-seal)] shrink-0"
                      aria-label={'删除' + sk.name}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );

            const patchSkill = (idx: number, patch: Partial<SkillItem>) => {
              onUpdateState({
                ...state,
                skills: state.skills.map((item, i) => (i === idx ? { ...item, ...patch } : item)),
              });
            };

            const togglePrimary = (idx: number) => {
              const target = state.skills[idx];
              if (!target) return;
              if (target.isPrimary === true) {
                patchSkill(idx, { isPrimary: false });
                setPrimaryHint('');
                return;
              }
              const pinned = state.skills.filter(
                (item) => item.category !== '随身物' && item.archived !== true && item.isPrimary === true
              ).length;
              if (pinned >= 3) {
                setPrimaryHint('最多置顶 3 门主修');
                window.setTimeout(() => setPrimaryHint(''), 2200);
                return;
              }
              patchSkill(idx, { isPrimary: true });
              setPrimaryHint('');
            };

            const toggleFusionPick = (idx: number) => {
              setFusionPicks((prev) => {
                if (prev.includes(idx)) return prev.filter((i) => i !== idx);
                if (prev.length >= 2) return prev;
                return [...prev, idx];
              });
            };

            const startSkillTurn = (actionText: string) => {
              if (!canAct || !onSkillAction) return;
              setFusionMode(false);
              setFusionPicks([]);
              onClose();
              onSkillAction(actionText);
            };

            const actionBtn =
              'h-6 px-1.5 rounded-md border text-[10px] leading-none whitespace-nowrap inline-flex items-center gap-0.5 shrink-0 disabled:opacity-40';

            const renderSkillCard = (
              { sk, idx }: { sk: SkillItem; idx: number },
              opts: { archived?: boolean } = {}
            ) => {
              const archived = Boolean(opts.archived);
              const fragment = isFragmentSkill(sk);
              const picked = fusionMode && fusionPicks.includes(idx);
              const primary = sk.isPrimary === true && !archived;
              const selectable = fusionMode && !archived && !editing;
              return (
                <div
                  key={sk.name + '-' + idx}
                  onClick={selectable ? () => toggleFusionPick(idx) : undefined}
                  className={
                    'px-2.5 py-2 rounded-xl min-w-0 border transition ' +
                    (picked
                      ? 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold)]'
                      : 'bg-[var(--bg-surface-2)] border-transparent') +
                    (selectable ? ' cursor-pointer' : '')
                  }
                >
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0 break-words">
                      <div className="flex items-center flex-wrap gap-1.5">
                        {selectable && (
                          <span
                            aria-hidden="true"
                            className={
                              'w-3.5 h-3.5 rounded border inline-flex items-center justify-center shrink-0 ' +
                              (picked
                                ? 'bg-[var(--accent-gold)] border-[var(--accent-gold)] text-[var(--accent-gold-ink)]'
                                : 'border-[var(--border-subtle)]')
                            }
                          >
                            {picked && <Check className="w-3 h-3" />}
                          </span>
                        )}
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-page)] text-[var(--text-muted)]">
                          {sk.category}
                        </span>
                        <span className="font-medium text-[var(--text-primary)] break-words">{displaySkillName(sk)}</span>
                        {gradeBadge(sk)}
                        {sk.rank && !rankIsGradeOnly(sk) && <span className="text-[10px] text-[var(--accent-gold)]">{sk.rank}</span>}
                        {primary && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]">
                            ⭐ 主修
                          </span>
                        )}
                        {fragment && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-[var(--accent-seal-soft)] text-[var(--accent-seal)]">
                            残卷
                          </span>
                        )}
                        {isPastLifeSkill(sk) && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--accent-seal-soft)] text-[var(--accent-seal)]">
                            前世记忆·待重修
                          </span>
                        )}
                      </div>
                      {sk.note && !isPastLifeSkill(sk) && (
                        <div className="text-[11px] text-[var(--text-muted)] mt-0.5 break-words">{sk.note}</div>
                      )}
                      {gradeEditor(sk, idx)}
                    </div>
                    {editing && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({
                            ...draft,
                            skills: draft.skills.filter((_, i) => i !== idx),
                          })
                        }
                        className="p-1 text-[var(--accent-seal)] shrink-0"
                        aria-label={'删除' + sk.name}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {!editing && !fusionMode && (
                    <div className="flex flex-wrap gap-1 mt-1.5 min-w-0">
                      {archived ? (
                        <button
                          type="button"
                          onClick={() => patchSkill(idx, { archived: false })}
                          className={actionBtn + ' border-[var(--accent-gold-border)] text-[var(--accent-gold)]'}
                        >
                          解封
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => togglePrimary(idx)}
                            aria-pressed={primary}
                            className={
                              actionBtn +
                              (primary
                                ? ' border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                                : ' border-[var(--border-subtle)] text-[var(--text-secondary)]')
                            }
                          >
                            <Star className={'w-3 h-3 ' + (primary ? 'fill-current' : '')} />
                            {primary ? '取消主修' : '主修'}
                          </button>
                          {onSkillAction && (
                            <button
                              type="button"
                              disabled={!canAct}
                              onClick={() =>
                                startSkillTurn(
                                  fragment
                                    ? `结合自身悟性与积累，潜心参悟推演《${bareSkillName(sk.name)}》，尝试补全其中残缺法门`
                                    : `闭关静心修炼打磨《${bareSkillName(sk.name)}》，体悟运功法门以求精进`
                                )
                              }
                              className={actionBtn + ' border-[var(--accent-gold-border)] text-[var(--accent-gold)]'}
                            >
                              {fragment ? '参悟补全' : '修炼'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              patchSkill(idx, { archived: true, isPrimary: false });
                              setFusionPicks((prev) => prev.filter((i) => i !== idx));
                            }}
                            className={actionBtn + ' border-[var(--border-subtle)] text-[var(--text-muted)]'}
                          >
                            封存
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            };

            const matchesFilter = (sk: SkillItem) => {
              if (skillFilter === 'arts') return sk.category === '功法' || sk.category === '秘术';
              if (skillFilter === 'craft') return sk.category === '百艺';
              if (skillFilter === 'fragment') return isFragmentSkill(sk);
              return true;
            };
            const primaryFirst = (
              a: { sk: SkillItem; idx: number },
              b: { sk: SkillItem; idx: number }
            ) =>
              Number(b.sk.isPrimary === true) - Number(a.sk.isPrimary === true) || byGradeDesc(a, b);
            const liveSkills = skillEntries.filter(({ sk }) => sk.archived !== true);
            const archivedSkills = skillEntries.filter(({ sk }) => sk.archived === true);
            const shownCurrent = liveSkills
              .filter(({ sk }) => !isPastLifeSkill(sk) && matchesFilter(sk))
              .sort(primaryFirst);
            const shownPast = liveSkills
              .filter(({ sk }) => isPastLifeSkill(sk) && matchesFilter(sk))
              .sort(byGradeDesc);
            const shownArchived = archivedSkills.filter(({ sk }) => matchesFilter(sk)).sort(byGradeDesc);
            const fusionReady =
              fusionPicks.length === 2 &&
              fusionPicks.every((i) => {
                const sk = s.skills[i];
                return sk && sk.category !== '随身物' && sk.archived !== true;
              });
            const fusionNames = fusionPicks.map((i) => bareSkillName(s.skills[i]?.name ?? ''));
            const filterChips: Array<{ id: typeof skillFilter; label: string }> = [
              { id: 'all', label: '全部' },
              { id: 'arts', label: '功法秘术' },
              { id: 'craft', label: '百艺' },
              { id: 'fragment', label: '残卷待补' },
            ];

            const tabClass = (active: boolean) =>
              'min-w-0 flex-1 h-8 px-2 rounded-lg text-[11px] font-medium whitespace-nowrap truncate transition ' +
              (active
                ? 'bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]');

            const foldButton = (
              label: string,
              openNow: boolean,
              toggle: () => void,
              tone: string
            ) => (
              <button
                type="button"
                onClick={toggle}
                aria-expanded={openNow}
                className={'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] text-[11px] ' + tone}
              >
                <span className="truncate">{label}</span>
                {openNow ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                )}
              </button>
            );

            return (
              <div className="scroll-card rounded-2xl p-3.5 space-y-2 min-w-0 overflow-hidden">
                <div className="font-semibold text-[var(--accent-gold)] flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  七、功法、百艺与随身物
                </div>
                <div
                  className="flex gap-1 p-1 rounded-xl bg-[var(--bg-surface-2)] min-w-0"
                  role="tablist"
                  aria-label="功法与行囊分类"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={skillBagTab === 'skills'}
                    onClick={() => setSkillBagTab('skills')}
                    className={tabClass(skillBagTab === 'skills')}
                  >
                    功法百艺 ({skillEntries.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={skillBagTab === 'bag'}
                    onClick={() => {
                      setSkillBagTab('bag');
                      setFusionMode(false);
                      setFusionPicks([]);
                    }}
                    className={tabClass(skillBagTab === 'bag')}
                  >
                    随身行囊 ({bagEntries.length})
                  </button>
                </div>

                {skillBagTab === 'skills' && (
                  <div className="flex items-center gap-1 min-w-0">
                    <div className="flex flex-wrap gap-1 min-w-0 flex-1" role="group" aria-label="功法筛选">
                      {filterChips.map((chip) => (
                        <button
                          key={chip.id}
                          type="button"
                          aria-pressed={skillFilter === chip.id}
                          onClick={() => setSkillFilter(chip.id)}
                          className={
                            'h-6 px-2 rounded-full border text-[10px] whitespace-nowrap ' +
                            (skillFilter === chip.id
                              ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-semibold'
                              : 'border-[var(--border-subtle)] text-[var(--text-secondary)]')
                          }
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                    {!editing && (
                      <button
                        type="button"
                        aria-pressed={fusionMode}
                        onClick={() => {
                          setFusionMode((v) => !v);
                          setFusionPicks([]);
                        }}
                        className={
                          'h-6 px-2 rounded-full border text-[10px] whitespace-nowrap shrink-0 ' +
                          (fusionMode
                            ? 'border-[var(--accent-gold)] bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-semibold'
                            : 'border-[var(--accent-gold-border)] text-[var(--accent-gold)]')
                        }
                      >
                        {fusionMode ? '取消融合' : '融合推演'}
                      </button>
                    )}
                  </div>
                )}

                {skillBagTab === 'skills' && fusionMode && (
                  <div className="space-y-1 min-w-0">
                    <div className="text-[10px] text-[var(--text-muted)]">
                      勾选 2 门未封存的功法、秘术或百艺（已选 {fusionPicks.length}/2）
                    </div>
                    {fusionReady && (
                      <button
                        type="button"
                        disabled={!canAct}
                        onClick={() =>
                          startSkillTurn(
                            `结合自身悟性与修为底蕴，尝试将《${fusionNames[0]}》与《${fusionNames[1]}》融会贯通、去芜存菁，推演融合成一门更精炼的新功法或秘术；若融合成功则以新功法替代旧法，若悟性不足则记录心得或遭遇小挫`
                          )
                        }
                        className="w-full min-w-0 px-2 py-1.5 rounded-lg bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-[11px] font-bold break-words disabled:opacity-40"
                      >
                        开始融合《{fusionNames[0]}》+《{fusionNames[1]}》
                      </button>
                    )}
                  </div>
                )}

                {skillBagTab === 'skills' && primaryHint && (
                  <div role="status" className="text-[10px] text-[var(--accent-seal)]">
                    {primaryHint}
                  </div>
                )}

                {skillBagTab === 'skills' ? (
                  skillEntries.length === 0 ? (
                    <div className="text-[var(--text-muted)]">暂无功法百艺</div>
                  ) : (
                    <div className="space-y-1.5">
                      {shownCurrent.length === 0 ? (
                        <div className="text-[var(--text-muted)]">
                          {liveSkills.some(({ sk }) => !isPastLifeSkill(sk)) ? '此筛选下暂无当世功法' : '当世尚未修习功法'}
                        </div>
                      ) : (
                        shownCurrent.map((item) => renderSkillCard(item))
                      )}
                      {shownPast.length > 0 && (
                        <div className="pt-1">
                          {foldButton(
                            `前世记忆·待重修 (${shownPast.length})`,
                            pastOpen,
                            () => setPastSkillsOpen(!pastOpen),
                            'text-[var(--accent-seal)]'
                          )}
                          {pastOpen && (
                            <div className="space-y-1.5 mt-1.5">
                              {shownPast.map((item) => renderSkillCard(item))}
                            </div>
                          )}
                        </div>
                      )}
                      {shownArchived.length > 0 && (
                        <div className="pt-1">
                          {foldButton(
                            `已封存/淘汰功法 (${shownArchived.length})`,
                            archivedSkillsOpen,
                            () => setArchivedSkillsOpen(!archivedSkillsOpen),
                            'text-[var(--text-muted)]'
                          )}
                          {archivedSkillsOpen && (
                            <div className="space-y-1.5 mt-1.5">
                              {shownArchived.map((item) => renderSkillCard(item, { archived: true }))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                ) : bagEntries.length === 0 ? (
                  <div className="text-[var(--text-muted)]">行囊空空</div>
                ) : (
                  <div className="space-y-1.5">{[...bagEntries].sort(byGradeDesc).map(renderEntry)}</div>
                )}

                {editing && (
                  <div className="flex gap-1.5 pt-1 min-w-0">
                    <input
                      type="text"
                      value={newSkillName}
                      onChange={(e) => setNewSkillName(e.target.value)}
                      placeholder={skillBagTab === 'bag' ? '新增随身物…' : '新增功法/秘术/百艺…'}
                      className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newSkillName.trim()) return;
                        setDraft({
                          ...draft,
                          skills: [
                            ...draft.skills,
                            { name: newSkillName.trim(), category: skillBagTab === 'bag' ? '随身物' : '功法' },
                          ],
                        });
                        setNewSkillName('');
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] shrink-0"
                      aria-label="新增条目"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {/* 8. 跨世因果与伏笔 */}
          <div className="scroll-card rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-[var(--accent-gold)] flex items-center gap-1.5">
                <History className="w-3.5 h-3.5" />
                八、跨世因果与伏笔
              </div>
              {s.karma.length > 0 && (
                <span className="text-[11px] text-[var(--text-muted)]">
                  未了 {activeKarma.length} 条
                </span>
              )}
            </div>
            {staleKarmaCleanup.resolvedCount > 0 && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    const base = editing ? draft : state;
                    const res = autoResolveStaleKarma(base.karma, base.lifeNumber);
                    if (res.resolvedCount <= 0) return;
                    if (editing) {
                      setDraft({ ...draft, karma: res.karma });
                    } else {
                      onUpdateState({ ...state, karma: res.karma });
                    }
                    setKarmaCleanupHint(`已归档 ${res.resolvedCount} 条过时因果`);
                    window.setTimeout(() => setKarmaCleanupHint(''), 2600);
                  }}
                  className="px-2 py-0.5 rounded-lg bg-[var(--accent-jade-soft)] text-[var(--accent-jade)] text-[11px] leading-5 whitespace-nowrap shrink-0"
                  title="把前世凡俗琐事、已完成的突破领赏等过时因果归档到已了结（记录保留）"
                  aria-label="一键清理过时"
                >
                  一键清理过时（{staleKarmaCleanup.resolvedCount}）
                </button>
                {karmaCleanupHint && (
                  <span className="text-[11px] text-[var(--accent-jade)] min-w-0 break-words" role="status">
                    {karmaCleanupHint}
                  </span>
                )}
              </div>
            )}
            {staleKarmaCleanup.resolvedCount === 0 && karmaCleanupHint && (
              <div className="text-[11px] text-[var(--accent-jade)]" role="status">
                {karmaCleanupHint}
              </div>
            )}
            {s.karma.length === 0 ? (
              <div className="text-[var(--text-muted)]">尚无跨世伏笔（藏宝洞府、家族产业、仇敌与器灵羁绊将记录于此）</div>
            ) : activeKarma.length === 0 ? (
              <div className="text-[var(--text-muted)]">当前无未了因果（已了结条目已折叠在下方）</div>
            ) : (
              <div className="space-y-1.5">
                {activeKarma.map((k) => (
                  <div key={k.id} className="px-2.5 py-2 rounded-xl bg-[var(--bg-surface-2)]">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-medium text-[var(--text-primary)] min-w-0 break-words">{k.title}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] text-[var(--text-muted)] whitespace-nowrap">第{k.lifeCreated}世</span>
                        {!editing && (
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateState({
                                ...state,
                                karma: state.karma.map((item) =>
                                  item.id === k.id ? { ...item, resolved: true } : item
                                ),
                              })
                            }
                            className="px-1.5 py-0.5 rounded bg-[var(--accent-jade-soft)] text-[var(--accent-jade)] text-[10px] leading-4 whitespace-nowrap shrink-0 flex items-center gap-0.5"
                            title="了结这条因果（记录保留，可在已了结列表中恢复）"
                            aria-label={`了结因果 ${k.title}`}
                          >
                            <Check className="w-3 h-3" />
                            了结
                          </button>
                        )}
                        {editing && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  karma: draft.karma.map((item) =>
                                    item.id === k.id ? { ...item, resolved: true } : item
                                  ),
                                })
                              }
                              className="px-1.5 py-0.5 rounded bg-[var(--accent-jade-soft)] text-[var(--accent-jade)] text-[10px] flex items-center gap-0.5"
                              title="标记为已了结"
                            >
                              <Check className="w-3 h-3" />
                              标记已了结
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft({
                                  ...draft,
                                  karma: draft.karma.filter((item) => item.id !== k.id),
                                })
                              }
                              className="p-1 text-[var(--accent-seal)]"
                              aria-label={`删除因果 ${k.title}`}
                              title="删除"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">{k.detail}</p>
                  </div>
                ))}
              </div>
            )}
            {resolvedKarma.length > 0 && (
              <div className="pt-1 space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowResolvedKarma((v) => !v)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-secondary)] flex items-center justify-between transition"
                  aria-expanded={showResolvedKarma}
                >
                  <span>已了结因果（{resolvedKarma.length} 条）</span>
                  {showResolvedKarma ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {showResolvedKarma && (
                  <div className="space-y-1.5">
                    {resolvedKarma.map((k) => (
                      <div
                        key={k.id}
                        className="px-2.5 py-2 rounded-xl bg-[var(--bg-surface-2)]/70 border border-[var(--border-subtle)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-medium text-[var(--text-muted)] line-through truncate">
                              {k.title}
                            </span>
                            <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-page)] text-[var(--text-muted)]">
                              已了结
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] text-[var(--text-muted)]">第{k.lifeCreated}世</span>
                            {editing && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft({
                                      ...draft,
                                      karma: draft.karma.map((item) =>
                                        item.id === k.id ? { ...item, resolved: false } : item
                                      ),
                                    })
                                  }
                                  className="px-1.5 py-0.5 rounded bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[10px] flex items-center gap-0.5"
                                  title="恢复为未了因果"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  恢复未了
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft({
                                      ...draft,
                                      karma: draft.karma.filter((item) => item.id !== k.id),
                                    })
                                  }
                                  className="p-1 text-[var(--accent-seal)]"
                                  aria-label={`删除因果 ${k.title}`}
                                  title="删除"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] line-through mt-0.5">
                          {k.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {editing && (
              <div className="flex gap-1.5 pt-1">
                <input
                  type="text"
                  value={newKarmaTitle}
                  onChange={(e) => setNewKarmaTitle(e.target.value)}
                  placeholder="补充跨世因果伏笔…"
                  className="flex-1 px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface-2)] border border-[var(--border-subtle)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newKarmaTitle.trim()) return;
                    setDraft({
                      ...draft,
                      karma: [
                        ...draft.karma,
                        {
                          id: 'karma-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
                          title: newKarmaTitle.trim(),
                          detail: newKarmaTitle.trim(),
                          lifeCreated: draft.lifeNumber,
                          resolved: false,
                        },
                      ],
                    });
                    setNewKarmaTitle('');
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {/* Past lives digest */}
          {pastLives.length > 0 && (
            <div className="scroll-card rounded-2xl p-3.5 space-y-2">
              <div className="font-semibold text-[var(--text-secondary)]">
                前世纪要（已历 {pastLives.length} 世）
              </div>
              <div className="space-y-2">
                {pastLives.map((p) => (
                  <div key={p.lifeNumber} className="p-2.5 rounded-xl bg-[var(--bg-surface-2)]">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-bold text-[var(--text-primary)] min-w-0 truncate">
                        第 {p.lifeNumber} 世 · {p.name}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onOpenPastLifePoster && (
                          <button
                            type="button"
                            data-testid={`past-life-poster-btn-${p.lifeNumber}`}
                            onClick={() => onOpenPastLifePoster(p)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)]/80 text-[var(--accent-gold)] text-[10px] font-semibold hover:bg-[var(--accent-gold)] hover:text-[var(--accent-gold-ink)] transition"
                            title="生成该世古风生平画卷"
                          >
                            <ScrollText className="w-3 h-3 shrink-0" />
                            <span>画卷</span>
                          </button>
                        )}
                        <span className="seal-stamp px-1.5 py-0.5 rounded text-[10px] font-bold">
                          {p.rating}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-[var(--accent-gold)] mb-1">
                      {p.finalRealm} · 享年 {p.finalAge} 岁
                      {p.finalWorldYear ? ` · ${formatWorldYear(p.finalWorldYear)}` : ''} · +{p.pointsEarned} 点
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                      {p.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
            </>
          )}
        </div>
      </div>
      <PortraitLightbox
        src={portraitLightboxOpen ? (protagonistPortraitLightboxUrl || protagonistPortraitUrl || null) : null}
        title={`第 ${s.lifeNumber} 世 · ${s.identity.name}`}
        onClose={() => setPortraitLightboxOpen(false)}
      />
    </div>
  );
};
