import React, { useMemo, useState } from 'react';
import { Compass, Footprints, MapPin, ShieldAlert, Navigation, X } from 'lucide-react';
import {
  extractFootprintsFromSave,
  JIUZHOU_LANDMARKS,
  JIUZHOU_REGIONS,
  REGION_BY_ID,
  type JiuzhouLandmark,
  type JiuzhouRegion,
  type JiuzhouRiskLevel,
} from '../data/jiuzhouMap';
import type { CharacterState, PastLifeRecord } from '../types/game';

interface Props {
  state: CharacterState;
  pastLives: PastLifeRecord[];
  codexLandmarkIds?: string[];
  onTravelTo?: (destinationName: string) => void;
}

const RISK_BADGE_CLASS: Record<JiuzhouRiskLevel, string> = {
  低险: 'bg-[var(--accent-jade-soft)] text-[var(--accent-jade)] border-[var(--accent-jade)]/35',
  中险: 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] border-[var(--accent-gold-border)]',
  高险: 'bg-[var(--accent-seal-soft)] text-[var(--accent-seal)] border-[var(--accent-seal)]/40',
  绝地: 'bg-[var(--accent-seal)] text-white border-[var(--accent-seal)]',
};

const KIND_LABEL: Record<JiuzhouLandmark['kind'], string> = {
  town: '凡俗镇邑',
  market: '修仙坊市',
  sect: '宗门大派',
  fortress: '边荒雄关',
  ruin: '上古遗迹',
  wild: '险境妖渊',
};

