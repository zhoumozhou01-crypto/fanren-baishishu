import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpenCheck,
  Compass,
  BookMarked,
  Brain,
  ChevronDown,
  ChevronUp,
  Home,
  Loader2,
  Moon,
  RefreshCw,
  ScrollText,
  Send,
  Settings,
  Sliders,
  Square,
  Sun,
  Undo2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { TurnPerformanceStats } from '../types/game';
import type { AchievementDef } from '../data/achievements';
import { appendFormatReminder, buildChatMessages, buildSystemPrompt } from '../data/systemPrompt';
import ClickSpark from './reactbits/ClickSpark';
import {
  evaluateAchievements,
  claimUnlockedAchievementRewards,
  type AchievementStore,
} from '../services/achievements';
import { audioEngine } from '../services/audioEngine';
import { haptics } from '../services/haptics';
import { registerBackHandler } from '../services/nativeBridge';
import { computeYearJumpForNewLife, formatWorldYear, resolveWorldYear } from '../services/chronicle';
import {
  applyCrossLifeNpcFates,
  buildWorldSeedMemories,
  runCrossLifeEvolution,
  buildLocalCrossLifeEvolution,
} from '../services/crossLifeEvolution';
import { fateSealLabel, evaluateTurnFateDice, evaluateSuppressedWithoutJudge, isSuppressedRoll } from '../services/fateDice';
import { assessPressure, shouldBlockCrushHpLoss, type PressureAssessment } from '../services/combatPower';
import { discoverLandmarksFromTurn, rollbackDynamicLandmarksByTurnId } from '../services/dynamicMap';
import {
  advanceCalamityAfterTurn,
  attachGeneratedCalamity,
  captureCalamitySnapshot,
  generateCalamityInBackground,
  isWorldCalamityEnabled,
  rollbackCalamityForUndo,
  shouldBrewCalamity,
} from '../services/worldCalamity';
import { requestStateRepairDetailed, streamCompletion, isAiFateJudgeEnabled, type StreamCompletionStats } from '../services/llmClient';
import { streamMockCompletion } from '../services/mockEngine';
import {
  applyGameStatePayload,
  applySuppressedCheapCost,
  compressOldMessages,
  buildFallbackSettlement,
  executeReincarnation,
  buildRebirthCustomizationDirective,
  preserveInheritedRealmOnOpening,
  type ReincarnationPurchasePlan,
} from '../services/stateEngine';
import type { CodexStore } from '../services/codex';
import { exportSaveToJson } from '../services/storage';
import { parseGameResponse, parseRepairResponse, stripGameStateForDisplay } from '../services/streamParser';
import type { ApiConfig, CharacterState, FateRollResult, NpcProfile, SaveSlot, StoryMessage, ThemeMode } from '../types/game';
import {
  getMemoriesBySaveId,
  putMemory,
  upsertMemoryUpdates,
  rollbackMemoriesByTurnId,
  deleteMemory,
  ensureGraphMigrated,
  getRelationsBySaveId,
  putMemoriesBulk,
} from '../services/memoryDb';
import {
  createPastLifeArchiveMemory,
  embedMemoryItemsInBackground,
  hasUsableEmbeddingConfig,
  MEMORY_CATEGORY_META,
  retrieveMemoriesForTurn,
} from '../services/memoryRag';
import { AncientCorners } from './AncientDecor';
import { AttributesDrawer } from './AttributesDrawer';
import { MemoryVaultDrawer } from './MemoryVaultDrawer';
import { ReincarnationModal } from './ReincarnationModal';
import { LifePosterModal } from './LifePosterModal';
import type { LifePosterInput } from '../services/lifePoster';
import { StoryRichText } from './StoryRichText';
import { formatRealmForRace } from '../data/worldRules';
import { WorldEventsDrawer } from './WorldEventsDrawer';
import { NpcBookDrawer } from './NpcBookDrawer';
import {
  ageLivingNpcs,
  ageNpcsForYearJump,
  reconcileNpcLifespanForYearJump,
  applyNpcUpdates,
  collectNpcIdsWithExplicitAge,
  evolveNpcsForNewLife,
  archivePastLifeAffinityForNewLife,
  formatNpcChangePill,
  rollbackNpcsByTurnId,
} from '../services/npcBook';
import {
  applyLivingNpcEvolution,
  evolveLivingNpcsOnTimeSkip,
  shouldEvolveLivingNpcs,
} from '../services/npcEvolution';
import {
  getPortraitsBySaveId,
  protagonistPortraitKey,
  portraitLightboxSrc,
  putPortrait,
  type PortraitRecord,
} from '../services/portraitDb';
import {
  applyHiddenDirectorResult,
  countLifeTurns,
  isBackgroundEnhanceEnabled,
  rollbackHiddenThreadsByTurnId,
  runHiddenDirectorInBackground,
  shouldRunHiddenDirector,
} from '../services/hiddenDirector';
import {
  consolidateMemoriesInBackground,
  extractSemanticEdgesInBackground,
  shouldAutoConsolidate,
} from '../services/memoryGraphAi';
import {
  appendMidTermRecap,
  applyLongTermArchive,
  archiveMidTermRecapsWithAI,
  dropMidTermRecapsAfterUndo,
  dropStaleRecapAfterUndo,
  lifeTurnPairs,
  midTermResultStillApplicable,
  shortWindowTurns,
  shouldArchiveMidTerm,
  shouldSummarizeMidTerm,
  summarizeMidTermWithAI,
} from '../services/historyCompactor';
import {
  deleteTurnVector,
  makeTurnVectorId,
  putTurnVector,
  updateTurnVectorEmbedding,
} from '../services/turnVectorDb';
import { fetchEmbeddingVector, resolveEmbeddingCredentials } from '../services/memoryRag';
import { generateLifeEpitaphWithAI } from '../services/lifeEpitaph';
import {
  isSettlementJudgeAvailable,
  judgeLifeSettlementWithAI,
} from '../services/lifeSettlementJudge';
import {
  applyEventUpdates,
  rollbackWorldEventsByTurnId,
  archiveEventsForNewLife,
  countActiveEvents,
  shouldAppendThreeExitsReminder,
  fallbackDangerFromNewKarma,
  keepPursuitOpenAfterCheapEscape,
  THREE_EXITS_TAIL_REMINDER,
} from '../services/worldEvents';

interface Props {
  save: SaveSlot;
  apiConfig: ApiConfig;
  theme: ThemeMode;
  achievementStore: AchievementStore;
  codexStore: CodexStore;
  onAchievementsChange: (next: AchievementStore) => void;
  onToggleTheme: () => void;
  onToggleAudio: () => void;
  onUpdateSave: (next: SaveSlot) => void;
  onBackHome: () => void;
  onOpenSettings: (section?: 'imageGen') => void;
}

const EMPTY_NARRATIVE_MARKERS = ['（天机晦暗，未得回应。）', '（天机晦暗，书页无字。）'];
function isEmptyNarrative(content: string): boolean {
  const t = (content || '').trim();
  return t === '' || EMPTY_NARRATIVE_MARKERS.includes(t);
}

const HIGHLIGHT_META: Record<
  string,
  { label: string; seal: string; accentCls: string; sealCls: string }
> = {
  breakthrough: {
    label: '破境留痕',
    seal: '破',
    accentCls: 'border-[var(--accent-gold)]/55 bg-gradient-to-r from-[var(--accent-gold-soft)] via-[var(--bg-surface)] to-[var(--bg-surface)]',
    sealCls: 'border-[var(--accent-gold)] text-[var(--accent-gold)] bg-[var(--accent-gold-soft)]',
  },
  treasure: {
    label: '奇遇获宝',
    seal: '宝',
    accentCls: 'border-[var(--accent-jade)]/55 bg-gradient-to-r from-[var(--accent-jade-soft)] via-[var(--bg-surface)] to-[var(--bg-surface)]',
    sealCls: 'border-[var(--accent-jade)] text-[var(--accent-jade)] bg-[var(--accent-jade-soft)]',
  },
  echo: {
    label: '跨世回响',
    seal: '响',
    accentCls: 'border-[var(--accent-gold-border)] bg-gradient-to-r from-[var(--accent-gold-soft)] via-[var(--bg-surface)] to-[var(--bg-surface)]',
    sealCls: 'border-[var(--accent-gold)] text-[var(--accent-gold)] bg-[var(--accent-gold-soft)]',
  },
  crisis: {
    label: '生死大劫',
    seal: '劫',
    accentCls: 'border-[var(--accent-seal)]/55 bg-gradient-to-r from-[var(--accent-seal-soft)] via-[var(--bg-surface)] to-[var(--bg-surface)]',
    sealCls: 'border-[var(--accent-seal)] text-[var(--accent-seal)] bg-[var(--accent-seal-soft)]',
  },
};

const CHOICE_CN_NUMERALS = ['壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾'];

function detectChoiceRisk(text: string): 'extreme' | 'high' | null {
  if (/极险|九死一生|必死|绝境|同归于尽/.test(text)) return 'extreme';
  if (/高险|高危|死战|血战|拼命|硬刚|强闯|险中求/.test(text)) return 'high';
  return null;
}

function formatStatsSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

function formatTurnStatsPill(stats: TurnPerformanceStats): string {
  const total = `⏱ ${formatStatsSeconds(stats.totalMs)}`;
  return stats.ttftMs !== undefined ? `${total} · 首字 ${formatStatsSeconds(stats.ttftMs)}` : total;
}

function formatTurnStatsStages(stats: TurnPerformanceStats): string {
  const parts = [`总计 ${formatStatsSeconds(stats.totalMs)}`];
  if (stats.ragMs !== undefined) parts.push(`检索 ${formatStatsSeconds(stats.ragMs)}`);
  if (stats.fateMs !== undefined) parts.push(`裁判 ${formatStatsSeconds(stats.fateMs)}`);
  const main =
    stats.ttftMs !== undefined
      ? `主模型 首字 ${formatStatsSeconds(stats.ttftMs)} / 共 ${formatStatsSeconds(stats.llmMs)}`
      : `主模型 共 ${formatStatsSeconds(stats.llmMs)}`;
  parts.push(main);
  if (stats.repairMs !== undefined) parts.push(`补抽 ${formatStatsSeconds(stats.repairMs)}`);
  return `阶段耗时：${parts.join(' ｜ ')}`;
}

function formatTokenCount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

function formatTurnStatsTokens(stats: TurnPerformanceStats): string {
  const input = stats.promptTokens;
  const output = stats.completionTokens;
  if (stats.usageSource === 'estimated') {
    const left = input !== undefined ? `~${formatTokenCount(input)}` : '~?';
    const right = output !== undefined ? `~${formatTokenCount(output)}` : '~?';
    return `Token 用量：估算 ${left} → ${right}`;
  }
  const left = input !== undefined ? formatTokenCount(input) : '?';
  const right = output !== undefined ? formatTokenCount(output) : '?';
  const cache =
    stats.cachedTokens !== undefined ? `（缓存命中 ${formatTokenCount(stats.cachedTokens)}）` : '';
  return `Token 用量：输入 ${left}${cache} → 输出 ${right}`;
}

/** 江湖风声：优先用推演给出的传闻；没有传闻时，从重要变动（陨落、重伤、破境）里整理 1~2 条 */
function buildEvolutionRumorLines(
  result: { updates: { name?: string; realm?: string; condition?: string; status?: string; summary?: string }[]; rumors: string[] },
  npcsBefore: { name: string; realm: string }[] | undefined,
  years: number
): string[] {
  const clean = (t: string) => t.replace(/\s+/g, ' ').trim().replace(/^风闻[:：]\s*/, '');
  const fromModel = (result.rumors || []).map((t) => clean(String(t || ''))).filter(Boolean).slice(0, 2);
  if (fromModel.length > 0) return fromModel;
  const span = years >= 1 ? `这${Math.round(years) >= 2 ? `${Math.round(years)}年` : '一年'}` : '近来';
  const before = new Map((npcsBefore ?? []).map((n) => [n.name.trim(), n]));
  const lines: string[] = [];
  for (const u of result.updates || []) {
    const name = (u.name || '').trim();
    if (!name) continue;
    const status = (u.status || '').trim().toLowerCase();
    const condition = (u.condition || '').trim();
    const realm = (u.realm || '').trim();
    const prevRealm = before.get(name)?.realm?.trim() || '';
    if (status === 'dead' || /陨落|身故|身亡|已故|死/.test(condition)) {
      lines.push(`${span}听说${name}已经陨落`);
    } else if (/伤|残|废/.test(condition)) {
      lines.push(`${span}听说${name}${condition}`);
    } else if (realm && realm !== prevRealm) {
      lines.push(`${span}听说${name}已是${realm}`);
    }
    if (lines.length >= 2) break;
  }
  return lines;
}

const MESSAGE_PAGE_SIZE = 20;

/** 正文字号四档：缺省或非法值按「标准」处理 */
const STORY_FONT_SIZE_CLASS: Record<'sm' | 'md' | 'lg' | 'xl', string> = {
  sm: 'text-[14px] leading-[1.75]',
  md: 'text-[16px] leading-[1.85]',
  lg: 'text-[18px] leading-[1.9]',
  xl: 'text-[20px] leading-[1.95]',
};

function storyFontSizeClass(size: ApiConfig['storyFontSize']): string {
  return STORY_FONT_SIZE_CLASS[size === 'sm' || size === 'lg' || size === 'xl' ? size : 'md'];
}

interface StoryMessageCardProps {
  msg: StoryMessage;
  playerName: string;
  showLatestActions: boolean;
  showTurnStats: boolean;
  storyTextClass: string;
  onUndo: () => void;
  onRegenerate: () => void;
  onOpenAdjust: () => void;
  onOpenEvents: () => void;
  onOpenNpcBook: () => void;
}

const UserActionCard = React.memo(function UserActionCard({ msg, playerName }: { msg: StoryMessage; playerName: string }) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-tr-sm px-3.5 py-2.5 bg-[var(--accent-gold-soft)] border border-[var(--accent-gold-border)] text-sm text-[var(--text-primary)] leading-relaxed">
        <div className="text-[10px] font-sans-ui text-[var(--accent-gold)] mb-0.5">
          {playerName} · 行动
        </div>
        {msg.content}
      </div>
    </div>
  );
});