export const JiuzhouMapPanel: React.FC<Props> = ({
  state,
  pastLives,
  codexLandmarkIds = [],
  onTravelTo,
}) => {
  const footprints = useMemo(
    () => extractFootprintsFromSave(state, pastLives, codexLandmarkIds),
    [state, pastLives, codexLandmarkIds]
  );

  const [selected, setSelected] = useState<
    | { type: 'landmark'; item: JiuzhouLandmark }
    | { type: 'region'; item: JiuzhouRegion }
    | null
  >(() => {
    if (footprints.currentLandmarkId) {
      const lm = JIUZHOU_LANDMARKS.find((x) => x.id === footprints.currentLandmarkId);
      if (lm) return { type: 'landmark', item: lm };
    }
    if (footprints.currentRegionId) {
      return { type: 'region', item: REGION_BY_ID[footprints.currentRegionId] };
    }
    return { type: 'landmark', item: JIUZHOU_LANDMARKS[0] };
  });

  const visitedCount = footprints.visitedLandmarkIds.size;
  const deathTotalCount = footprints.deathLivesByLandmark.size;

  const currentRegionLabel = state.identity.region || '未知之地';
  const regionMatchedName = footprints.currentRegionId
    ? REGION_BY_ID[footprints.currentRegionId]?.name
    : null;

  const selectedDeathLives =
    selected?.type === 'landmark'
      ? footprints.deathLivesByLandmark.get(selected.item.id) ?? []
      : [];

  return (
    <div className="space-y-3 font-sans-ui text-xs" data-testid="jiuzhou-map-panel">
      {/* Header Summary Bar */}
      <div className="gold-frame rounded-2xl p-3 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[var(--accent-gold)] font-bold">
            <Compass className="w-4 h-4 shrink-0" />
            <span>九州舆图 · 百世足迹</span>
          </div>
          <span className="text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
            已踏 {visitedCount}/{JIUZHOU_LANDMARKS.length} 处
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap text-[11px] text-[var(--text-secondary)]">
          <span className="inline-flex items-center gap-1 min-w-0">
            <MapPin className="w-3 h-3 text-[var(--accent-gold)] shrink-0" />
            <span className="truncate">
              当前：<strong className="text-[var(--text-primary)]">{currentRegionLabel}</strong>
            </span>
          </span>
          {!footprints.currentLandmarkId && regionMatchedName && (
            <span className="text-[10px] text-[var(--text-muted)]">（归属{regionMatchedName}）</span>
          )}
        </div>
        {/* Legend */}
        <div className="flex items-center gap-3 flex-wrap text-[10px] text-[var(--text-muted)] pt-0.5">
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[var(--accent-gold)] ring-2 ring-[var(--accent-gold-soft)]" />
            当前所在
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-[var(--accent-seal)]" />
            历世足迹
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block w-2.5 h-2.5 rounded-[2px] border border-[var(--accent-seal)] bg-[var(--accent-seal-soft)] text-[8px] leading-[8px] text-center text-[var(--accent-seal)] font-serif">
              碑
            </span>
            前世陨落{deathTotalCount > 0 ? `(${deathTotalCount})` : ''}
          </span>
        </div>
      </div>

      {/* Ink-Wash SVG Map */}
      <div className="relative rounded-2xl border border-[var(--accent-gold-border)] bg-[var(--bg-surface)] overflow-hidden shadow-inner">
        <svg
          viewBox="0 0 600 470"
          className="w-full h-auto block select-none"
          role="img"
          aria-label="九州大地图与百世足迹"
        >
          <defs>
            <radialGradient id="jz-paper-vignette" cx="50%" cy="48%" r="65%">
              <stop offset="0%" stopColor="var(--accent-gold)" stopOpacity="0.06" />
              <stop offset="100%" stopColor="var(--bg-page)" stopOpacity="0.48" />
            </radialGradient>
            <radialGradient id="jz-vortex" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--accent-jade)" stopOpacity="0.32" />
              <stop offset="65%" stopColor="var(--accent-jade)" stopOpacity="0.08" />
              <stop offset="100%" stopColor="var(--accent-jade)" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="jz-flame" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--accent-seal)" stopOpacity="0.3" />
              <stop offset="100%" stopColor="var(--accent-seal)" stopOpacity="0" />
            </radialGradient>
            <radialGradient id="jz-frost" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="var(--story-artifact)" stopOpacity="0.22" />
              <stop offset="100%" stopColor="var(--story-artifact)" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Background wash */}
          <rect x="0" y="0" width="600" height="470" fill="var(--bg-surface)" />
          <rect x="0" y="0" width="600" height="470" fill="url(#jz-paper-vignette)" />

          {/* Subtle scroll inner border */}
          <rect
            x="10"
            y="10"
            width="580"
            height="450"
            rx="10"
            fill="none"
            stroke="var(--accent-gold-border)"
            strokeWidth="1.2"
          />
          <rect
            x="15"
            y="15"
            width="570"
            height="440"
            rx="7"
            fill="none"
            stroke="var(--border-subtle)"
            strokeWidth="0.7"
          />

          {/* Faint grid latitude/longitude scroll lines */}
          <g stroke="var(--border-subtle)" strokeWidth="0.6" strokeDasharray="3 6" opacity="0.7">
            <line x1="15" y1="138" x2="585" y2="138" />
            <line x1="15" y1="262" x2="585" y2="262" />
            <line x1="15" y1="378" x2="585" y2="378" />
            <line x1="196" y1="15" x2="196" y2="455" />
            <line x1="392" y1="15" x2="392" y2="455" />
          </g>

          {/* Elemental ambient glows for four-extremes */}
          <circle cx="92" cy="88" r="56" fill="url(#jz-frost)" />
          <circle cx="248" cy="414" r="58" fill="url(#jz-flame)" />
          <circle cx="518" cy="340" r="64" fill="url(#jz-vortex)" />

          {/* Region Ink-wash silhouettes */}
          {JIUZHOU_REGIONS.map((region) => {
            const isCurrentRegion = footprints.currentRegionId === region.id;
            const isSelectedRegion =
              (selected?.type === 'region' && selected.item.id === region.id) ||
              (selected?.type === 'landmark' && selected.item.regionId === region.id);
            return (
              <g
                key={region.id}
                onClick={() => setSelected({ type: 'region', item: region })}
                style={{ cursor: 'pointer' }}
              >
                <path
                  d={region.path}
                  fill={isSelectedRegion ? 'var(--accent-gold)' : 'var(--text-muted)'}
                  fillOpacity={isSelectedRegion ? 0.14 : isCurrentRegion ? 0.1 : 0.055}
                  stroke={
                    isSelectedRegion
                      ? 'var(--accent-gold)'
                      : isCurrentRegion
                        ? 'var(--accent-gold-border)'
                        : 'var(--border-subtle)'
                  }
                  strokeWidth={isSelectedRegion ? 1.5 : 1}
                  strokeDasharray={region.id === 'yinmai' ? '4 3' : undefined}
                />
              </g>
            );
          })}

          {/* Extra contours for South Volcano, West Desert, East Sea */}
          <g
            onClick={() => setSelected({ type: 'region', item: REGION_BY_ID.haiwai })}
            style={{ cursor: 'pointer' }}
          >
            {/* West Desert / 太虚古墟 */}
            <path
              d="M28,186 C64,174 96,198 100,248 C96,296 72,334 38,324 C18,308 16,232 28,186 Z"
              fill="var(--text-muted)"
              fillOpacity={selected?.item && ('regionId' in selected.item ? selected.item.regionId === 'haiwai' : selected.item.id === 'haiwai') ? 0.1 : 0.05}
              stroke="var(--border-subtle)"
              strokeWidth="0.9"
              strokeDasharray="3 4"
            />
            {/* South Volcano / 焚天炎脉 */}
            <path
              d="M174,386 C214,368 294,370 326,396 C334,424 300,446 244,444 C192,442 162,418 174,386 Z"
              fill="var(--accent-seal)"
              fillOpacity="0.065"
              stroke="var(--accent-seal)"
              strokeOpacity="0.25"
              strokeWidth="0.9"
              strokeDasharray="3 4"
            />
            {/* East Sea Vortex rings / 葬仙海眼 */}
            <g opacity="0.55">
              <circle cx="518" cy="344" r="32" fill="none" stroke="var(--accent-jade)" strokeWidth="0.9" strokeDasharray="6 5" />
              <circle cx="518" cy="344" r="21" fill="none" stroke="var(--accent-jade)" strokeWidth="0.8" strokeDasharray="4 4" />
              <circle cx="518" cy="344" r="11" fill="none" stroke="var(--accent-jade)" strokeWidth="0.7" />
            </g>
          </g>

          {/* Ink Mountain Ridges & Decorative Scenery */}
          <g fill="none" stroke="var(--mountain-near)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            {/* Northern mountains */}
            <path d="M180,98 L194,82 L208,96 L220,86 L234,98" opacity="0.85" />
            {/* Central peak lines */}
            <path d="M294,234 L310,214 L326,236" opacity="0.9" />
            <path d="M222,250 L234,236 L246,250" opacity="0.7" />
            {/* Qingzhou rolling hills */}
            <path d="M412,248 Q428,232 444,248 Q460,236 476,250" opacity="0.75" />
            {/* Southern volcano peak */}
            <path d="M228,408 L244,390 L252,390 L268,408" stroke="var(--accent-seal)" strokeOpacity="0.45" />
          </g>

          {/* Great Wall / 镇妖关 Fortification Line */}
          <path
            d="M174,116 Q256,128 334,104 Q376,94 406,102"
            fill="none"
            stroke="var(--accent-gold)"
            strokeWidth="2.2"
            strokeOpacity="0.42"
            strokeDasharray="6 3"
          />

          {/* Flowing Ink River (Zhongzhou -> Qingzhou -> East Sea) */}
          <path
            d="M272,226 C308,242 330,290 368,298 C406,306 436,318 476,328"
            fill="none"
            stroke="var(--story-artifact)"
            strokeWidth="1.4"
            strokeOpacity="0.28"
            strokeLinecap="round"
          />

          {/* Spatial Rift marks by 太虚古墟 */}
          <g stroke="var(--accent-gold)" strokeOpacity="0.32" strokeWidth="1" strokeLinecap="round">
            <path d="M42,232 L54,242 L48,254" fill="none" />
            <path d="M72,238 L82,226" fill="none" />
          </g>

          {/* Faint Ink Cloud Curls */}
          <g fill="none" stroke="var(--cloud-stroke)" strokeWidth="1.1" strokeLinecap="round">
            <path d="M460,72 Q472,62 486,70 Q498,64 508,74" />
            <path d="M44,360 Q58,350 72,358 Q84,352 94,362" />
            <path d="M352,422 Q366,412 380,420 Q392,414 402,424" />
          </g>

          {/* Ancient Red Stamp Title inside SVG */}
          <g transform="translate(30, 28)">
            <rect
              x="0"
              y="0"
              width="24"
              height="68"
              rx="3"
              fill="var(--seal-ink-bg)"
              stroke="var(--seal-ink)"
              strokeWidth="1.1"
              opacity="0.92"
            />
            <text
              x="12"
              y="18"
              textAnchor="middle"
              fill="var(--seal-ink)"
              fontSize="12"
              fontWeight="700"
              style={{ fontFamily: 'serif' }}
            >
              九
            </text>
            <text
              x="12"
              y="33"
              textAnchor="middle"
              fill="var(--seal-ink)"
              fontSize="12"
              fontWeight="700"
              style={{ fontFamily: 'serif' }}
            >
              州
            </text>
            <text
              x="12"
              y="48"
              textAnchor="middle"
              fill="var(--seal-ink)"
              fontSize="12"
              fontWeight="700"
              style={{ fontFamily: 'serif' }}
            >
              舆
            </text>
            <text
              x="12"
              y="63"
              textAnchor="middle"
              fill="var(--seal-ink)"
              fontSize="12"
              fontWeight="700"
              style={{ fontFamily: 'serif' }}
            >
              图
            </text>
          </g>

          {/* Compass Rose (bottom-right) */}
          <g transform="translate(542, 412)" opacity="0.72">
            <circle cx="0" cy="0" r="20" fill="none" stroke="var(--accent-gold-border)" strokeWidth="0.9" />
            <polygon points="0,-16 3.5,-3 0,-5 -3.5,-3" fill="var(--accent-seal)" />
            <polygon points="0,16 3.5,3 0,5 -3.5,3" fill="var(--text-muted)" opacity="0.65" />
            <line x1="-14" y1="0" x2="14" y2="0" stroke="var(--accent-gold-border)" strokeWidth="0.8" />
            <text x="0" y="-23" textAnchor="middle" fill="var(--accent-gold)" fontSize="9" style={{ fontFamily: 'serif' }}>
              北
            </text>
            <text x="0" y="30" textAnchor="middle" fill="var(--text-muted)" fontSize="8" style={{ fontFamily: 'serif' }}>
              南
            </text>
          </g>

          {/* Region Labels */}
          {JIUZHOU_REGIONS.map((region) => (
            <text
              key={`lbl-${region.id}`}
              x={region.labelX}
              y={region.labelY}
              textAnchor="middle"
              fill="var(--accent-gold)"
              fillOpacity={footprints.currentRegionId === region.id ? 0.96 : 0.7}
              fontSize="11"
              fontWeight="700"
              letterSpacing="2"
              style={{ fontFamily: 'serif', cursor: 'pointer' }}
              onClick={() => setSelected({ type: 'region', item: region })}
            >
              {region.name === '海外仙岛与极西荒漠' ? '海外·极西荒漠' : region.shortName}
            </text>
          ))}

          {/* Landmark Markers */}
          {JIUZHOU_LANDMARKS.map((lm) => {
            const isCurrent = footprints.currentLandmarkId === lm.id;
            const isVisited = footprints.visitedLandmarkIds.has(lm.id);
            const deathLives = footprints.deathLivesByLandmark.get(lm.id) ?? [];
            const isSelected = selected?.type === 'landmark' && selected.item.id === lm.id;
            const lx = lm.x + (lm.labelDx ?? 0);
            const ly = lm.y + (lm.labelDy ?? 18);

            return (
              <g
                key={lm.id}
                data-testid={`map-landmark-${lm.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  setSelected({ type: 'landmark', item: lm });
                }}
                style={{ cursor: 'pointer' }}
              >
                {/* Current location pulsing halo */}
                {isCurrent && (
                  <>
                    <circle
                      cx={lm.x}
                      cy={lm.y}
                      r="14"
                      fill="var(--accent-gold)"
                      opacity="0.22"
                      className="map-current-pulse"
                      style={{ transformOrigin: `${lm.x}px ${lm.y}px` }}
                    />
                    <circle
                      cx={lm.x}
                      cy={lm.y}
                      r="10"
                      fill="none"
                      stroke="var(--accent-gold)"
                      strokeWidth="1.2"
                      opacity="0.85"
                    />
                  </>
                )}

                {/* Selection ring */}
                {isSelected && (
                  <circle
                    cx={lm.x}
                    cy={lm.y}
                    r="11.5"
                    fill="none"
                    stroke="var(--text-primary)"
                    strokeWidth="1.1"
                    strokeDasharray="3 2"
                    opacity="0.85"
                  />
                )}

                {/* Larger invisible touch target for mobile */}
                <circle cx={lm.x} cy={lm.y} r="18" fill="transparent" />

                {/* Marker glyph */}
                {deathLives.length > 0 ? (
                  <g transform={`translate(${lm.x - 6}, ${lm.y - 7})`}>
                    <rect
                      x="0"
                      y="0"
                      width="12"
                      height="14"
                      rx="2"
                      fill={isCurrent ? 'var(--accent-gold)' : 'var(--accent-seal-soft)'}
                      stroke="var(--accent-seal)"
                      strokeWidth="1.2"
                    />
                    <text
                      x="6"
                      y="10.5"
                      textAnchor="middle"
                      fill={isCurrent ? 'var(--accent-gold-ink)' : 'var(--accent-seal)'}
                      fontSize="8.5"
                      fontWeight="700"
                      style={{ fontFamily: 'serif' }}
                    >
                      碑
                    </text>
                  </g>
                ) : (
                  <circle
                    cx={lm.x}
                    cy={lm.y}
                    r={isCurrent ? 6 : isVisited ? 5 : 4.2}
                    fill={
                      isCurrent
                        ? 'var(--accent-gold)'
                        : isVisited
                          ? 'var(--accent-seal)'
                          : 'var(--bg-surface-2)'
                    }
                    stroke={
                      isCurrent
                        ? 'var(--text-primary)'
                        : isVisited
                          ? 'var(--accent-seal)'
                          : 'var(--text-secondary)'
                    }
                    strokeWidth={isCurrent ? 1.5 : 1.1}
                  />
                )}

                {/* Label with subtle backing stroke for legibility */}
                <text
                  x={lx}
                  y={ly}
                  textAnchor={lm.textAnchor ?? 'middle'}
                  fill={isCurrent || isSelected ? 'var(--text-primary)' : 'var(--text-secondary)'}
                  fontSize={isCurrent || isSelected ? '11.5' : '10.5'}
                  fontWeight={isCurrent || isSelected ? '700' : '500'}
                  stroke="var(--bg-surface)"
                  strokeWidth="3.2"
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  style={{ fontFamily: 'serif' }}
                >
                  {lm.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected Landmark / Region Floating Info Card */}
      {selected && (
        <div
          data-testid="map-detail-card"
          className="scroll-card rounded-2xl p-3.5 space-y-2.5 border border-[var(--accent-gold-border)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="text-sm font-bold text-[var(--text-primary)] font-serif">
                  {selected.item.name}
                </h3>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${RISK_BADGE_CLASS[selected.item.risk]}`}
                >
                  {selected.item.risk}
                </span>
                {selected.type === 'landmark' && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] bg-[var(--bg-surface-2)] text-[var(--text-muted)]">
                    {KIND_LABEL[selected.item.kind]}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                {selected.type === 'landmark' &&
                  footprints.currentLandmarkId === selected.item.id && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-semibold">
                      你当前所在位置
                    </span>
                  )}
                {selected.type === 'region' &&
                  footprints.currentRegionId === selected.item.id && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-semibold">
                      当前所属大域
                    </span>
                  )}
                {selected.type === 'landmark' &&
                  footprints.visitedLandmarkIds.has(selected.item.id) && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-[var(--accent-seal-soft)] text-[var(--accent-seal)] font-medium">
                      <Footprints className="w-2.5 h-2.5" />
                      曾留足迹
                    </span>
                  )}
                {selectedDeathLives.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full border border-[var(--accent-seal)]/40 bg-[var(--accent-seal-soft)] text-[var(--accent-seal)] font-semibold">
                    前世陨落：第 {selectedDeathLives.join('、')} 世
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
              aria-label="收起地点简介"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {selected.item.summary}
          </p>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-[var(--text-muted)]">典型势力：</span>
              {selected.item.factions.map((fac) => (
                <span
                  key={fac}
                  className="px-1.5 py-0.5 rounded bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[10px] text-[var(--text-secondary)]"
                >
                  {fac}
                </span>
              ))}
            </div>
            <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--accent-seal-soft)]/60 border border-[var(--accent-seal)]/20 text-[10.5px] text-[var(--text-secondary)] leading-snug">
              <ShieldAlert className="w-3.5 h-3.5 text-[var(--accent-seal)] shrink-0 mt-0.5" />
              <span>{selected.item.riskNote}</span>
            </div>
          </div>

          {onTravelTo && (
            <button
              type="button"
              data-testid="map-travel-btn"
              onClick={() => onTravelTo(selected.item.name)}
              className="w-full py-2.5 px-3 rounded-xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition"
            >
              <Navigation className="w-3.5 h-3.5 shrink-0" />
              启程前往「{selected.item.name}」
            </button>
          )}
        </div>
      )}

      {/* Compact Region Quick Filter Pills */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {JIUZHOU_REGIONS.map((r) => {
          const active =
            (selected?.type === 'region' && selected.item.id === r.id) ||
            (selected?.type === 'landmark' && selected.item.regionId === r.id);
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelected({ type: 'region', item: r })}
              className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] border transition ${
                active
                  ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-bold'
                  : 'border-[var(--glass-border)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
              }`}
            >
              {r.shortName}
            </button>
          );
        })}
      </div>
    </div>
  );
};