/** 单条历史剧情卡片。用 memo 包裹，流式输出时不会拖着所有历史正文一起重绘。 */
const StoryMessageCard = React.memo(function StoryMessageCard({
  msg,
  playerName,
  showLatestActions,
  showTurnStats,
  storyTextClass,
  onUndo,
  onRegenerate,
  onOpenAdjust,
  onOpenEvents,
  onOpenNpcBook,
}: StoryMessageCardProps) {
  const [rawTailOpen, setRawTailOpen] = useState(false);
  const [recallOpen, setRecallOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  if (msg.role === 'user') {
    return <UserActionCard msg={msg} playerName={playerName} />;
  }
            return (
              <article className="space-y-2.5">
                {msg.highlightEvent && (() => {
                  const hm = HIGHLIGHT_META[msg.highlightEvent.type] ?? {
                    label: '天地异象',
                    seal: '异',
                    accentCls: 'border-[var(--accent-gold-border)] bg-gradient-to-r from-[var(--accent-gold-soft)] via-[var(--bg-surface)] to-[var(--bg-surface)]',
                    sealCls: 'border-[var(--accent-gold)] text-[var(--accent-gold)] bg-[var(--accent-gold-soft)]',
                  };
                  return (
                    <div
                      data-testid="highlight-event-card"
                      data-highlight-type={msg.highlightEvent.type}
                      className={`highlight-glow ancient-card rounded-[20px] px-3.5 py-2.5 flex items-start gap-2.5 border ${hm.accentCls}`}
                    >
                      <span
                        className={`shrink-0 w-7 h-7 rounded-[4px] border-[1.5px] flex items-center justify-center text-xs font-bold mt-0.5 shadow-xs ${hm.sealCls}`}
                        aria-hidden="true"
                      >
                        {hm.seal}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-sans-ui px-1.5 py-0.5 rounded bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold">
                            {hm.label}
                          </span>
                          <span className="text-sm font-bold text-[var(--text-primary)] tracking-wide">
                            {msg.highlightEvent.title}
                          </span>
                        </div>
                        {msg.highlightEvent.detail && (
                          <p className="text-xs font-sans-ui text-[var(--text-secondary)] mt-1 leading-relaxed">
                            {msg.highlightEvent.detail}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })()}

                <div className="scroll-card ancient-card rounded-2xl px-4 py-4 overflow-hidden">
                  <AncientCorners />
                  <StoryRichText
                    text={msg.content}
                    className={`relative z-10 ${storyTextClass} text-[var(--text-primary)] narrative-prose`}
                  />
                </div>

                {/* Delta pills */}
                {msg.deltas && msg.deltas.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 font-sans-ui">
                    {msg.deltas.map((d, i) => (
                      <span
                        key={i}
                        className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
                          d.tone === 'positive'
                            ? 'bg-[var(--accent-jade-soft)] border-[var(--accent-jade)]/40 text-[var(--accent-jade)]'
                            : d.tone === 'negative'
                              ? 'bg-[var(--accent-seal-soft)] border-[var(--accent-seal)]/40 text-[var(--accent-seal)]'
                              : d.tone === 'gold'
                                ? 'bg-[var(--accent-gold-soft)] border-[var(--accent-gold-border)] text-[var(--accent-gold)]'
                                : 'bg-[var(--bg-surface-2)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {d.label}
                      </span>
                    ))}
                  </div>
                )}

                {/* New world events pills */}
                {msg.addedEvents && msg.addedEvents.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 font-sans-ui">
                    {msg.addedEvents.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        data-testid="new-event-pill"
                        onClick={() => onOpenEvents()}
                        className="max-w-full truncate px-2 py-0.5 rounded-full text-[11px] font-medium border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] hover:brightness-110 transition"
                      >
                        新事件：{ev.title}
                      </button>
                    ))}
                  </div>
                )}

                {/* Parse warning fallback */}
                {msg.parseWarning && (
                  <div className="px-3 py-2 rounded-xl bg-[var(--accent-seal-soft)] border border-[var(--accent-seal)]/40 text-xs font-sans-ui text-[var(--accent-seal)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 min-w-0">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>本回合状态标签解析异常，正文已完整保留。</span>
                      </span>
                      {showLatestActions && (
                        <button
                          type="button"
                          onClick={onRegenerate}
                          className="shrink-0 px-2 py-1 rounded-lg bg-[var(--accent-seal)] text-white text-[11px] font-bold"
                        >
                          重生成
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid="raw-tail-toggle"
                        onClick={() => setRawTailOpen((v) => !v)}
                        className="px-2 py-1 rounded-lg border border-[var(--accent-seal)]/50 text-[11px] text-[var(--accent-seal)] hover:bg-[var(--accent-seal-soft)] transition"
                      >
                        {rawTailOpen ? '收起原始末尾文本' : '查看原始末尾文本'}
                      </button>
                    </div>
                    {rawTailOpen && (
                      <pre
                        data-testid="raw-tail-panel"
                        className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] px-2.5 py-2 text-[11px] leading-relaxed text-[var(--text-secondary)] font-mono"
                      >
                        {'【主回复末尾】\n' +
                          (msg.rawTail && msg.rawTail.trim()
                            ? msg.rawTail
                            : '（此回合为旧存档记录，未保存原始末尾文本。可点击「重新生成」后再次排查。）') +
                          (msg.repairDiag ? '\n\n【静默补抽诊断】\n' + msg.repairDiag : '')}
                      </pre>
                    )}
                  </div>
                )}

                {/* Empty narrative fallback */}
                {showLatestActions && !msg.parseWarning && isEmptyNarrative(msg.content) && (
                  <div
                    data-testid="empty-narrative-hint"
                    className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-xs font-sans-ui text-[var(--text-primary)]"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[var(--accent-gold)]" />
                      <span>本回合模型未返回有效剧情，可点击立即重生成。</span>
                    </span>
                    <button
                      type="button"
                      onClick={onRegenerate}
                      disabled={false}
                      className="shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-xs font-bold shadow-sm active:scale-95 transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      重新生成
                    </button>
                  </div>
                )}

                {/* Lightweight NPC Affinity / Encounter Pills */}
                {msg.npcChanges && msg.npcChanges.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 font-sans-ui">
                    {msg.npcChanges.map((ch, idx) => {
                      const pillCls =
                        ch.tone === 'negative'
                          ? 'border-[var(--accent-seal)]/45 bg-[var(--accent-seal-soft)] text-[var(--accent-seal)]'
                          : ch.tone === 'positive'
                            ? 'border-[var(--accent-jade)]/45 bg-[var(--accent-jade-soft)] text-[var(--accent-jade)]'
                            : 'border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]';
                      return (
                        <button
                          key={`${ch.name}-${idx}`}
                          type="button"
                          data-testid="npc-change-pill"
                          onClick={onOpenNpcBook}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-medium transition hover:opacity-90 ${pillCls}`}
                        >
                          <Users className="w-3 h-3 shrink-0" />
                          <span>{formatNpcChangePill(ch)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Fate dice seal pill (only when triggered and not 平顺) */}
                {msg.fateRoll && fateSealLabel(msg.fateRoll) && (
                  <FateSealPill roll={msg.fateRoll} />
                )}

                {/* Collapsible Memory Recall Insight Pill */}
                {msg.memoryRecall && (msg.memoryRecall.items.length > 0 || (msg.memoryRecall.excerptCount ?? 0) > 0) && (
                  <div className="font-sans-ui">
                    <button
                      type="button"
                      data-testid="memory-recall-pill"
                      onClick={(e) => {
                        const willExpand = !recallOpen;
                        const articleEl = e.currentTarget.closest('article');
                        setRecallOpen(willExpand);
                        if (willExpand && articleEl) {
                          requestAnimationFrame(() => {
                            requestAnimationFrame(() => {
                              const target =
                                articleEl.querySelector('[data-testid="turn-utility-bar"]') ??
                                articleEl.querySelector('[data-testid="memory-recall-panel"]');
                              if (target instanceof HTMLElement) {
                                target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                              }
                            });
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/90 text-[11px] text-[var(--text-secondary)] hover:border-[var(--accent-gold-border)] transition"
                    >
                      <Brain className="w-3 h-3 text-[var(--accent-gold)]" />
                      <span>
                        {msg.memoryRecall.pinnedCount > 0
                          ? `已注入 ${msg.memoryRecall.pinnedCount} 常驻 + ${msg.memoryRecall.recalledCount} 召回`
                          : `已召回 ${msg.memoryRecall.recalledCount} 条记忆`}
                        {(msg.memoryRecall.excerptCount ?? 0) > 0
                          ? ` + ${msg.memoryRecall.excerptCount} 段原文`
                          : ''}
                        {' · '}
                        {msg.memoryRecall.engine === 'vector' ? '向量语义' : '本地词法'}
                      </span>
                      {recallOpen ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>

                    {recallOpen && (
                      <div
                        data-testid="memory-recall-panel"
                        className="mt-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 space-y-1.5 text-[11px]"
                      >
                        {msg.memoryRecall.fallbackReason && (
                          <div className="text-[10px] text-[var(--accent-gold)]">
                            {msg.memoryRecall.fallbackReason}
                          </div>
                        )}
                        {(msg.memoryRecall.excerpts ?? []).map((ex) => (
                          <div key={'ex-' + ex.lifeNumber + '-' + ex.turnIndex} className="text-[var(--text-secondary)] break-words">
                            <span className="text-[var(--accent-gold)]">[第{ex.lifeNumber}世·第{ex.turnIndex}回合原文]</span>{' '}
                            {ex.excerpt}
                          </div>
                        ))}
                        {msg.memoryRecall.items.map((rm) => (
                          <div
                            key={rm.id}
                            className="flex items-center justify-between gap-2 text-[var(--text-secondary)]"
                          >
                            <span className="truncate">
                              <span className="text-[var(--accent-gold)]">
                                [第{rm.lifeNumber}世·{MEMORY_CATEGORY_META[rm.category]?.shortLabel ?? '记'}]
                              </span>{' '}
                              {rm.title}
                            </span>
                            <span className="shrink-0 text-[10px] text-[var(--text-muted)]">
                              {rm.pinned ? '常驻置顶' : `相关度 ${Math.round(rm.score * 100)}%`}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 每回合耗时与 Token 用量：默认折叠的小胶囊 */}
                {showTurnStats && msg.perfStats && (
                  <div className="font-sans-ui">
                    <button
                      type="button"
                      data-testid="turn-stats-pill"
                      onClick={() => setStatsOpen((v) => !v)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/80 text-[10px] text-[var(--text-muted)] hover:border-[var(--accent-gold-border)] transition"
                    >
                      <span>{formatTurnStatsPill(msg.perfStats)}</span>
                      {statsOpen ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </button>
                    {statsOpen && (
                      <div
                        data-testid="turn-stats-panel"
                        className="mt-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 space-y-1 text-[11px] leading-relaxed text-[var(--text-secondary)]"
                      >
                        <div className="break-words">{formatTurnStatsStages(msg.perfStats)}</div>
                        <div className="break-words">{formatTurnStatsTokens(msg.perfStats)}</div>
                        {msg.perfStats.model ? <div className="break-all">模型：{msg.perfStats.model}</div> : null}
                      </div>
                    )}
                  </div>
                )}

                {/* 江湖风声：大跨度时间流逝后，外界人物的后台变化 */}
                {msg.evolutionRumors && msg.evolutionRumors.length > 0 && (
                  <div
                    data-testid="evolution-rumors"
                    className="px-3 py-1.5 rounded-xl border border-dashed border-[var(--accent-gold-border)] bg-[var(--bg-surface-2)]/60 text-[11px] leading-relaxed font-sans-ui text-[var(--text-secondary)] break-words"
                  >
                    <span className="text-[var(--accent-gold)] font-semibold">风闻：</span>
                    {msg.evolutionRumors.slice(0, 2).join('；')}
                  </div>
                )}

                {/* Turn utility bar on latest assistant message */}
                {showLatestActions && (
                  <div
                    data-testid="turn-utility-bar"
                    className="flex items-center gap-2 pt-0.5 font-sans-ui text-[11px] text-[var(--text-muted)]"
                  >
                    <button
                      type="button"
                      onClick={onUndo}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] transition"
                    >
                      <Undo2 className="w-3.5 h-3.5" />
                      撤回本回合
                    </button>
                    <button
                      type="button"
                      onClick={onRegenerate}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-primary)] transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      重新生成
                    </button>
                    <button
                      type="button"
                      onClick={onOpenAdjust}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-[var(--bg-surface-2)] hover:text-[var(--accent-gold)] transition"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                      微调数值
                    </button>
                  </div>
                )}
              </article>
            );
}
);

export const GamePlay: React.FC<Props> = ({
  save,
  apiConfig,
  theme,
  achievementStore,
  codexStore,
  onAchievementsChange,
  onToggleTheme,
  onToggleAudio,
  onUpdateSave,
  onBackHome,
  onOpenSettings,
}) => {
  const [input, setInput] = useState('');
  const [pageTurnOverlay, setPageTurnOverlay] = useState<{
    fromLife: number;
    toLife: number;
    worldYear: number;
    chronicleText?: string;
  } | null>(null);
  const pageTurnTimerRef = useRef<number | null>(null);
  const [achievementToast, setAchievementToast] = useState<{
    key: number;
    items: AchievementDef[];
    totalPoints: number;
  } | null>(null);
  const achievementToastTimerRef = useRef<number | null>(null);
  const achievementStoreRef = useRef<AchievementStore>(achievementStore);
  achievementStoreRef.current = achievementStore;
  const [chronicleExpanded, setChronicleExpanded] = useState(
    () => (save.eraChronicles?.length ?? 0) > 0 && save.messages.length <= 2
  );
  const [streaming, setStreaming] = useState(false);
  // AI 天道裁判进行中（加载态显示「天道推演中…」）
  const [fateJudging, setFateJudging] = useState(false);
  const [streamDisplay, setStreamDisplay] = useState('');
  const [waitElapsedSec, setWaitElapsedSec] = useState<number | null>(null);
  const hasStreamDisplay = Boolean(streamDisplay);

  useEffect(() => {
    if (!streaming || hasStreamDisplay) {
      setWaitElapsedSec(null);
      return;
    }
    const startedAt = performance.now();
    setWaitElapsedSec(0);
    const timer = window.setInterval(() => {
      setWaitElapsedSec((performance.now() - startedAt) / 1000);
    }, 100);
    return () => window.clearInterval(timer);
  }, [streaming, hasStreamDisplay]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [memoryDrawerOpen, setMemoryDrawerOpen] = useState(false);
  const [eventsDrawerOpen, setEventsDrawerOpen] = useState(false);
  const [npcDrawerOpen, setNpcDrawerOpen] = useState(false);
  const [npcDrawerTab, setNpcDrawerTab] = useState<'protagonist' | 'npcs'>('npcs');
  const [portraits, setPortraits] = useState<Record<string, PortraitRecord>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [memoryRefreshToken, setMemoryRefreshToken] = useState(0);
  const [memoryNotice, setMemoryNotice] = useState<string | null>(null);
  const [choicesExpanded, setChoicesExpanded] = useState(true);
  // 长存档分页：默认只渲染最近 20 条，每次多展开 20 条
  const [earlierMessagesShown, setEarlierMessagesShown] = useState(0);
  // 待结算状态（save.pendingSettlement）与结算阁是否展开相互独立：死亡时不自动弹窗遮挡临终剧情
  const [settlementModalOpen, setSettlementModalOpen] = useState(false);
  const [posterInput, setPosterInput] = useState<LifePosterInput | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const reincarnatingRef = useRef(false);
  /** 已经成功转生过的那一世，防止确认完成后、界面刷新前再次点到同一世 */
  const reincarnatedLifeKeyRef = useRef<string | null>(null);
  /** 回合同步锁：在任何 await 之前置位，挡住手机连点造成的并发双请求 */
  const turnRunningRef = useRef(false);
  const [reincarnating, setReincarnating] = useState(false);
  /** 静默补抽进行中：正文已生成但状态标签缺失，正在轻量补抽 */
  const [stateSyncing, setStateSyncing] = useState(false);
  const saveIdRef = useRef(save.id);
  saveIdRef.current = save.id;
  const saveLatestRef = useRef(save);
  saveLatestRef.current = save;
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      if (achievementToastTimerRef.current !== null) {
        window.clearTimeout(achievementToastTimerRef.current);
      }
    };
  }, []);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const openingTriggeredForLife = useRef<string>('');

  const isRealApi = Boolean(apiConfig.apiKey.trim());
  const sfxEnabled = Boolean(apiConfig.audio?.sfxEnabled);
  const hapticsEnabled = apiConfig.audio?.hapticsEnabled !== false;
  const audioOn = Boolean(apiConfig.audio?.sfxEnabled || (apiConfig.audio?.ambient && apiConfig.audio.ambient !== 'off'));
  const s = save.state;
  const worldYear = resolveWorldYear(save);
  const eraChronicles = save.eraChronicles ?? [];
  const latestChronicle =
    eraChronicles.length > 0 ? eraChronicles[eraChronicles.length - 1] : null;

  const lastAssistantMsg = [...save.messages].reverse().find((m) => m.role === 'assistant');
  const activeChoices = lastAssistantMsg?.choices ?? [];
  const activeEventCount = countActiveEvents(save.worldEvents, save.state.lifeNumber);
  const npcCount = (save.npcs ?? []).length;

  const checkAndApplyAchievements = (
    targetSave: SaveSlot,
    portraitCountOverride?: number
  ): SaveSlot => {
    const portraitCount = portraitCountOverride ?? Object.keys(portraits).length;
    const res = evaluateAchievements({
      save: targetSave,
      portraitCount,
      store: achievementStoreRef.current,
    });
    if (res.newlyUnlocked.length === 0) return targetSave;

    achievementStoreRef.current = res.nextStore;
    onAchievementsChange(res.nextStore);
    audioEngine.playJadeChime(sfxEnabled);
    haptics.achievement(hapticsEnabled);

    if (achievementToastTimerRef.current !== null) {
      window.clearTimeout(achievementToastTimerRef.current);
    }
    setAchievementToast({
      key: Date.now(),
      items: res.newlyUnlocked,
      totalPoints: res.rewardPoints,
    });
    achievementToastTimerRef.current = window.setTimeout(() => {
      achievementToastTimerRef.current = null;
      setAchievementToast(null);
    }, 2550);

    return {
      ...targetSave,
      state: {
        ...targetSave.state,
        heritage: {
          ...targetSave.state.heritage,
          points: targetSave.state.heritage.points + res.rewardPoints,
        },
      },
      claimedAchievementIds: res.nextClaimedIds,
    };
  };

  useEffect(() => {
    let cancelled = false;
    void getPortraitsBySaveId(save.id).then((map) => {
      if (cancelled) return;
      setPortraits(map);
    });
    return () => {
      cancelled = true;
    };
  }, [save.id]);

  const handleSavePortrait = async (
    imageKey: string,
    data: Omit<PortraitRecord, 'imageKey' | 'saveId'>,
    npcId?: string
  ) => {
    const rec: PortraitRecord = { imageKey, saveId: save.id, ...data };
    await putPortrait(rec);
    const nextPortraits = { ...portraits, [imageKey]: rec };
    setPortraits(nextPortraits);
    const baseUpdated: SaveSlot = npcId
      ? {
          ...save,
          npcs: (save.npcs ?? []).map((n) => (n.id === npcId ? { ...n, imageKey, updatedAt: Date.now() } : n)),
          updatedAt: Date.now(),
        }
      : save;
    const afterAch = checkAndApplyAchievements(baseUpdated, Object.keys(nextPortraits).length);
    if (npcId || afterAch !== baseUpdated) {
      onUpdateSave(afterAch);
    }
  };

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [save.messages.length, streamDisplay, stateSyncing]);

  // Auto-generate opening narrative when a new life starts with empty messages
  useEffect(() => {
    const key = `${save.id}-${save.state.lifeNumber}`;
    if (
      save.messages.length === 0 &&
      !save.pendingSettlement &&
      !save.isEnded &&
      !streaming &&
      openingTriggeredForLife.current !== key
    ) {
      openingTriggeredForLife.current = key;
      void runTurn(
        save,
        save.state.lifeNumber === 1
          ? '【启卷入世】请严格依据我的第一世初始背景、境界与随身物，生成第一世开篇剧情，并让我在日常中自然觉醒《凡人百世书》。'
          : `【第 ${save.state.lifeNumber} 世重开】前世已逝数十年，请结合我本世新的资质、悟性、血脉、命格与跨世因果，生成全新一世的开篇剧情。${(() => {
            const directive = buildRebirthCustomizationDirective(save.state);
            return directive ? '\n' + directive : '';
          })()}`,
        true
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save.id, save.state.lifeNumber, save.messages.length]);

  const runTurn = async (
    baseSave: SaveSlot,
    actionText: string,
    isOpening: boolean
  ) => {
    if (turnRunningRef.current || streaming) return;
    turnRunningRef.current = true;
    try {
    setErrorMsg(null);
    setStreaming(true);
    setStreamDisplay('');
    const turnStartedAt = performance.now();

    const snapshotBefore = structuredClone(baseSave.state);
    const workingSave: SaveSlot = isOpening
      ? baseSave
      : {
          ...baseSave,
          messages: [
            ...baseSave.messages,
            {
              id: 'msg-u-' + Date.now(),
              role: 'user',
              content: actionText,
              timestamp: Date.now(),
            },
          ],
          updatedAt: Date.now(),
        };

    if (!isOpening) {
      onUpdateSave(workingSave);
    }

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // 1. Retrieve relevant memories (vector hybrid or silent lexical fallback)
      const graphCtx = {
        region: workingSave.state.identity.region,
        faction: workingSave.state.identity.faction,
        npcNames: (workingSave.npcs ?? []).map((n) => n.name).filter(Boolean),
        karmaTitles: (workingSave.state.karma ?? []).map((k) => k.title).filter(Boolean),
      };
      // 老存档首次加载：纯本地静默建图（幂等，不发任何请求）
      try {
        await ensureGraphMigrated(workingSave.id, graphCtx);
      } catch {
        // 建图失败不影响正常推演
      }
      const allMemories = await getMemoriesBySaveId(workingSave.id);
      let turnRelations: Awaited<ReturnType<typeof getRelationsBySaveId>> = [];
      try {
        turnRelations = await getRelationsBySaveId(workingSave.id);
      } catch {
        turnRelations = [];
      }
      const recentAssistant = [...workingSave.messages]
        .reverse()
        .find((m) => m.role === 'assistant');
      const previousTail = recentAssistant
        ? stripGameStateForDisplay(recentAssistant.content).replace(/\s+/g, ' ').trim().slice(-220)
        : '';
      const queryText = [actionText, workingSave.state.identity.region, previousTail]
        .filter(Boolean)
        .join(' ');

      const ragStartedAt = performance.now();
      const retrieval = await retrieveMemoriesForTurn({
        memories: allMemories,
        queryText,
        currentLifeNumber: workingSave.state.lifeNumber,
        apiConfig,
        relations: turnRelations,
        graphContext: graphCtx,
        turnRecall: {
          saveId: workingSave.id,
          lifeNumber: workingSave.state.lifeNumber,
          recentTurns: apiConfig.embedding?.recentTurns ?? 6,
          currentLifeTurnIds: workingSave.messages.filter((m) => m.role === 'assistant').map((m) => m.id),
        },
      });
      const ragMs = Math.round(performance.now() - ragStartedAt);

      if (retrieval.fallbackReason) {
        setMemoryNotice(retrieval.fallbackReason);
      } else {
        setMemoryNotice(null);
      }

      const recentTurns = apiConfig.embedding?.recentTurns ?? 6;

      // AI 天道裁判 + 本地真暗骰：开启时先由后台辅助模型判断是否需要掷骰并定难度（4.5 秒超时），
      // 再由本地真随机摇点；关闭、开局、未配置、超时或失败时跳过，直接进入主剧情
      let fateRoll: FateRollResult | null = null;
      let fateMs: number | undefined;
      const fateJudgeOn = !isOpening && isAiFateJudgeEnabled(apiConfig) && Boolean(apiConfig.apiKey.trim() || apiConfig.auxModel?.keySource === 'custom');
      if (fateJudgeOn) {
        setFateJudging(true);
        const fateStartedAt = performance.now();
        try {
          const recentContext = workingSave.messages
            .filter((m) => m.role === 'assistant')
            .slice(-2)
            .map((m) => m.content)
            .join('\n');
          fateRoll = await evaluateTurnFateDice({
            actionText,
            recentContext,
            state: workingSave.state,
            activeEvents: workingSave.worldEvents ?? [],
            npcs: workingSave.npcs ?? [],
            activeCalamity: workingSave.activeCalamity,
            apiConfig,
            signal: controller.signal,
          });
        } catch {
          fateRoll = null;
        } finally {
          fateMs = Math.round(performance.now() - fateStartedAt);
          setFateJudging(false);
        }
        if (controller.signal.aborted) {
          const abortErr = new Error('The operation was aborted.');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
      }

      // 主角明显更弱时，本回合必须有判定：裁判关闭或没给出结果时，由本地按境界差补上
      let pressure: PressureAssessment | null = null;
      if (!isOpening) {
        try {
          const pressureRecent = workingSave.messages
            .filter((m) => m.role === 'assistant')
            .slice(-2)
            .map((m) => m.content)
            .join('\n');
          const p = assessPressure({
            actionText,
            recentContext: pressureRecent,
            state: workingSave.state,
            npcs: workingSave.npcs ?? [],
            activeEvents: workingSave.worldEvents ?? [],
          });
          if (p.suppressed) {
            pressure = p;
            if (!fateRoll) {
              fateRoll = evaluateSuppressedWithoutJudge({
                actionText,
                recentContext: pressureRecent,
                state: workingSave.state,
                npcs: workingSave.npcs ?? [],
                activeEvents: workingSave.worldEvents ?? [],
              });
            }
          }
        } catch {
          pressure = null;
        }
      }

      let fullRaw = '';
      let llmStats: StreamCompletionStats | undefined;
      const llmStartedAt = performance.now();
      let rafId: number | null = null;
      let throttleTimer: number | null = null;
      let lastFlushAt = 0;
      const STREAM_RENDER_INTERVAL_MS = 40;

      const flushStreamDisplay = () => {
        lastFlushAt = performance.now();
        setStreamDisplay(stripGameStateForDisplay(fullRaw));
      };

      const cancelScheduledFlush = () => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
          rafId = null;
        }
        if (throttleTimer !== null) {
          window.clearTimeout(throttleTimer);
          throttleTimer = null;
        }
      };

      const onChunk = (soFar: string) => {
        fullRaw = soFar;
        const elapsed = performance.now() - lastFlushAt;
        if (lastFlushAt === 0 || elapsed >= STREAM_RENDER_INTERVAL_MS) {
          cancelScheduledFlush();
          flushStreamDisplay();
          return;
        }
        if (throttleTimer === null && rafId === null) {
          const waitMs = Math.max(0, STREAM_RENDER_INTERVAL_MS - elapsed);
          throttleTimer = window.setTimeout(() => {
            throttleTimer = null;
            rafId = window.requestAnimationFrame(() => {
              rafId = null;
              flushStreamDisplay();
            });
          }, waitMs);
        }
      };

      try {
        if (apiConfig.apiKey.trim()) {
          const sysPrompt = buildSystemPrompt(
            workingSave,
            {
              pinned: retrieval.pinned,
              recalled: retrieval.recalled,
              relationLines: retrieval.relationLines,
              excerpts: retrieval.excerpts,
            },
            apiConfig.narrativePerson,
            apiConfig.writingStyle,
            apiConfig.storyLength,
            {
              worldbookMode: apiConfig.worldbookMode,
              actionText,
              isOpening,
            },
            { fateRoll, backgroundEnhanceEnabled: isBackgroundEnhanceEnabled(apiConfig) }
          );
          const chatMsgs = appendFormatReminder(
            isOpening
              ? [{ role: 'user' as const, content: actionText }]
              : buildChatMessages(workingSave, recentTurns),
            apiConfig.narrativePerson,
            workingSave.state.identity.gender,
            apiConfig.writingStyle,
            shouldAppendThreeExitsReminder({
              events: workingSave.worldEvents,
              lifeNumber: workingSave.state.lifeNumber,
              karma: workingSave.state.karma,
              hp: workingSave.state.hp,
              maxHp: workingSave.state.maxHp,
              actionText: isOpening ? '' : actionText,
            }) ? THREE_EXITS_TAIL_REMINDER : '',
            apiConfig.storyLength
          );
          fullRaw = await streamCompletion(
            apiConfig,
            sysPrompt,
            chatMsgs,
            onChunk,
            controller.signal,
            (stats) => {
              llmStats = stats;
            }
          );
        } else {
          fullRaw = await streamMockCompletion(
            workingSave,
            actionText,
            isOpening,
            onChunk,
            controller.signal
          );
        }
      } finally {
        cancelScheduledFlush();
      }
      const llmWallMs = Math.round(performance.now() - llmStartedAt);
      if (fullRaw) {
        setStreamDisplay(stripGameStateForDisplay(fullRaw));
      }

      let parsed = parseGameResponse(fullRaw);
      // 主模型返回空正文（触发空正文兜底）：跳过静默补抽，不推进状态、不写记忆、不标红框
      const emptyNarrativeTurn =
        !fullRaw.trim() || isEmptyNarrative(stripGameStateForDisplay(fullRaw)) || isEmptyNarrative(parsed.narrative);

      // 状态标签漏写/严重残缺：真实大模型模式下发起一次轻量静默补抽
      let repairDiag: string | undefined;
      let repairMs: number | undefined;
      if (!emptyNarrativeTurn && parsed.parseWarning && !parsed.payload && apiConfig.apiKey.trim()) {
        const st = snapshotBefore;
        const summary = [
          '姓名：' + st.identity.name + '（' + st.identity.gender + '）',
          '第 ' + st.lifeNumber + ' 世',
          '境界：' + st.realm,
          '年龄：' + st.age + ' / 寿元 ' + st.maxAge,
          '气血：' + st.hp + ' / ' + st.maxHp,
          '地域：' + st.identity.region,
          '势力：' + st.identity.faction,
          '身份：' + st.identity.origin,
          '财物：' + st.wealth,
          '丹毒：' + st.pillToxicity,
          '功法与随身物：' + (st.skills.map((k) => k.name + '（' + k.category + '）').join('、') || '无'),
          '因果：' + (st.karma.map((k) => k.title ?? '').filter(Boolean).join('、') || '无'),
        ].join('\n');
        const narrativeForRepair = stripGameStateForDisplay(parsed.narrative || fullRaw).trim() || fullRaw.trim();
        setStreamDisplay(narrativeForRepair);
        setStateSyncing(true);
        const repairStartedAt = performance.now();
        let repairRaw = '';
        let retryNote = '';
        try {
          const repairRes = await requestStateRepairDetailed(
            apiConfig,
            summary,
            actionText,
            narrativeForRepair,
            controller.signal
          );
          repairRaw = repairRes.text;
          if (repairRes.retriedWithoutJsonMode) retryNote = '（接口首次返回 HTTP 400，已去掉 response_format 重试）';
          const repaired = parseRepairResponse(repairRaw);
          if (!repaired.parseWarning && repaired.payload) {
            const rp = repaired.payload as Record<string, unknown>;
            if (rp.triggerReincarnation === undefined && (rp.trigger_reincarnation === true || rp.trigger_reincarnation === 'true')) {
              rp.triggerReincarnation = true;
            }
            parsed = { narrative: parsed.narrative, payload: repaired.payload, parseWarning: false };
          } else {
            repairDiag =
              '失败原因：补抽已返回内容，但无法解析出合法的状态 JSON' + retryNote + '\n' +
              '补抽返回片段：' + (repairRaw.trim() ? repairRaw.trim().slice(0, 600) : '（空）');
          }
        } catch (repairErr) {
          if ((repairErr as Error)?.name === 'AbortError') throw repairErr;
          // 补抽失败：沿用原解析异常结果，降级显示红框
          repairDiag = '失败原因：' + (repairErr instanceof Error ? repairErr.message : String(repairErr));
        } finally {
          repairMs = Math.round(performance.now() - repairStartedAt);
          setStateSyncing(false);
        }
        // 补抽期间切档或离开页面：不写入存档
        if (!mountedRef.current || saveIdRef.current !== workingSave.id) return;
      }

      if (emptyNarrativeTurn) {
        parsed = {
          narrative: isEmptyNarrative(parsed.narrative) ? parsed.narrative.trim() || '（天机晦暗，未得回应。）' : '（天机晦暗，未得回应。）',
          payload: null,
          parseWarning: false,
        };
      }

      const blockCrushFrontalHpLoss =
        fateRoll?.kind === 'realm_crush' &&
        shouldBlockCrushHpLoss({
          actionText,
          narrative: parsed.narrative,
          notes: parsed.payload?.notes,
        });
      const appliedRaw = applyGameStatePayload(snapshotBefore, parsed.payload, {
        worldEvents: workingSave.worldEvents,
        blockCrushFrontalHpLoss,
      });
      const applied = isOpening
        ? {
            ...appliedRaw,
            nextState: preserveInheritedRealmOnOpening(snapshotBefore, appliedRaw.nextState),
          }
        : appliedRaw;

      const aiMessageId = 'msg-a-' + Date.now();
      // 随机事件板：应用本回合 event_updates（新增绑定本回合 ID，便于撤回回滚）
      const eventResult = applyEventUpdates(
        workingSave.worldEvents,
        parsed.payload?.event_updates ?? parsed.payload?.eventUpdates,
        {
          turnId: aiMessageId,
          lifeNumber: applied.nextState.lifeNumber,
          location: applied.nextState.identity.region,
          isOpening,
          skipAging: emptyNarrativeTurn,
        }
      );

      // 前端轻量兜底：本回合新写入的高危因果若漏进事件板，自动补一条 danger 险情
      const karmaFallback = fallbackDangerFromNewKarma(
        eventResult.events,
        eventResult.added,
        snapshotBefore.karma,
        applied.nextState.karma,
        {
          turnId: aiMessageId,
          lifeNumber: applied.nextState.lifeNumber,
          location: applied.nextState.identity.region,
          skip: emptyNarrativeTurn || !parsed.payload,
        }
      );
      if (karmaFallback) {
        eventResult.events = [...eventResult.events, karmaFallback];
        eventResult.added = [...eventResult.added, karmaFallback];
      }

      // 主角明显更弱，却被写成代价很小的脱身或得手：追杀、搜捕等危险事件不在本回合结案，并补上相称的气血代价
      if (pressure && !emptyNarrativeTurn && parsed.payload) {
        const failed =
          isSuppressedRoll(fateRoll) &&
          (fateRoll?.outcome === '失手' || fateRoll?.outcome === '大失败' || fateRoll?.outcome === '小挫折');
        const minRatio = failed ? 0.25 : 0.15;
        const lost = Math.max(0, snapshotBefore.hp - applied.nextState.hp);
        const cheap = applied.nextState.hp > 0 && lost < Math.round((applied.nextState.maxHp || snapshotBefore.maxHp) * minRatio);
        const captured = /被擒|擒下|擒住|活捉|束手就擒|生擒/.test(parsed.narrative || '');
        if (cheap && !captured) {
          const kept = keepPursuitOpenAfterCheapEscape(
            workingSave.worldEvents,
            eventResult.events,
            aiMessageId,
            applied.nextState.lifeNumber
          );
          eventResult.events = kept.events;
          if (kept.reopened.length) {
            const reopenedIds = new Set(kept.reopened);
            eventResult.resolved = eventResult.resolved.filter((e) => !reopenedIds.has(e.title));
          }
          applySuppressedCheapCost(snapshotBefore, applied.nextState, applied.deltas, minRatio);
        }
      }

      // 人物志：应用本回合 npc_updates（支持新增、好感增减与撤回回滚）
      const latestBeforeSettle = saveLatestRef.current;
      const npcBase =
        latestBeforeSettle &&
        latestBeforeSettle.id === workingSave.id &&
        latestBeforeSettle.messages.length === workingSave.messages.length
          ? latestBeforeSettle.npcs
          : workingSave.npcs;
      const npcUpdatesRaw = parsed.payload?.npc_updates ?? parsed.payload?.npcUpdates;
      const npcResult = applyNpcUpdates(
        npcBase,
        npcUpdatesRaw,
        {
          turnId: aiMessageId,
          lifeNumber: applied.nextState.lifeNumber,
          skip: emptyNarrativeTurn || !parsed.payload,
          narrative: parsed.narrative || '',
          protagonistName: snapshotBefore.identity?.name,
        }
      );

      const prevWorldYear = resolveWorldYear(workingSave);
      const ageGain = Math.max(0, applied.nextState.age - snapshotBefore.age);
      const nextWorldYear = prevWorldYear + ageGain;

      const aiMessage: StoryMessage = {
        id: aiMessageId,
        role: 'assistant',
        content: parsed.narrative,
        timestamp: Date.now(),
        stateSnapshotBefore: snapshotBefore,
        claimedAchievementIdsBefore: [...(workingSave.claimedAchievementIds ?? [])],
        worldYearBefore: prevWorldYear,
        calamitySnapshotBefore: captureCalamitySnapshot(workingSave),
        deltas: applied.deltas,
        highlightEvent: parsed.payload?.highlightEvent ?? null,
        choices:
          Array.isArray(parsed.payload?.choices) && parsed.payload.choices.length > 0
            ? parsed.payload.choices.slice(0, 4)
            : [],
        parseWarning: parsed.parseWarning,
        rawTail: parsed.parseWarning ? parsed.rawTail : undefined,
        repairDiag: parsed.parseWarning && repairDiag ? repairDiag : undefined,
        rawAction: actionText,
        memoryRecall: retrieval.snapshot,
        ...(fateRoll ? { fateRoll } : {}),
        perfStats: ((): TurnPerformanceStats => {
          const stats: TurnPerformanceStats = {
            totalMs: Math.round(performance.now() - turnStartedAt),
            ragMs,
            llmMs: llmStats?.llmMs ?? llmWallMs,
            usageSource: llmStats?.usageSource ?? 'estimated',
          };
          if (fateMs !== undefined) stats.fateMs = fateMs;
          if (llmStats?.ttftMs !== undefined) stats.ttftMs = llmStats.ttftMs;
          if (repairMs !== undefined) stats.repairMs = repairMs;
          if (llmStats?.promptTokens !== undefined) stats.promptTokens = llmStats.promptTokens;
          if (llmStats?.completionTokens !== undefined) stats.completionTokens = llmStats.completionTokens;
          if (llmStats?.cachedTokens !== undefined) stats.cachedTokens = llmStats.cachedTokens;
          const modelName = llmStats?.model ?? apiConfig.model?.trim();
          if (modelName) stats.model = modelName;
          return stats;
        })(),
        addedEvents:
          eventResult.added.length > 0
            ? eventResult.added.map((e) => ({ id: e.id, title: e.title, category: e.category, risk: e.risk }))
            : undefined,
        npcChanges: npcResult.changes.length > 0 ? npcResult.changes : undefined,
      };

      // Persist AI-extracted memory_updates to IndexedDB & vectorize asynchronously
      const rawMemUpdates =
        parsed.payload?.memory_updates ?? parsed.payload?.memoryUpdates ?? [];
      let persistedMemories: Awaited<ReturnType<typeof upsertMemoryUpdates>> = [];
      if (Array.isArray(rawMemUpdates) && rawMemUpdates.length > 0) {
        const persisted = await upsertMemoryUpdates(
          workingSave.id,
          applied.nextState.lifeNumber,
          rawMemUpdates,
          aiMessageId,
          graphCtx
        );
        persistedMemories = persisted;
        setMemoryRefreshToken((n) => n + 1);
        if (hasUsableEmbeddingConfig(apiConfig) && persisted.length > 0) {
          void embedMemoryItemsInBackground(apiConfig, persisted).then(() => {
            setMemoryRefreshToken((n) => n + 1);
          });
        }
      }

      const grownLandmarks = discoverLandmarksFromTurn(workingSave, {
        turnId: aiMessageId,
        regionText: applied.nextState.identity.region,
        locationMemories: persistedMemories.filter((m) => m.category === 'location'),
        newEvents: eventResult.added,
        lifeNumber: applied.nextState.lifeNumber,
      });

      const updatedSaveBase: SaveSlot = {
        ...workingSave,
        dynamicLandmarks: grownLandmarks,
        state: applied.nextState,
        worldYear: nextWorldYear,
        messages: [...workingSave.messages, aiMessage],
        worldEvents: eventResult.events,
        npcs:
          ageGain > 0
            ? ageLivingNpcs(
                npcResult.npcs,
                ageGain,
                aiMessageId,
                (() => {
                  // 本回合才第一次得到年龄的 NPC（含新登场），模型给的是当前岁数，不再叠加本回合年数
                  const hadAge = new Set(
                    (Array.isArray(npcBase) ? npcBase : [])
                      .filter((n) => typeof n.age === 'number')
                      .map((n) => n.id)
                  );
                  const explicit = collectNpcIdsWithExplicitAge(npcResult.npcs, npcUpdatesRaw);
                  return new Set([...explicit].filter((id) => !hadAge.has(id)));
                })()
              )
            : npcResult.npcs,
        pendingSettlement: applied.triggeredReincarnation ? applied.settlement : null,
        isEnded: applied.ascended ? true : workingSave.isEnded,
        endReason: applied.ascended ? 'ascended' : workingSave.endReason,
        updatedAt: Date.now(),
      };
      // 纪元大劫：回合结算后本地推进阶段（不调用模型）；致死回合不推进
      if (!applied.triggeredReincarnation && !updatedSaveBase.pendingSettlement) {
        const advanced = advanceCalamityAfterTurn(updatedSaveBase, apiConfig, aiMessageId);
        if (advanced !== updatedSaveBase) {
          updatedSaveBase.activeCalamity = advanced.activeCalamity;
          updatedSaveBase.lastCalamityEndYear = advanced.lastCalamityEndYear;
          updatedSaveBase.calamityHistory = advanced.calamityHistory;
          updatedSaveBase.dynamicLandmarks = advanced.dynamicLandmarks;
          updatedSaveBase.mapRegionOverrides = advanced.mapRegionOverrides;
        }
      }
      updatedSaveBase.compressedMemory = compressOldMessages(updatedSaveBase, 14);
      const hasBreakthrough = applied.deltas.some((d) => d.label.startsWith('破境：'));
      const hpDeltaActual = applied.nextState.hp - workingSave.state.hp;
      const updatedSave = checkAndApplyAchievements(updatedSaveBase);
      if (hasBreakthrough) {
        haptics.breakthrough(hapticsEnabled);
        if (updatedSave === updatedSaveBase) {
          audioEngine.playJadeChime(sfxEnabled);
        }
      } else if (hpDeltaActual <= -15) {
        haptics.heavyDamage(hapticsEnabled);
      }
      onUpdateSave(updatedSave);
      saveLatestRef.current = updatedSave;
      scheduleBackgroundEnhancements({
        settled: updatedSave,
        turnId: aiMessageId,
        actionText: isOpening ? '' : actionText,
        narrative: parsed.narrative || '',
        newMemories: persistedMemories,
        died: Boolean(applied.triggeredReincarnation) || Boolean(updatedSave.pendingSettlement),
      });
      storeTurnExcerptInBackground(
        updatedSave,
        aiMessageId,
        isOpening ? '' : actionText,
        parsed.narrative || ''
      );
      // 大跨度时间流逝：后台静默推演在世 NPC，不阻塞本回合正文阅读。
      const yearsPassed = ageGain;
      if (
        !applied.triggeredReincarnation &&
        !updatedSave.isEnded &&
        shouldEvolveLivingNpcs(yearsPassed, updatedSave.npcs)
      ) {
        const evoTurnId = aiMessageId;
        const evoSaveId = updatedSave.id;
        const evoLife = updatedSave.state.lifeNumber;
        const evoYear = nextWorldYear;
        void evolveLivingNpcsOnTimeSkip({
          apiConfig,
          ageDelta: yearsPassed,
          worldYear: evoYear,
          npcs: updatedSave.npcs,
        })
          .then(async (result) => {
            if (!result) return;
            if (!mountedRef.current || saveIdRef.current !== evoSaveId) return;
            const latest = saveLatestRef.current;
            if (!latest || latest.id !== evoSaveId) return;
            const turnIndex = latest.messages.findIndex((m) => m.id === evoTurnId);
            if (turnIndex < 0) return;
            if (latest.messages.slice(turnIndex + 1).some((m) => m.role === 'assistant')) return;
            if (latest.state.lifeNumber !== evoLife || latest.isEnded) return;
            const rumorLines = buildEvolutionRumorLines(result, latest.npcs, yearsPassed);
            const nextNpcs =
              result.updates.length > 0
                ? applyLivingNpcEvolution(latest.npcs, result.updates, {
                    turnId: evoTurnId,
                    lifeNumber: evoLife,
                  })
                : latest.npcs;
            if (result.updates.length > 0 || rumorLines.length > 0) {
              onUpdateSave({
                ...latest,
                npcs: nextNpcs,
                messages:
                  rumorLines.length > 0
                    ? latest.messages.map((m) =>
                        m.id === evoTurnId ? { ...m, evolutionRumors: rumorLines } : m
                      )
                    : latest.messages,
                updatedAt: Date.now(),
              });
            }
            if (result.rumors.length === 0) return;
            try {
              const written = await upsertMemoryUpdates(
                evoSaveId,
                evoLife,
                result.rumors.map((text, i) => ({
                  action: 'add' as const,
                  category: 'event',
                  title: `江湖传闻·${evoTurnId}·${i + 1}`,
                  content: text,
                  visibility: 'public',
                  importance: 2,
                })),
                evoTurnId
              );
              const after = saveLatestRef.current;
              const turnStillThere = Boolean(after && after.id === evoSaveId && after.messages.some((m) => m.id === evoTurnId));
              if (!turnStillThere) {
                for (const item of written) {
                  if (item.sourceTurnId === evoTurnId && item.title.startsWith('江湖传闻·')) {
                    await deleteMemory(item.id);
                  }
                }
                return;
              }
              setMemoryRefreshToken((n) => n + 1);
            } catch {
              // 传闻写入失败不影响正文
            }
          })
          .catch(() => {
            // 超时或失败静默跳过
          });
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setErrorMsg('已中断本回合推演。');
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        setErrorMsg(`推演失败：${msg}`);
      }
    } finally {
      setStreaming(false);
      setStreamDisplay('');
      abortRef.current = null;
    }
    } finally {
      turnRunningRef.current = false;
    }
  };

  const handleSend = (text?: string) => {
    const content = (text ?? input).trim();
    if (!content || streaming || save.pendingSettlement || save.isEnded) return;
    setInput('');
    void runTurn(save, content, false);
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  // 撤回 / 重新生成会清除待结算状态，同步收起结算阁
  useEffect(() => {
    if (!save.pendingSettlement) setSettlementModalOpen(false);
  }, [save.pendingSettlement]);

  // 安卓返回键优先关闭当前抽屉/结算阁弹窗
  useEffect(() => {
    if (!settlementModalOpen && !npcDrawerOpen && !memoryDrawerOpen && !eventsDrawerOpen && !drawerOpen) {
      return;
    }
    return registerBackHandler(() => {
      if (settlementModalOpen) {
        setSettlementModalOpen(false);
        return true;
      }
      if (npcDrawerOpen) {
        setNpcDrawerOpen(false);
        return true;
      }
      if (memoryDrawerOpen) {
        setMemoryDrawerOpen(false);
        return true;
      }
      if (eventsDrawerOpen) {
        setEventsDrawerOpen(false);
        return true;
      }
      if (drawerOpen) {
        setDrawerOpen(false);
        return true;
      }
      return false;
    });
  }, [settlementModalOpen, npcDrawerOpen, memoryDrawerOpen, eventsDrawerOpen, drawerOpen]);

  /** 后台任务写回前的竞态检查：仍是同一存档、同一世，且触发它的回合没有被撤回或重新生成 */
  const backgroundTurnStillValid = (saveId: string, lifeNumber: number, turnId: string): boolean => {
    if (!mountedRef.current || saveIdRef.current !== saveId) return false;
    const latest = saveLatestRef.current;
    if (!latest || latest.id !== saveId) return false;
    if (latest.state.lifeNumber !== lifeNumber) return false;
    return latest.messages.some((m) => m.id === turnId);
  };

  const commitBackgroundSave = (next: SaveSlot) => {
    saveLatestRef.current = next;
    onUpdateSave(next);
  };

  /**
   * 回合结算完成后，在后台异步执行：江湖暗线导演、语义关系抽取、记忆整理、早年剧情精炼。
   * 全部不 await，不阻塞正文；失败或超时静默放弃，保留本地结果。
   */
  const scheduleBackgroundEnhancements = (args: {
    settled: SaveSlot;
    turnId: string;
    actionText: string;
    narrative: string;
    newMemories: Awaited<ReturnType<typeof upsertMemoryUpdates>>;
    died: boolean;
  }) => {
    const { settled, turnId } = args;
    const saveId = settled.id;
    const life = settled.state.lifeNumber;
    const valid = () => backgroundTurnStillValid(saveId, life, turnId);
    const enhanceOn = isBackgroundEnhanceEnabled(apiConfig);

    if (args.died) {
      void ensureLifeEpitaph(life);
    }
    scheduleCalamityBrew(settled, turnId);
    if (!enhanceOn) return;

    if (
      !args.died &&
      shouldRunHiddenDirector({
        save: settled,
        apiConfig,
        actionText: args.actionText,
        narrative: args.narrative,
      })
    ) {
      void runHiddenDirectorInBackground({ save: settled, apiConfig })
        .then((result) => {
          if (!result || !valid()) return;
          const latest = saveLatestRef.current;
          if (!latest || latest.pendingSettlement || latest.isEnded) return;
          const threads = applyHiddenDirectorResult(latest.hiddenThreads, result, { turnId, lifeNumber: life });
          commitBackgroundSave({
            ...latest,
            hiddenThreads: threads,
            lastDirectorTurnCount: countLifeTurns(latest),
            updatedAt: Date.now(),
          });
        })
        .catch(() => {
          // 静默回退
        });
    }

    if (args.newMemories.length > 0) {
      void extractSemanticEdgesInBackground({
        apiConfig,
        saveId,
        lifeNumber: life,
        turnId,
        memories: args.newMemories,
        stillValid: valid,
      })
        .then((edges) => {
          if (edges.length > 0) setMemoryRefreshToken((n) => n + 1);
        })
        .catch(() => {
          // 本地建边已兜底
        });
    }

    void shouldAutoConsolidate(saveId, life)
      .then((yes) => {
        if (!yes || !valid()) return;
        return consolidateMemoriesInBackground({
          apiConfig,
          saveId,
          lifeNumber: life,
          sourceTurnId: turnId,
          stillValid: valid,
        }).then((res) => {
          if (res.superseded > 0 || res.edgesAdded > 0) setMemoryRefreshToken((n) => n + 1);
        });
      })
      .catch(() => {
        // 静默
      });

    if (shouldSummarizeMidTerm(settled, shortWindowTurns(apiConfig))) {
      void runMidTermSummary(settled, false);
    } else if (shouldArchiveMidTerm(settled)) {
      void runLongTermArchive(settled);
    }
  };

  const calamityInFlightRef = useRef<Set<string>>(new Set());

  /**
   * 回合结算后在后台酝酿纪元大劫：满足岁月条件时才调用一次辅助模型，不阻塞正文。
   * 写回前检查同一存档、同一世、触发回合仍在，且仍没有进行中的大劫。
   */
  const scheduleCalamityBrew = (settled: SaveSlot, turnId: string) => {
    if (!shouldBrewCalamity(settled, apiConfig)) return;
    const saveId = settled.id;
    const life = settled.state.lifeNumber;
    const key = saveId + ':' + life;
    if (calamityInFlightRef.current.has(key)) return;
    calamityInFlightRef.current.add(key);
    void generateCalamityInBackground({ save: settled, apiConfig, turnId })
      .then((cal) => {
        if (!backgroundTurnStillValid(saveId, life, turnId)) return;
        const latest = saveLatestRef.current;
        if (!latest || latest.id !== saveId || latest.pendingSettlement || latest.isEnded) return;
        if (!isWorldCalamityEnabled(apiConfig)) return;
        if (latest.activeCalamity) return;
        if (!shouldBrewCalamity(latest, apiConfig)) return;
        const next = attachGeneratedCalamity(latest, cal, turnId);
        if (next) commitBackgroundSave(next);
      })
      .catch(() => {
        // 静默：下次满足条件时再酝酿
      })
      .finally(() => {
        calamityInFlightRef.current.delete(key);
      });
  };

  const midTermInFlightRef = useRef<Set<string>>(new Set());
  const archiveInFlightRef = useRef<Set<string>>(new Set());

  /** 后台把刚滚出短期窗口的旧回合压成中期摘要；不阻塞正文，失败静默 */
  const runMidTermSummary = async (source: SaveSlot, manual: boolean): Promise<boolean> => {
    const saveId = source.id;
    const life = source.state.lifeNumber;
    const key = saveId + ':' + life;
    if (midTermInFlightRef.current.has(key)) return false;
    midTermInFlightRef.current.add(key);
    try {
      const res = await summarizeMidTermWithAI({ save: source, apiConfig, manual });
      if (!res) return false;
      if (!mountedRef.current || saveIdRef.current !== saveId) return false;
      const latest = saveLatestRef.current;
      if (!latest || latest.id !== saveId) return false;
      const windowTurns = shortWindowTurns(apiConfig);
      if (!midTermResultStillApplicable(latest, res, windowTurns)) return false;
      const next: SaveSlot = {
        ...latest,
        midTermRecaps: appendMidTermRecap(latest, res.entry),
        updatedAt: Date.now(),
      };
      commitBackgroundSave(next);
      if (shouldArchiveMidTerm(next)) void runLongTermArchive(next);
      return true;
    } catch {
      return false;
    } finally {
      midTermInFlightRef.current.delete(key);
    }
  };

  /** 中期摘要满 15 条时，后台把最早 10 条并入长期前情；失败则保留中期摘要 */
  const runLongTermArchive = async (source: SaveSlot): Promise<void> => {
    const saveId = source.id;
    const life = source.state.lifeNumber;
    const key = saveId + ':' + life;
    if (archiveInFlightRef.current.has(key)) return;
    archiveInFlightRef.current.add(key);
    try {
      const res = await archiveMidTermRecapsWithAI({ save: source, apiConfig });
      if (!res) return;
      if (!mountedRef.current || saveIdRef.current !== saveId) return;
      const latest = saveLatestRef.current;
      if (!latest || latest.id !== saveId) return;
      const patch = applyLongTermArchive(latest, res);
      if (!patch) return;
      commitBackgroundSave({ ...latest, ...patch, updatedAt: Date.now() });
    } catch {
      // 保留中期摘要
    } finally {
      archiveInFlightRef.current.delete(key);
    }
  };

  /** 回合结算后后台保存本回合原文切片并向量化；失败保留文本，供词法兜底 */
  const storeTurnExcerptInBackground = (settled: SaveSlot, turnId: string, actionText: string, narrative: string) => {
    const saveId = settled.id;
    const life = settled.state.lifeNumber;
    const pairs = lifeTurnPairs(settled.messages);
    const found = pairs.find((p) => p.turnId === turnId);
    if (!found) return;
    const excerpt = (narrative ? narrative : found.narrative).trim();
    const cleaned = excerpt.replace(/\s+/g, ' ').trim().slice(0, 900);
    if (!cleaned) return;
    void (async () => {
      try {
        if (!backgroundTurnStillValid(saveId, life, turnId)) return;
        const stored = await putTurnVector({
          id: makeTurnVectorId(saveId, turnId),
          saveId,
          turnId,
          lifeNumber: life,
          turnIndex: found.turnIndex,
          action: (actionText || found.action || '').slice(0, 120),
          excerpt: cleaned,
          embedding: null,
          embeddingModel: null,
          createdAt: Date.now(),
        });
        if (!stored || !hasUsableEmbeddingConfig(apiConfig)) return;
        const vec = await fetchEmbeddingVector(apiConfig, cleaned, 15000);
        if (!backgroundTurnStillValid(saveId, life, turnId)) return;
        await updateTurnVectorEmbedding(saveId, turnId, vec, resolveEmbeddingCredentials(apiConfig).model.trim());
      } catch {
        // 保留文本，检索时走词法
      }
    })();
  };

  const settlementJudgeInFlightRef = useRef<Set<string>>(new Set());
  const [settlementJudging, setSettlementJudging] = useState(false);
  /** 仅手动重新核定失败时显示；自动核算失败保持静默 */
  const [settlementJudgeFailure, setSettlementJudgeFailure] = useState<string | null>(null);
  /** 结算世代：待结算被撤回、重新生成或转生清掉时加一，迟到的核算结果据此作废 */
  const settlementEpochRef = useRef(0);
  const hadPendingSettlementRef = useRef(Boolean(save.pendingSettlement));
  useEffect(() => {
    const has = Boolean(save.pendingSettlement);
    if (hadPendingSettlementRef.current && !has) settlementEpochRef.current += 1;
    hadPendingSettlementRef.current = has;
  }, [save.pendingSettlement]);

  /**
   * 一世进入待结算后，后台请「天道结算官」核算一次功过明细。
   * 不阻塞结算阁；失败或超时沿用原结算，并记下已尝试，同一世不再反复调用。
   */
  const ensureSettlementJudged = async (manual = false): Promise<void> => {
    const start = saveLatestRef.current;
    if (!start || !start.pendingSettlement) return;
    const base = start.pendingSettlement;
    // 自动核算在已经核定成功后不再调用；玩家手动点「重新核定」时，即使已经核定过也继续
    if (!manual && base.judgedByAi === true) return;
    // 自动核算仍是每世只触发一次；手动重试可以在已经尝试过、但尚未核定成功时再请一次
    if (!manual && base.judgeAttempted === true) return;
    if (!isSettlementJudgeAvailable(apiConfig)) {
      if (manual && mountedRef.current) setSettlementJudgeFailure('未配置辅助模型');
      return;
    }
    const saveId = start.id;
    const lifeNumber = start.state.lifeNumber;
    const key = saveId + ':' + lifeNumber + ':' + settlementEpochRef.current;
    if (settlementJudgeInFlightRef.current.has(key)) return;
    settlementJudgeInFlightRef.current.add(key);
    const epoch = settlementEpochRef.current;
    if (manual) setSettlementJudgeFailure(null);

    const stillSameSettlement = (latest: SaveSlot | null | undefined): boolean => {
      if (!mountedRef.current || saveIdRef.current !== saveId) return false;
      if (!latest || latest.id !== saveId) return false;
      if (latest.state.lifeNumber !== lifeNumber) return false;
      if (!latest.pendingSettlement) return false;
      if (settlementEpochRef.current !== epoch) return false;
      return true;
    };

    // 先记下已尝试，刷新或重进也不会对同一世再消耗一次
    commitBackgroundSave({
      ...start,
      pendingSettlement: { ...base, judgeAttempted: true },
      updatedAt: Date.now(),
    });
    setSettlementJudging(true);
    try {
      let memories: Awaited<ReturnType<typeof getMemoriesBySaveId>> = [];
      try {
        memories = await getMemoriesBySaveId(saveId);
      } catch {
        memories = [];
      }
      const outcome = await judgeLifeSettlementWithAI({
        save: start,
        memories,
        baseSettlement: base,
        apiConfig,
      });
      const judged = outcome.settlement;
      const latest = saveLatestRef.current;
      if (!stillSameSettlement(latest) || !latest?.pendingSettlement) return;
      // 自动核算：若等待期间已经核定成功，丢弃这次结果，避免覆盖。
      // 手动重新核定：成功后用新结果整份替换旧结算，点数按新明细重算，不会叠加上去。
      if (!manual && latest.pendingSettlement.judgedByAi === true) return;
      if (!judged) {
        if (manual && mountedRef.current) {
          setSettlementJudgeFailure(outcome.failureReason || '返回格式异常');
        }
        return;
      }
      if (mountedRef.current) setSettlementJudgeFailure(null);
      commitBackgroundSave({
        ...latest,
        pendingSettlement: { ...judged, judgeAttempted: true, judgedByAi: true },
        updatedAt: Date.now(),
      });
    } catch {
      // 自动核算失败保持静默；手动重试才提示原因
      if (manual && mountedRef.current) setSettlementJudgeFailure('返回格式异常');
    } finally {
      settlementJudgeInFlightRef.current.delete(key);
      if (mountedRef.current) setSettlementJudging(false);
    }
  };

  /** 结算阁手动重试：只由玩家点击触发，不改变刷新后不自动重跑的规则 */
  const retrySettlementJudge = (): void => {
    void ensureSettlementJudged(true);
  };

  useEffect(() => {
    if (!save.pendingSettlement) {
      setSettlementJudging(false);
      setSettlementJudgeFailure(null);
      return;
    }
    void ensureSettlementJudged();
    // 只在进入待结算或切换存档/世数时触发；函数内部自行判断是否已核算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save.id, save.state.lifeNumber, Boolean(save.pendingSettlement)]);

  const epitaphInFlightRef = useRef<Set<string>>(new Set());

  /**
   * 一世终局判词与野史：该世尚未生成时后台调用一次并写回。
   * 已转生则写回对应前世记录；尚未转生则暂存在 pendingLifeEpitaph，转生时写入前世记录。
   */
  const ensureLifeEpitaph = async (lifeNumber: number): Promise<void> => {
    const start = saveLatestRef.current;
    if (!start) return;
    const saveId = start.id;
    const key = `${saveId}:${lifeNumber}`;
    const recorded = (start.pastLives ?? []).find((pl) => pl.lifeNumber === lifeNumber);
    if (recorded?.epitaphPoem) return;
    if (!recorded && start.pendingLifeEpitaph?.lifeNumber === lifeNumber && start.pendingLifeEpitaph.epitaphPoem) return;
    if (epitaphInFlightRef.current.has(key)) return;
    if (!apiConfig.apiKey.trim() && apiConfig.auxModel?.keySource !== 'custom') return;
    epitaphInFlightRef.current.add(key);
    try {
      let memories: Awaited<ReturnType<typeof getMemoriesBySaveId>> = [];
      try {
        memories = await getMemoriesBySaveId(saveId);
      } catch {
        memories = [];
      }
      const settlement = start.pendingSettlement;
      const input = recorded
        ? {
            lifeNumber,
            name: recorded.name,
            finalRealm: recorded.finalRealm,
            finalAge: recorded.finalAge,
            causeOfDeath: recorded.causeOfDeath,
            rating: recorded.rating,
            summary: recorded.summary,
            memories,
          }
        : {
            lifeNumber,
            name: start.state.identity.name,
            finalRealm: start.state.realm,
            finalAge: start.state.age,
            causeOfDeath: settlement?.causeOfDeath,
            rating: settlement?.rating,
            summary: settlement?.summary,
            memories,
          };
      const result = await generateLifeEpitaphWithAI(input, apiConfig);
      if (!result) return;
      if (!mountedRef.current || saveIdRef.current !== saveId) return;
      const latest = saveLatestRef.current;
      if (!latest || latest.id !== saveId) return;
      const rec = (latest.pastLives ?? []).find((pl) => pl.lifeNumber === lifeNumber);
      if (rec) {
        if (rec.epitaphPoem) return;
        commitBackgroundSave({
          ...latest,
          pastLives: latest.pastLives.map((pl) =>
            pl.lifeNumber === lifeNumber
              ? { ...pl, epitaphPoem: result.epitaphPoem, ...(result.folkLegend ? { folkLegend: result.folkLegend } : {}) }
              : pl
          ),
          updatedAt: Date.now(),
        });
      } else if (latest.state.lifeNumber === lifeNumber && (latest.pendingSettlement || latest.isEnded)) {
        commitBackgroundSave({
          ...latest,
          pendingLifeEpitaph: {
            lifeNumber,
            epitaphPoem: result.epitaphPoem,
            ...(result.folkLegend ? { folkLegend: result.folkLegend } : {}),
          },
          updatedAt: Date.now(),
        });
      } else {
        return;
      }
      setPosterInput((prev) =>
        prev && prev.lifeNumber === lifeNumber
          ? { ...prev, epitaphPoem: result.epitaphPoem, folkLegend: result.folkLegend }
          : prev
      );
    } catch {
      // 失败沿用原有本地文案
    } finally {
      epitaphInFlightRef.current.delete(key);
    }
  };

  /** 回滚被撤回/替换的 AI 回合写入的记忆，并刷新记忆阁与后续召回 */
  const rollbackTurnMemories = async (turnId: string | null) => {
    if (!turnId) return;
    try {
      await rollbackMemoriesByTurnId(save.id, turnId);
    } catch {
      // IndexedDB 不可用时不阻塞撤回/重新生成
    }
    setMemoryRefreshToken((n) => n + 1);
  };

  /** 撤回 / 重新生成时回滚后台增强写入的暗线、推演计数与前情摘要 */
  const rollbackBackgroundFields = (
    base: SaveSlot,
    remainingMessages: StoryMessage[],
    turnId: string | null
  ): Partial<SaveSlot> => {
    const remainingTurns = remainingMessages.filter((m) => m.role === 'assistant').length;
    const recap = dropStaleRecapAfterUndo({
      messages: remainingMessages,
      aiStoryRecap: base.aiStoryRecap,
      aiRecapUpToTurnCount: base.aiRecapUpToTurnCount,
    });
    const segmented = dropMidTermRecapsAfterUndo(base, remainingMessages, turnId);
    const patch: Partial<SaveSlot> = {
      hiddenThreads: rollbackHiddenThreadsByTurnId(base.hiddenThreads, turnId),
      aiStoryRecap: recap.aiStoryRecap,
      aiRecapUpToTurnCount: recap.aiRecapUpToTurnCount,
      midTermRecaps: segmented.midTermRecaps,
      longTermRecap: segmented.longTermRecap,
      longTermRecapToTurn: segmented.longTermRecapToTurn,
    };
    if (typeof base.lastDirectorTurnCount === 'number' && base.lastDirectorTurnCount > remainingTurns) {
      patch.lastDirectorTurnCount = remainingTurns;
    }
    // 撤回了致死回合：本世尚未结束，丢弃为它生成的判词
    if (base.pendingSettlement && base.pendingLifeEpitaph) patch.pendingLifeEpitaph = undefined;
    return patch;
  };

  const handleUndo = async () => {
    if (streaming || save.messages.length === 0) return;
    const msgs = [...save.messages];
    const last = msgs[msgs.length - 1];
    let restoredState = save.state;
    let restoredYear = resolveWorldYear(save);
    let restoredClaimedAchievements: string[] | null = null;
    const undoneTurnId: string | null = last.role === 'assistant' ? last.id : null;
    if (last.role === 'assistant') {
      if (last.stateSnapshotBefore) restoredState = last.stateSnapshotBefore;
      if (typeof last.worldYearBefore === 'number' && Number.isFinite(last.worldYearBefore)) {
        restoredYear = Math.round(last.worldYearBefore);
      }
      if (Array.isArray(last.claimedAchievementIdsBefore)) {
        restoredClaimedAchievements = [...last.claimedAchievementIdsBefore];
      }
      msgs.pop();
      if (msgs.length > 0 && msgs[msgs.length - 1].role === 'user') {
        msgs.pop();
      }
    } else if (last.role === 'user') {
      msgs.pop();
    }
    onUpdateSave({
      ...save,
      ...(restoredClaimedAchievements ? { claimedAchievementIds: restoredClaimedAchievements } : {}),
      state: restoredState,
      worldYear: restoredYear,
      messages: msgs,
      worldEvents: rollbackWorldEventsByTurnId(save.worldEvents, undoneTurnId),
      npcs: rollbackNpcsByTurnId(save.npcs, undoneTurnId),
      dynamicLandmarks: rollbackDynamicLandmarksByTurnId(save.dynamicLandmarks, undoneTurnId),
      ...rollbackCalamityForUndo(save, msgs, undoneTurnId),
      ...rollbackBackgroundFields(save, msgs, undoneTurnId),
      pendingSettlement: null,
      isEnded: false,
      pendingLifeEpitaph: undefined,
      updatedAt: Date.now(),
    });
    settlementEpochRef.current += 1;
    await rollbackTurnMemories(undoneTurnId);
    if (undoneTurnId) void deleteTurnVector(save.id, undoneTurnId);
  };

  const handleRegenerate = async () => {
    if (streaming || save.messages.length === 0) return;
    const msgs = [...save.messages];
    const last = msgs[msgs.length - 1];
    let restoredState = save.state;
    let restoredYear = resolveWorldYear(save);
    let actionToReplay = '';
    let wasOpening = false;
    let restoredClaimedAchievements: string[] | null = null;
    const replacedTurnId: string | null = last.role === 'assistant' ? last.id : null;

    if (last.role === 'assistant') {
      if (last.stateSnapshotBefore) restoredState = last.stateSnapshotBefore;
      if (typeof last.worldYearBefore === 'number' && Number.isFinite(last.worldYearBefore)) {
        restoredYear = Math.round(last.worldYearBefore);
      }
      if (Array.isArray(last.claimedAchievementIdsBefore)) {
        restoredClaimedAchievements = [...last.claimedAchievementIdsBefore];
      }
      actionToReplay = last.rawAction || '';
      msgs.pop();
      if (msgs.length > 0 && msgs[msgs.length - 1].role === 'user') {
        actionToReplay = msgs[msgs.length - 1].content;
        msgs.pop();
      } else {
        wasOpening = true;
      }
    } else if (last.role === 'user') {
      actionToReplay = last.content;
      msgs.pop();
    }

    if (!actionToReplay) return;
    const rolledBack: SaveSlot = {
      ...save,
      ...(restoredClaimedAchievements ? { claimedAchievementIds: restoredClaimedAchievements } : {}),
      state: restoredState,
      worldYear: restoredYear,
      messages: msgs,
      worldEvents: rollbackWorldEventsByTurnId(save.worldEvents, replacedTurnId),
      npcs: rollbackNpcsByTurnId(save.npcs, replacedTurnId),
      dynamicLandmarks: rollbackDynamicLandmarksByTurnId(save.dynamicLandmarks, replacedTurnId),
      ...rollbackCalamityForUndo(save, msgs, replacedTurnId),
      ...rollbackBackgroundFields(save, msgs, replacedTurnId),
      pendingSettlement: null,
      isEnded: false,
      pendingLifeEpitaph: undefined,
      updatedAt: Date.now(),
    };
    settlementEpochRef.current += 1;
    onUpdateSave(rolledBack);
    // 先回滚旧回合记忆，再生成新回合写入新记忆
    await rollbackTurnMemories(replacedTurnId);
    if (replacedTurnId) void deleteTurnVector(save.id, replacedTurnId);
    void runTurn(rolledBack, actionToReplay, wasOpening);
  };

  const handleManualStateUpdate = (nextState: CharacterState) => {
    const dead = nextState.hp <= 0 || nextState.age >= nextState.maxAge;
    if (dead && !save.isEnded && !nextState.realm.includes('仙人')) {
      // 手动微调导致身死 / 寿尽：按正常死亡流程进入轮回结算阁
      abortRef.current?.abort();
      const cause =
        nextState.hp <= 0 ? '气血枯竭，道消身陨（面板微调）' : '寿元耗尽，大限已至（面板微调）';
      setDrawerOpen(false);
      // 面板手动微调触发死亡：直接弹出结算阁（仍可点「回看剧情」临时收起）
      setSettlementModalOpen(true);
      audioEngine.playSealStamp(sfxEnabled);
      haptics.sealStamp(hapticsEnabled);
      const pendingSave: SaveSlot = {
        ...save,
        state: nextState,
        pendingSettlement: buildFallbackSettlement(nextState, cause),
        updatedAt: Date.now(),
      };
      onUpdateSave(checkAndApplyAchievements(pendingSave));
      return;
    }
    const updated = checkAndApplyAchievements({
      ...save,
      state: nextState,
      updatedAt: Date.now(),
    });
    onUpdateSave(updated);
  };

  // 历史消息卡片的回调保持引用稳定，配合 React.memo 避免流式输出时重绘全部历史卡片
  const undoRef = useRef(handleUndo);
  undoRef.current = handleUndo;
  const regenerateRef = useRef(handleRegenerate);
  regenerateRef.current = handleRegenerate;
  const stableUndo = useCallback(() => {
    void undoRef.current();
  }, []);
  const stableRegenerate = useCallback(() => {
    void regenerateRef.current();
  }, []);
  const stableOpenAdjust = useCallback(() => setDrawerOpen(true), []);
  const stableOpenEvents = useCallback(() => setEventsDrawerOpen(true), []);
  const stableOpenNpcBook = useCallback(() => {
    setNpcDrawerTab('npcs');
    setNpcDrawerOpen(true);
  }, []);
  const visibleMessageStart = Math.max(
    0,
    save.messages.length - (MESSAGE_PAGE_SIZE + earlierMessagesShown)
  );
  const hiddenMessageCount = visibleMessageStart;

  useEffect(() => {
    return () => {
      if (pageTurnTimerRef.current !== null) {
        window.clearTimeout(pageTurnTimerRef.current);
      }
    };
  }, []);

  const dismissPageTurn = () => {
    if (pageTurnTimerRef.current !== null) {
      window.clearTimeout(pageTurnTimerRef.current);
      pageTurnTimerRef.current = null;
    }
    setPageTurnOverlay(null);
  };

  const handleConfirmNextLife = async (plan: ReincarnationPurchasePlan) => {
    if (reincarnatingRef.current) return;
    const lifeKey = `${save.id}-${save.state.lifeNumber}`;
    if (reincarnatedLifeKeyRef.current === lifeKey) return;
    const latestPending = saveLatestRef.current;
    if (
      latestPending &&
      latestPending.id === save.id &&
      (!latestPending.pendingSettlement || latestPending.state.lifeNumber !== save.state.lifeNumber)
    ) {
      return;
    }
    reincarnatingRef.current = true;
    setReincarnating(true);
    try {
      await confirmNextLifeInner(plan);
    } finally {
      reincarnatingRef.current = false;
      setReincarnating(false);
    }
  };

  const confirmNextLifeInner = async (plan: ReincarnationPurchasePlan) => {
    const prevLife = save.state.lifeNumber;
    // 跨世世界演化：确认转生后最多调用 1 次轻量 AI 推演；失败/超时/关闭开关时自动走本地保底，绝不阻塞转生
    let evolution: Awaited<ReturnType<typeof runCrossLifeEvolution>> | null = null;
    let yearJump: number | undefined;
    if (save.state.lifeNumber < 100) {
      yearJump = computeYearJumpForNewLife(plan.singleLifeOptions);
      const nextWorldYearPlanned = resolveWorldYear(save) + yearJump;
      let prevMemories: Awaited<ReturnType<typeof getMemoriesBySaveId>> = [];
      try {
        prevMemories = await getMemoriesBySaveId(save.id);
      } catch {
        prevMemories = [];
      }
      try {
        evolution = await runCrossLifeEvolution({
          save,
          yearJump,
          nextWorldYear: nextWorldYearPlanned,
          memories: prevMemories,
          apiConfig,
        });
      } catch {
        evolution = buildLocalCrossLifeEvolution({ save, yearJump, nextWorldYear: nextWorldYearPlanned, memories: prevMemories });
      }
    }
    // 转生落笔前再读一次最新存档：核算若在等待跨世推演期间完成，就把明细一并写入前世记录
    const latestBeforeRebirth = saveLatestRef.current;
    const sourceSave =
      latestBeforeRebirth &&
      latestBeforeRebirth.id === save.id &&
      latestBeforeRebirth.state.lifeNumber === prevLife &&
      latestBeforeRebirth.pendingSettlement
        ? latestBeforeRebirth
        : save;
    const settlement = sourceSave.pendingSettlement ?? buildFallbackSettlement(sourceSave.state);
    const archiveMem = createPastLifeArchiveMemory(sourceSave.id, sourceSave.state, settlement);
    void putMemory(archiveMem).then(() => {
      setMemoryRefreshToken((n) => n + 1);
      if (hasUsableEmbeddingConfig(apiConfig)) {
        void embedMemoryItemsInBackground(apiConfig, [archiveMem]).then(() => {
          setMemoryRefreshToken((n) => n + 1);
        });
      }
    });
    const reincarnated = executeReincarnation(sourceSave, plan, evolution, yearJump);
    const evolvedNpcs = evolveNpcsForNewLife(reincarnated.npcs, reincarnated.state.lifeNumber, yearJump);
    const fatedNpcs =
      evolution && !reincarnated.isEnded
        ? applyCrossLifeNpcFates(
            evolvedNpcs,
            evolution.npcFates,
            evolution.yearJump || yearJump || 0,
            reincarnated.state.lifeNumber
          )
        : evolvedNpcs;
    const crossLifeYears =
      evolution && evolution.yearJump > 0 ? evolution.yearJump : yearJump || 0;
    const nextSaveBase: SaveSlot = {
      ...reincarnated,
      worldEvents: archiveEventsForNewLife(reincarnated.worldEvents),
      // 跨世跨越的年月里，仍在世且记录了年龄的故人同步长岁（纯本地）；
      // 再按本次跨越年数校正生死：几年后凡人故人多半仍在，百余年后凡人与低重通灵按寿元老死
      npcs: reincarnated.isEnded
        ? fatedNpcs
        : archivePastLifeAffinityForNewLife(
            reconcileNpcLifespanForYearJump(
              sourceSave.npcs,
              ageNpcsForYearJump(fatedNpcs, crossLifeYears),
              crossLifeYears,
              reincarnated.state.lifeNumber
            ),
            reincarnated.state.lifeNumber
          ),
    };
    if (evolution && !reincarnated.isEnded) {
      const seedMemories = buildWorldSeedMemories(save.id, reincarnated.state.lifeNumber, evolution.worldSeeds);
      if (seedMemories.length > 0) {
        try {
          await putMemoriesBulk(seedMemories);
          // 纯本地建图（零网络请求），让新写入的跨世伏笔进入关系图谱
          await ensureGraphMigrated(
            save.id,
            {
              region: reincarnated.state.identity.region,
              faction: reincarnated.state.identity.faction,
              npcNames: (nextSaveBase.npcs ?? []).map((n) => n.name).filter(Boolean),
              karmaTitles: (reincarnated.state.karma ?? []).map((k) => k.title).filter(Boolean),
            },
            true
          );
          setMemoryRefreshToken((n) => n + 1);
        } catch {
          // 记忆写入失败不阻塞转生
        }
      }
    }
    const nextSave = checkAndApplyAchievements(nextSaveBase);
    const nextYear = resolveWorldYear(nextSave);
    const newestChronicle = nextSave.eraChronicles?.[nextSave.eraChronicles.length - 1];
    openingTriggeredForLife.current = '';
    setSettlementModalOpen(false);
    setChronicleExpanded(true);
    if (!nextSave.isEnded) {
      audioEngine.playPageTurn(sfxEnabled);
      if (pageTurnTimerRef.current !== null) {
        window.clearTimeout(pageTurnTimerRef.current);
      }
      setPageTurnOverlay({
        fromLife: prevLife,
        toLife: nextSave.state.lifeNumber,
        worldYear: nextYear,
        chronicleText: newestChronicle?.text,
      });
      pageTurnTimerRef.current = window.setTimeout(() => {
        pageTurnTimerRef.current = null;
        setPageTurnOverlay(null);
      }, 2200);
    }
    onUpdateSave(nextSave);
    reincarnatedLifeKeyRef.current = `${sourceSave.id}-${prevLife}`;
    saveLatestRef.current = nextSave;
  };

  const agePct = Math.min(100, Math.max(0, (s.age / Math.max(1, s.maxAge)) * 100));
  const hpPct = Math.min(100, Math.max(0, (s.hp / Math.max(1, s.maxHp)) * 100));
  const isLowHp = s.maxHp > 0 && s.hp / s.maxHp < 0.3;

  const anyOverlayOpen =
    drawerOpen || memoryDrawerOpen || eventsDrawerOpen || npcDrawerOpen || settlementModalOpen;

  return (
    <div className="h-dvh ink-bg flex flex-col overflow-hidden">
      {/* Top Achievement Gold-Banner Toast (2.5s auto-fade) */}
      {achievementToast && (
        <div
          key={achievementToast.key}
          data-testid="achievement-toast"
          role="status"
          aria-live="polite"
          className="achievement-toast pointer-events-none fixed top-3 left-1/2 z-[80] w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-[var(--accent-gold)] glass-sheet px-3.5 py-2.5 flex items-center gap-2.5"
        >
          <div className="shrink-0 w-8 h-8 rounded-[6px] border border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] flex items-center justify-center">
            <Award className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1 font-sans-ui">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold tracking-wider text-[var(--accent-gold)]">
                问道留名 · 成就解锁
              </span>
              {achievementToast.totalPoints > 0 && (
                <span className="text-[10px] font-bold text-[var(--accent-jade)] shrink-0">
                  轮回点数 +{achievementToast.totalPoints}
                </span>
              )}
            </div>
            <div className="text-xs font-bold text-[var(--text-primary)] truncate">
              {achievementToast.items.map((a) => `【${a.title}】`).join(' ')}
            </div>
          </div>
        </div>
      )}

      <div
        className="app-stage flex-1 flex flex-col overflow-hidden min-h-0"
        data-modal-open={anyOverlayOpen ? 'true' : 'false'}
      >

      {/* Top Sticky Status Bar · 2-Row Compact Frosted Liquid Glass */}
      <header className="safe-top shrink-0 z-20 glass-bar border-b border-[var(--glass-border)] px-3 py-2">
        <div className="max-w-2xl mx-auto space-y-2">
          {/* Row 1: Home + Life Seal (with subtle worldYear sub-line) + Full Realm Name (Never Truncated) + Theme + Sound Icon */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={onBackHome}
                className="h-8 w-8 inline-flex items-center justify-center -ml-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-2)] shrink-0 whitespace-nowrap"
                aria-label="返回大厅"
              >
                <Home className="w-4 h-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="h-8 inline-flex items-center gap-2 text-left group min-w-0 shrink-0 whitespace-nowrap"
              >
                <span className="flex flex-col items-center justify-center shrink-0 leading-none">
                  <span className="seal-stamp px-1.5 py-0.5 rounded text-[10px] font-bold whitespace-nowrap leading-none">
                    第 {s.lifeNumber} 世
                  </span>
                  <span
                    data-testid="gameplay-world-year"
                    className="text-[9px] text-[var(--text-muted)] font-sans-ui mt-0.5 tabular-nums whitespace-nowrap leading-none"
                  >
                    {formatWorldYear(worldYear)}
                  </span>
                </span>
                <span
                  data-testid="gameplay-realm-label"
                  className="text-[13px] font-bold text-[var(--accent-gold)] whitespace-nowrap tracking-wide leading-none"
                >
                  {formatRealmForRace(s.realm, s.identity?.race)}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="gameplay-theme-toggle"
                onClick={onToggleTheme}
                className="h-8 shrink-0 whitespace-nowrap inline-flex items-center justify-center gap-1 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[11px] font-sans-ui text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--accent-gold-border)]"
                aria-label="切换主题模式"
                title={theme === 'ink' ? '切换为宣纸护眼主题' : '切换为玄墨暗金主题'}
              >
                {theme === 'ink' ? (
                  <Sun className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
                )}
                <span>{theme === 'ink' ? '宣纸' : '玄墨'}</span>
              </button>
              <button
                type="button"
                data-testid="gameplay-audio-toggle"
                onClick={onToggleAudio}
                className={`h-8 w-8 shrink-0 whitespace-nowrap inline-flex items-center justify-center rounded-lg border ${
                  audioOn
                    ? 'border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
                aria-label={audioOn ? '静音' : '开启古风音效'}
                title={audioOn ? '点击静音（停止音效与环境声）' : '点击开启古风微音效'}
              >
                {audioOn ? <Volume2 className="w-3.5 h-3.5 shrink-0" /> : <VolumeX className="w-3.5 h-3.5 shrink-0" />}
              </button>
            </div>
          </div>

          {/* Row 2: 5 Equal-Width Function Capsules */}
          <div className="grid grid-cols-5 gap-1.5 font-sans-ui">
            <button
              type="button"
              data-testid="open-events-btn"
              onClick={() => setEventsDrawerOpen(true)}
              className="relative h-8 px-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-[var(--accent-gold-border)] text-[11px] font-medium inline-flex items-center justify-center gap-0.5 whitespace-nowrap"
            >
              <Compass className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
              <span>事件</span>
              {activeEventCount > 0 && (
                <span
                  data-testid="events-badge"
                  className="absolute top-0.5 right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[var(--accent-seal)] text-white text-[8.5px] font-bold leading-[14px] text-center shadow-sm pointer-events-none"
                >
                  {activeEventCount > 99 ? '99+' : activeEventCount}
                </span>
              )}
            </button>
            <button
              type="button"
              data-testid="open-npcs-btn"
              onClick={() => {
                setNpcDrawerTab('npcs');
                setNpcDrawerOpen(true);
              }}
              aria-label="人物志"
              className="relative h-8 px-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-[var(--accent-gold-border)] text-[11px] font-medium inline-flex items-center justify-center gap-0.5 whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
              <span>人物</span>
              {npcCount > 0 && (
                <span
                  data-testid="npcs-badge"
                  className="absolute top-0.5 right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] text-[8.5px] font-bold leading-[14px] text-center shadow-sm pointer-events-none"
                >
                  {npcCount > 99 ? '99+' : npcCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMemoryDrawerOpen(true)}
              aria-label="记忆阁"
              className="h-8 px-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-[var(--accent-gold-border)] text-[11px] font-medium inline-flex items-center justify-center gap-0.5 whitespace-nowrap"
            >
              <Brain className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
              <span>记忆</span>
            </button>
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="八大面板"
              className="h-8 px-1 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] text-[11px] font-semibold inline-flex items-center justify-center gap-0.5 whitespace-nowrap"
            >
              <BookMarked className="w-3.5 h-3.5 shrink-0" />
              <span>面板</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenSettings()}
              aria-label="模型设置"
              className="h-8 px-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)] hover:text-[var(--accent-gold)] hover:border-[var(--accent-gold-border)] text-[11px] font-medium inline-flex items-center justify-center gap-0.5 whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
              <span>设置</span>
            </button>
          </div>

          {/* Row 3: Jade-textured Lifespan & HP bars with Low-HP Pulse Warning */}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="w-full grid grid-cols-2 gap-3 text-left font-sans-ui"
          >
            <div>
              <div className="flex justify-between text-[10px] text-[var(--text-secondary)] mb-1">
                <span>寿元</span>
                <span className="tabular-nums">
                  {s.age}/{s.maxAge}岁
                </span>
              </div>
              <div className="h-2 rounded-full bar-track overflow-hidden">
                <div
                  className="h-full rounded-full bar-lifespan bar-fill-elastic"
                  style={{ width: `${agePct}%` }}
                />
              </div>
            </div>
            <div data-testid="hp-bar-container" data-low-hp={isLowHp ? 'true' : 'false'}>
              <div className="flex justify-between text-[10px] mb-1">
                <span className={isLowHp ? 'text-[var(--accent-seal)] font-bold low-hp-pulse' : 'text-[var(--text-secondary)]'}>
                  {isLowHp ? '气血危殆' : '气血灵力'}
                </span>
                <span
                  data-testid="hp-value-text"
                  className={`tabular-nums ${isLowHp ? 'text-[var(--accent-seal)] font-bold low-hp-pulse' : 'text-[var(--text-secondary)]'}`}
                >
                  {s.hp}/{s.maxHp}
                </span>
              </div>
              <div className="h-2 rounded-full bar-track overflow-hidden">
                <div
                  data-testid="hp-bar-fill"
                  className={`h-full rounded-full bar-fill-elastic ${isLowHp ? 'bar-hp-critical low-hp-pulse' : 'bar-hp'}`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
            </div>
          </button>
        </div>
      </header>

      {/* Offline Mock Mode Banner */}
      {!isRealApi && (
        <div className="shrink-0 bg-[var(--accent-gold-soft)] border-b border-[var(--accent-gold-border)] px-3 py-1.5 font-sans-ui">
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[var(--text-secondary)] truncate">
              当前为<strong>离线演示模式</strong>，填 API Key 可启用真实大模型
            </span>
            <button
              type="button"
              onClick={() => onOpenSettings()}
              className="shrink-0 px-2 py-0.5 rounded bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold"
            >
              配置 Key
            </button>
          </div>
        </div>
      )}

      {/* Lightweight Memory Engine Fallback Notice */}
      {memoryNotice && (
        <div
          data-testid="memory-fallback-notice"
          className="shrink-0 bg-[var(--bg-surface-2)] border-b border-[var(--border-subtle)] px-3 py-1 font-sans-ui"
        >
          <div className="max-w-2xl mx-auto flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
            <span className="truncate">{memoryNotice}</span>
            <button
              type="button"
              onClick={() => setMemoryNotice(null)}
              className="shrink-0 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              知道了
            </button>
          </div>
        </div>
      )}

      {/* Main Narrative Stream */}
      <main className="flex-1 overflow-y-auto overscroll-contain px-3.5 py-4">
        <div className="max-w-2xl mx-auto space-y-4 pb-4">
          {latestChronicle && (
            <div
              data-testid="era-chronicle-scroll"
              className="gold-frame ancient-card rounded-2xl overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setChronicleExpanded((v) => !v)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                aria-expanded={chronicleExpanded}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <ScrollText className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0" />
                  <span className="text-xs font-bold tracking-wider text-[var(--accent-gold)] truncate">
                    岁月变迁 · 九州大势
                  </span>
                  <span className="shrink-0 text-[10px] font-sans-ui text-[var(--text-muted)] tabular-nums">
                    {formatWorldYear(latestChronicle.year)}
                  </span>
                </div>
                {chronicleExpanded ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                )}
              </button>
              {chronicleExpanded && (
                <div className="px-3.5 pb-3 pt-1 border-t border-[var(--border-subtle)] space-y-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                  <p className="text-[var(--text-primary)]">{latestChronicle.text}</p>
                  {eraChronicles.length > 1 && (
                    <div className="pt-1.5 border-t border-[var(--border-subtle)] space-y-1 font-sans-ui text-[11px] text-[var(--text-muted)]">
                      {eraChronicles
                        .slice(0, -1)
                        .reverse()
                        .slice(0, 3)
                        .map((c, idx) => (
                          <div key={`${c.year}-${idx}`} className="flex gap-2">
                            <span className="shrink-0 tabular-nums text-[var(--accent-gold)]/85">
                              {formatWorldYear(c.year)}
                            </span>
                            <span className="min-w-0">{c.text}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {hiddenMessageCount > 0 && (
            <div className="flex justify-center">
              <button
                type="button"
                data-testid="expand-earlier-messages"
                onClick={() => setEarlierMessagesShown((n) => n + MESSAGE_PAGE_SIZE)}
                className="px-3.5 py-1.5 rounded-full border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[11px] font-sans-ui text-[var(--accent-gold)] tracking-wider active:scale-[0.98] transition"
              >
                展开更早的 {hiddenMessageCount} 条剧情
              </button>
            </div>
          )}
          {save.messages.slice(visibleMessageStart).map((msg, offset) => {
            const idx = visibleMessageStart + offset;
            const isLatest = idx === save.messages.length - 1;
            return (
              <StoryMessageCard
                key={msg.id}
                msg={msg}
                playerName={s.identity.name}
                showLatestActions={isLatest && !streaming && !save.isEnded}
                showTurnStats={apiConfig.showTurnStats !== false}
                storyTextClass={storyFontSizeClass(apiConfig.storyFontSize)}
                onUndo={stableUndo}
                onRegenerate={stableRegenerate}
                onOpenAdjust={stableOpenAdjust}
                onOpenEvents={stableOpenEvents}
                onOpenNpcBook={stableOpenNpcBook}
              />
            );
          })}


          {/* Streaming Live Bubble */}
          {streaming && (
            <article className={`scroll-card ancient-card rounded-2xl px-4 py-4 ${storyFontSizeClass(apiConfig.storyFontSize)} text-[var(--text-primary)] narrative-prose border-[var(--accent-gold-border)] overflow-hidden`}>
              <AncientCorners />
              <div className="relative z-10">
                {streamDisplay ? (
                  <StoryRichText text={streamDisplay} />
                ) : (
                  <div
                    data-testid="streaming-wait-hint"
                    className="stream-wait-wave flex items-center gap-2.5 py-1 text-xs font-sans-ui text-[var(--accent-gold)]"
                  >
                    <span className="inline-flex items-center gap-1" aria-hidden="true">
                      <span className="ink-dot" />
                      <span className="ink-dot" />
                      <span className="ink-dot" />
                    </span>
                    <span className="tracking-wider">{fateJudging ? '天道推演中…' : '墨迹凝聚，天机推演中…'}</span>
                    {waitElapsedSec !== null && waitElapsedSec >= 0.1 && (
                      <span
                        data-testid="streaming-wait-timer"
                        className="ml-auto font-mono tabular-nums text-[11px] text-[var(--text-muted)] opacity-70"
                      >
                        {waitElapsedSec.toFixed(1)}s
                      </span>
                    )}
                  </div>
                )}
              </div>
            </article>
          )}

          {/* Silent state repair hint */}
          {stateSyncing && (
            <div
              data-testid="state-sync-hint"
              className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-xs font-sans-ui text-[var(--accent-gold)] animate-pulse"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>正在同步本回合状态…</span>
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-xl bg-[var(--accent-seal-soft)] border border-[var(--accent-seal)]/40 text-xs font-sans-ui text-[var(--accent-seal)] flex items-center justify-between gap-2">
              <span className="break-all">{errorMsg}</span>
              <button
                type="button"
                onClick={handleRegenerate}
                className="shrink-0 px-2.5 py-1 rounded-lg bg-[var(--accent-seal)] text-white font-bold"
              >
                重试
              </button>
            </div>
          )}

          {/* End Screen Banner (Ascended or 100th life exhausted) */}
          {save.isEnded && (
            <div className="gold-frame rounded-2xl p-5 text-center space-y-2">
              <div className="seal-stamp inline-block px-3 py-1 rounded text-sm font-bold">
                {save.endReason === 'ascended' ? '大道功成 · 飞升成仙' : '书页燃尽 · 百世终局'}
              </div>
              <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                {save.endReason === 'ascended'
                  ? `历经 ${s.lifeNumber} 世沧桑，${s.identity.name}终以凡躯证得长生大道，超脱轮回！`
                  : `百世光阴尽数燃尽，黑书化作飞灰散于长风之中。虽未成仙，这百世峥嵘已永刻天地。` }
              </p>
              <button
                type="button"
                onClick={onBackHome}
                className="mt-2 px-4 py-2 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-sans-ui text-xs font-bold"
              >
                返回首页大厅
              </button>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>
      </main>

      {/* Bottom Interactive Area */}
      {!save.isEnded && (
        <footer className="shrink-0 safe-bottom glass-bar-bottom border-t border-[var(--glass-border)] px-3 pt-2 pb-2 font-sans-ui">
          <div className="max-w-2xl mx-auto space-y-2">
            {save.pendingSettlement && !streaming ? (
              <div
                data-testid="life-end-banner"
                className="life-end-banner gold-frame rounded-2xl px-3.5 py-3 space-y-2.5 text-center"
              >
                <div className="flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)] leading-relaxed">
                  <span className="seal-stamp shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold">终</span>
                  <span>
                    此世已终 ·{' '}
                    {(() => {
                      const cause = save.pendingSettlement?.causeOfDeath ?? '';
                      const lifespanEnded =
                        s.age >= s.maxAge || /寿|坐化|大限/.test(cause);
                      return lifespanEnded ? '寿尽坐化' : '道消身陨';
                    })()}
                    ，请阅毕残卷后开启轮回
                  </span>
                </div>
                <ClickSpark
                  sparkColor={theme === 'ink' ? ['#cfa85f', '#f0cf84', '#e8cfa0'] : ['#845912', '#c89a45', '#9a6e22']}
                  sparkCount={10}
                  sparkRadius={30}
                  sparkSize={8}
                  shape="star"
                  duration={450}
                  glow={0.35}
                >
                  <button
                    type="button"
                    data-testid="open-settlement-btn"
                    onClick={() => {
                      audioEngine.playSealStamp(sfxEnabled);
                      haptics.sealStamp(hapticsEnabled);
                      setSettlementModalOpen(true);
                    }}
                    className="w-full py-3 px-4 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold text-sm flex items-center justify-center gap-2 shadow-md active:scale-[0.99] transition"
                  >
                    <BookOpenCheck className="w-4 h-4" />
                    【翻开百世书 · 进入轮回结算】
                  </button>
                </ClickSpark>
              </div>
            ) : (
            <>
            {/* Collapsible Choices */}
            {!streaming && activeChoices.length > 0 && !save.pendingSettlement && (
              <div>
                <button
                  type="button"
                  onClick={() => setChoicesExpanded((v) => !v)}
                  className="w-full flex items-center justify-between text-[11px] text-[var(--text-muted)] px-1 mb-1"
                >
                  <span>可选行动（点击直接发送，或在下方自由输入任意文字）</span>
                  {choicesExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronUp className="w-3.5 h-3.5" />
                  )}
                </button>
                {choicesExpanded && (
                  <div className="grid grid-cols-1 gap-1.5 max-h-60 overflow-y-auto overscroll-contain pr-0.5">
                    {activeChoices.map((choice, idx) => {
                      const risk = detectChoiceRisk(choice);
                      const cnNum = CHOICE_CN_NUMERALS[idx] ?? String(idx + 1);
                      return (
                        <button
                          key={idx}
                          type="button"
                          data-testid="choice-action-btn"
                          data-choice-risk={risk ?? 'normal'}
                          onClick={() => handleSend(choice)}
                          style={{ '--stagger-idx': idx } as React.CSSProperties}
                          className={`stagger-item w-full text-left px-3 py-2 rounded-[18px] border text-xs text-[var(--text-primary)] leading-snug flex items-start gap-2 ${
                            risk
                              ? 'bg-[var(--accent-seal-soft)]/50 border-[var(--accent-seal)]/35 hover:border-[var(--accent-seal)]'
                              : 'bg-[var(--bg-surface-2)] border-[var(--ancient-border-outer)] hover:border-[var(--accent-gold)]'
                          }`}
                        >
                          <span
                            className={`shrink-0 w-5 h-5 rounded-full border flex items-center justify-center text-[10px] font-serif font-bold mt-[1px] ${
                              risk
                                ? 'border-[var(--accent-seal)]/60 bg-[var(--accent-seal-soft)] text-[var(--accent-seal)]'
                                : 'border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                            }`}
                          >
                            {cnNum}
                          </span>
                          <span className="flex-1 min-w-0 break-words">{choice}</span>
                          {risk && (
                            <span
                              data-testid="choice-risk-badge"
                              className="shrink-0 px-1.5 py-0.5 rounded bg-[var(--accent-seal-soft)] border border-[var(--accent-seal)]/45 text-[var(--accent-seal)] text-[10px] font-bold leading-none mt-0.5"
                            >
                              {risk === 'extreme' ? '极险' : '高危'}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Free Text Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSend();
              }}
              className="flex items-end gap-2"
            >
              <input
                ref={inputRef}
                type="text"
                enterKeyHint="send"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={streaming || Boolean(save.pendingSettlement)}
                placeholder="自由输入你的行动、言语或谋划…"
                className="flex-1 min-w-0 rounded-xl px-3.5 py-2.5 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-gold)] disabled:opacity-50"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="shrink-0 h-10 px-3.5 rounded-xl bg-[var(--accent-seal)] text-white font-bold text-xs flex items-center gap-1"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  停止
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim() || Boolean(save.pendingSettlement)}
                  className="shrink-0 h-10 px-4 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold text-xs flex items-center gap-1 disabled:opacity-40"
                >
                  <Send className="w-3.5 h-3.5" />
                  发送
                </button>
              )}
            </form>
            </>
            )}
          </div>
        </footer>
      )}
      </div>

      {/* Memory Vault Drawer */}
      <WorldEventsDrawer
        open={eventsDrawerOpen}
        events={save.worldEvents ?? []}
        currentLifeNumber={save.state.lifeNumber}
        busy={streaming || Boolean(save.pendingSettlement) || Boolean(save.isEnded)}
        onClose={() => setEventsDrawerOpen(false)}
        onGoHandle={(ev) => {
          if (streaming || save.pendingSettlement || save.isEnded) return;
          setEventsDrawerOpen(false);
          handleSend('我决定去处理这件事：【' + ev.title + '】——' + ev.summary);
        }}
        onDismiss={(ev) => {
          onUpdateSave({
            ...save,
            worldEvents: (save.worldEvents ?? []).map((e) => (e.id === ev.id ? { ...e, status: 'dismissed' as const } : e)),
            updatedAt: Date.now(),
          });
        }}
        onResolve={(ev) => {
          onUpdateSave({
            ...save,
            worldEvents: (save.worldEvents ?? []).map((e) => (e.id === ev.id ? { ...e, status: 'resolved' as const } : e)),
            updatedAt: Date.now(),
          });
        }}
        activeCalamity={save.activeCalamity}
        onHandleCalamity={(cal) => {
          if (streaming || save.pendingSettlement || save.isEnded) return;
          setEventsDrawerOpen(false);
          handleSend('我决定打探并应对当前的纪元大劫：【' + cal.title + '】——' + (cal.summary || ''));
        }}
      />
      <MemoryVaultDrawer
        open={memoryDrawerOpen}
        saveId={save.id}
        currentLifeNumber={save.state.lifeNumber}
        apiConfig={apiConfig}
        refreshToken={memoryRefreshToken}
        onClose={() => setMemoryDrawerOpen(false)}
        onMemoriesChanged={() => setMemoryRefreshToken((n) => n + 1)}
        save={save}
        getLatestSave={() => saveLatestRef.current}
        onPatchSave={(saveId, patch) => {
          const latest = saveLatestRef.current;
          if (!latest || latest.id !== saveId) return;
          const resolved = typeof patch === 'function' ? patch(latest) : patch;
          if (!resolved) return;
          commitBackgroundSave({ ...latest, ...resolved, updatedAt: Date.now() });
        }}
      />

      {/* NPC Book & Portrait Drawer */}
      <NpcBookDrawer
        open={npcDrawerOpen}
        initialTab={npcDrawerTab}
        saveId={save.id}
        state={save.state}
        npcs={save.npcs ?? []}
        messages={save.messages}
        portraits={portraits}
        apiConfig={apiConfig}
        busy={streaming || Boolean(save.pendingSettlement) || Boolean(save.isEnded)}
        onClose={() => setNpcDrawerOpen(false)}
        onVisitNpc={(npc: NpcProfile) => {
          setNpcDrawerOpen(false);
          setInput(`前往寻访【${npc.name}】并与之交谈`);
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
        onUpdateNpc={(updatedNpc: NpcProfile) => {
          onUpdateSave({
            ...save,
            npcs: (save.npcs ?? []).map((n) => (n.id === updatedNpc.id ? updatedNpc : n)),
            updatedAt: Date.now(),
          });
        }}
        onSavePortrait={handleSavePortrait}
        onOpenImageGenSettings={() => onOpenSettings('imageGen')}
      />

      {/* 8 Attributes Drawer */}
      <AttributesDrawer
        open={drawerOpen}
        state={save.state}
        pastLives={save.pastLives}
        worldYear={worldYear}
        achievementStore={achievementStore}
        claimedAchievementIds={save.claimedAchievementIds ?? []}
        onClaimAchievementRewards={() => {
          const latest = saveLatestRef.current ?? save;
          const res = claimUnlockedAchievementRewards(latest, achievementStoreRef.current);
          if (res.points > 0) onUpdateSave(res.save);
        }}
        codexStore={codexStore}
        protagonistPortraitUrl={portraits[protagonistPortraitKey(save.id, save.state.lifeNumber)]?.dataUrl ?? null}
        protagonistPortraitLightboxUrl={portraitLightboxSrc(portraits[protagonistPortraitKey(save.id, save.state.lifeNumber)])}
        npcCount={npcCount}
        dynamicLandmarks={save.dynamicLandmarks}
        mapRegionOverrides={save.mapRegionOverrides}
        activeCalamity={save.activeCalamity}
        worldEvents={save.worldEvents}
        npcs={save.npcs}
        onClose={() => setDrawerOpen(false)}
        onUpdateState={handleManualStateUpdate}
        onPlayPageTurn={() => audioEngine.playPageTurn(sfxEnabled)}
        onSkillAction={(actionText) => {
          setDrawerOpen(false);
          handleSend(actionText);
        }}
        skillActionDisabled={streaming || Boolean(save.pendingSettlement) || Boolean(save.isEnded)}
        onTravelTo={(destinationName) => {
          setInput(`动身启程前往「${destinationName}」，一路留心周边动静与机缘`);
          requestAnimationFrame(() => inputRef.current?.focus());
        }}
        onOpenNpcBook={() => {
          setNpcDrawerTab('npcs');
          setNpcDrawerOpen(true);
        }}
        onOpenProtagonistPortrait={() => {
          setNpcDrawerTab('protagonist');
          setNpcDrawerOpen(true);
        }}
        onOpenPastLifePoster={(record) => {
          const pKey = record.portraitKey ?? protagonistPortraitKey(save.id, record.lifeNumber);
          void ensureLifeEpitaph(record.lifeNumber);
          setPosterInput({
            lifeNumber: record.lifeNumber,
            epitaphPoem: record.epitaphPoem,
            folkLegend: record.folkLegend,
            name: record.name,
            origin: record.origin,
            finalRealm: record.finalRealm,
            finalAge: record.finalAge,
            worldYear: record.worldYear ?? record.finalWorldYear,
            rating: record.rating,
            pointsEarned: record.pointsEarned,
            summary: record.summary,
            causeOfDeath: record.causeOfDeath,
            tags: record.topSkills ?? [],
            portraitKey: pKey,
            portraitDataUrl: portraits[pKey]?.isExternalUrl ? null : (portraits[pKey]?.dataUrl ?? null),
          });
        }}
      />

      {/* Reincarnation Page-Turn Transition Overlay (~2.2s, tap anywhere to skip) */}
      {pageTurnOverlay && (
        <div
          data-testid="reincarnation-transition"
          role="status"
          aria-live="polite"
          onClick={dismissPageTurn}
          className="page-turn-overlay fixed inset-0 z-[70] flex flex-col items-center justify-center bg-[var(--bg-page)]/96 modal-backdrop-blur overflow-hidden cursor-pointer select-none px-6"
        >
          <div className="page-turn-shimmer pointer-events-none absolute inset-0" aria-hidden="true" />
          <div className="page-turn-text relative z-10 text-center space-y-3 max-w-md">
            <div className="mx-auto cinnabar-seal-mini w-9 h-9 rounded-[4px] flex items-center justify-center text-sm font-bold">
              转
            </div>
            <div className="text-xl sm:text-2xl font-bold text-[var(--accent-gold)] tracking-[0.18em]">
              {formatWorldYear(pageTurnOverlay.worldYear)} · 启第 {pageTurnOverlay.toLife} 世
            </div>
            <div className="text-xs font-sans-ui text-[var(--text-secondary)]">
              第 {pageTurnOverlay.fromLife} 世终 · 翻开第 {pageTurnOverlay.toLife} 页
            </div>
            <div className="h-[1px] w-32 mx-auto bg-gradient-to-r from-transparent via-[var(--accent-gold)] to-transparent opacity-70" />
            {pageTurnOverlay.chronicleText && (
              <p className="text-xs leading-relaxed text-[var(--text-secondary)] px-2">
                {pageTurnOverlay.chronicleText}
              </p>
            )}
            <p className="text-[11px] font-sans-ui text-[var(--text-muted)] tracking-widest">
              前尘落纸，新世启卷 · 轻触任意处可跳过
            </p>
          </div>
        </div>
      )}

      {/* Reincarnation Settlement Modal — kept mounted while pending so drafted purchases survive "回看剧情" */}
      {save.pendingSettlement && (
        <ReincarnationModal
          key={`${save.id}-${save.state.lifeNumber}`}
          open={settlementModalOpen}
          state={save.state}
          settlement={save.pendingSettlement}
          judging={settlementJudging}
          judgeAvailable={isSettlementJudgeAvailable(apiConfig)}
          onRetrySettlementJudge={retrySettlementJudge}
          judgeFailureReason={settlementJudgeFailure}
          onConfirmNextLife={handleConfirmNextLife}
          evolving={reincarnating}
          onReviewStory={() => setSettlementModalOpen(false)}
          onExportBackup={async () => {
            const mems = await getMemoriesBySaveId(save.id);
            const rels = await getRelationsBySaveId(save.id).catch(() => []);
            exportSaveToJson(save, mems, rels);
          }}
          onOpenPoster={() => {
            const settlement = save.pendingSettlement;
            if (!settlement) return;
            const prioritizedSkills = [
              ...save.state.skills.filter((s) => s.category === '功法' || s.category === '秘术'),
              ...save.state.skills.filter((s) => s.category !== '功法' && s.category !== '秘术'),
            ];
            const skillNames = Array.from(
              new Set(prioritizedSkills.map((s) => s.name.trim()).filter(Boolean))
            ).slice(0, 3);
            const karmaTitles = save.state.karma
              .filter((k) => !k.resolved)
              .map((k) => k.title.trim())
              .filter(Boolean)
              .slice(0, 2);
            const tags = Array.from(new Set([...skillNames, ...karmaTitles])).slice(0, 4);
            const pKey = protagonistPortraitKey(save.id, save.state.lifeNumber);
            void ensureLifeEpitaph(save.state.lifeNumber);
            const pendingEpitaph =
              save.pendingLifeEpitaph && save.pendingLifeEpitaph.lifeNumber === save.state.lifeNumber
                ? save.pendingLifeEpitaph
                : null;
            setPosterInput({
              epitaphPoem: pendingEpitaph?.epitaphPoem,
              folkLegend: pendingEpitaph?.folkLegend,
              lifeNumber: save.state.lifeNumber,
              name: save.state.identity.name,
              origin: save.state.identity.origin,
              finalRealm: save.state.realm,
              finalAge: save.state.age,
              worldYear: resolveWorldYear(save),
              rating: settlement.rating,
              pointsEarned: settlement.pointsEarned,
              summary: settlement.summary,
              causeOfDeath: settlement.causeOfDeath,
              tags,
              portraitKey: pKey,
              portraitDataUrl: portraits[pKey]?.isExternalUrl ? null : (portraits[pKey]?.dataUrl ?? null),
            });
          }}
        />
      )}

      <LifePosterModal
        open={Boolean(posterInput)}
        input={posterInput}
        defaultTheme={theme}
        onClose={() => setPosterInput(null)}
      />
    </div>
  );
};

/** 正文底部的极简古风天命印章标签：仅静态展示本回合天命判定档位，不可点击展开 */
const FateSealPill: React.FC<{ roll: FateRollResult }> = ({ roll }) => {
  const label = fateSealLabel(roll);
  if (!label) return null;
  const bad = roll.outcome === '大失败' || roll.outcome === '小挫折' || roll.outcome === '失手';
  return (
    <span
      data-testid="fate-seal-pill"
      className={`seal-stamp font-sans-ui inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wider shrink-0 whitespace-nowrap ${
        bad ? 'text-[var(--accent-cinnabar,var(--accent-gold))]' : 'text-[var(--accent-gold)]'
      }`}
    >
      {label}
    </span>
  );
};
