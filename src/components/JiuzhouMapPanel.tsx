import React, { useMemo, useRef, useState } from 'react';
import { Compass, Footprints, MapPin, ShieldAlert, Navigation, X } from 'lucide-react';
import {
  extractFootprintsFromSave,
  resolveLocationMatch,
  JIUZHOU_LANDMARKS,
  JIUZHOU_REGIONS,
  REGION_BY_ID,
  type JiuzhouLandmark,
  type JiuzhouRegion,
  type JiuzhouRiskLevel,
} from '../data/jiuzhouMap';
import { effectiveRegionRisk } from '../services/dynamicMap';
import { calamityRegionName, calamityStageLabel, sanitizeWorldCalamity } from '../services/worldCalamity';
import type {
  CharacterState,
  DynamicMapLandmark,
  MapRegionOverride,
  NpcProfile,
  PastLifeRecord,
  WorldCalamity,
  WorldEvent,
} from '../types/game';

interface Props {
  state: CharacterState;
  pastLives: PastLifeRecord[];
  codexLandmarkIds?: string[];
  dynamicLandmarks?: DynamicMapLandmark[];
  mapRegionOverrides?: MapRegionOverride[];
  activeCalamity?: WorldCalamity | null;
  worldEvents?: WorldEvent[];
  npcs?: NpcProfile[];
  onTravelTo?: (destinationName: string) => void;
}


function pinAnchor(
  location: string,
  dynamic: DynamicMapLandmark[]
): { x: number; y: number } | null {
  const text = String(location || '').trim();
  if (!text) return null;
  const dyn = dynamic.find((lm) => text.includes(lm.name) || lm.name.includes(text));
  if (dyn) return { x: dyn.x, y: dyn.y };
  const fixed = JIUZHOU_LANDMARKS.find((lm) => lm.name && (text.includes(lm.name) || lm.matchKeywords.some((kw) => kw.length >= 2 && text.includes(kw))));
  if (fixed) return { x: fixed.x, y: fixed.y };
  const hit = resolveLocationMatch(text);
  if (hit.landmark) return { x: hit.landmark.x, y: hit.landmark.y };
  if (hit.region) return { x: hit.region.labelX, y: hit.region.labelY };
  return null;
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
  dynamicLandmarks = [],
  mapRegionOverrides = [],
  activeCalamity = null,
  worldEvents = [],
  npcs = [],
  onTravelTo,
}) => {
  const footprints = useMemo(
    () => extractFootprintsFromSave(state, pastLives, codexLandmarkIds),
    [state, pastLives, codexLandmarkIds]
  );

  const [selected, setSelected] = useState<
    | { type: 'landmark'; item: JiuzhouLandmark }
    | { type: 'dynamic'; item: DynamicMapLandmark }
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


  const dynamicList = Array.isArray(dynamicLandmarks) ? dynamicLandmarks : [];
  const overlayByFixedName = useMemo(() => {
    const map = new Map<string, DynamicMapLandmark>();
    for (const lm of dynamicList) {
      const fixed = JIUZHOU_LANDMARKS.find((f) => f.name === lm.name || lm.id === `dyn-fixed-${f.id}`);
      if (fixed) map.set(fixed.id, lm);
    }
    return map;
  }, [dynamicList]);
  const drawnDynamic = dynamicList.filter(
    (lm) => !JIUZHOU_LANDMARKS.some((f) => f.name === lm.name || lm.id === `dyn-fixed-${f.id}`)
  );

  const [view, setView] = useState({ scale: 1, tx: 0, ty: 0 });
  const [focusedRegionId, setFocusedRegionId] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{ moved: boolean; pinchDist: number; lastX: number; lastY: number }>({
    moved: false,
    pinchDist: 0,
    lastX: 0,
    lastY: 0,
  });

  const clientToSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / Math.max(1, rect.width)) * 600,
      y: ((clientY - rect.top) / Math.max(1, rect.height)) * 470,
    };
  };

  const clampView = (scale: number, tx: number, ty: number) => {
    const nextScale = Math.min(4.2, Math.max(1, scale));
    const minTx = 600 - 600 * nextScale - 40;
    const minTy = 470 - 470 * nextScale - 40;
    return {
      scale: nextScale,
      tx: Math.min(40, Math.max(minTx, tx)),
      ty: Math.min(40, Math.max(minTy, ty)),
    };
  };

  const zoomAt = (factor: number, cx = 300, cy = 235) => {
    setView((prev) => {
      const nextScale = Math.min(4.2, Math.max(1, prev.scale * factor));
      const k = nextScale / prev.scale;
      return clampView(nextScale, cx - (cx - prev.tx) * k, cy - (cy - prev.ty) * k);
    });
  };

  const resetView = () => {
    setFocusedRegionId(null);
    setView({ scale: 1, tx: 0, ty: 0 });
  };

  const focusRegion = (regionId: JiuzhouRegion['id']) => {
    const boxes: Record<string, { x: number; y: number; w: number; h: number }> = {
      beijiang: { x: 150, y: 16, w: 280, h: 140 },
      zhongzhou: { x: 180, y: 128, w: 240, h: 210 },
      qingzhou: { x: 328, y: 138, w: 200, h: 246 },
      yinmai: { x: 86, y: 142, w: 136, h: 236 },
      haiwai: { x: 8, y: 28, w: 584, h: 430 },
    };
    const box = boxes[regionId];
    const scale = Math.min(4.2, Math.max(1.15, Math.min(600 / box.w, 470 / box.h) * 0.9));
    const tx = (600 - box.w * scale) / 2 - box.x * scale;
    const ty = (470 - box.h * scale) / 2 - box.y * scale;
    setFocusedRegionId(regionId);
    setView(clampView(scale, tx, ty));
  };

  const onMapPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 1) {
      gestureRef.current.moved = false;
      gestureRef.current.lastX = e.clientX;
      gestureRef.current.lastY = e.clientY;
    }
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      gestureRef.current.pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      gestureRef.current.moved = true;
    }
  };

  const onMapPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size >= 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const prev = gestureRef.current.pinchDist || dist;
      if (prev > 0 && Math.abs(dist - prev) > 0.5) {
        const mid = clientToSvg((pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2);
        zoomAt(dist / prev, mid.x, mid.y);
      }
      gestureRef.current.pinchDist = dist;
      gestureRef.current.moved = true;
      return;
    }
    const dx = e.clientX - gestureRef.current.lastX;
    const dy = e.clientY - gestureRef.current.lastY;
    if (Math.hypot(dx, dy) > 4) gestureRef.current.moved = true;
    if (!gestureRef.current.moved) return;
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const sx = (dx / Math.max(1, rect.width)) * 600;
    const sy = (dy / Math.max(1, rect.height)) * 470;
    gestureRef.current.lastX = e.clientX;
    gestureRef.current.lastY = e.clientY;
    setView((prev) => clampView(prev.scale, prev.tx + sx, prev.ty + sy));
  };

  const onMapPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) gestureRef.current.pinchDist = 0;
  };

  const guardClick = (fn: () => void) => {
    if (gestureRef.current.moved) return;
    fn();
  };


  const detailRisk: JiuzhouRiskLevel = (() => {
    if (!selected) return '中险';
    if (selected.type === 'region') return effectiveRegionRisk(selected.item.id, mapRegionOverrides);
    if (selected.type === 'dynamic') {
      return selected.item.risk ?? effectiveRegionRisk(selected.item.regionId, mapRegionOverrides);
    }
    const overlay = overlayByFixedName.get(selected.item.id);
    return overlay?.risk ?? selected.item.risk;
  })();

  const selectedPlaceName = selected?.item.name ?? '';
  const selectedRegionId =
    selected?.type === 'region'
      ? selected.item.id
      : selected?.type === 'dynamic'
        ? selected.item.regionId
        : selected?.type === 'landmark'
          ? selected.item.regionId
          : null;

  const placeMatches = (location: string | undefined, placeName: string, regionId: string | null) => {
    const loc = String(location || '').trim();
    if (!loc) return false;
    if (placeName && (loc.includes(placeName) || placeName.includes(loc))) return true;
    if (selected?.type === 'region' && regionId) {
      const hit = resolveLocationMatch(loc);
      return hit.region?.id === regionId || hit.landmark?.regionId === regionId;
    }
    return false;
  };

  const hereEvents = (worldEvents ?? []).filter(
    (ev) => ev.status === 'active' && placeMatches(ev.location, selectedPlaceName, selectedRegionId)
  );
  const hereNpcs = (npcs ?? []).filter(
    (n) => n.status === 'alive' && placeMatches(n.location, selectedPlaceName, selectedRegionId)
  );
  const changeNotes: string[] = [];
  if (selected?.type === 'dynamic' && selected.item.summary) changeNotes.push(selected.item.summary);
  if (selected?.type === 'landmark') {
    const overlay = overlayByFixedName.get(selected.item.id);
    if (overlay?.summary) changeNotes.push(overlay.summary);
    if (overlay?.status === 'ruined') changeNotes.push('已成废墟');
    if (overlay?.status === 'boom') changeNotes.push('繁华兴盛');
  }
  if (selectedRegionId) {
    const ov = (mapRegionOverrides ?? []).find((o) => o.regionId === selectedRegionId);
    if (ov?.statusNote) changeNotes.push(ov.statusNote);
  }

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
          ref={svgRef}
          viewBox="0 0 600 470"
          className="w-full h-auto block select-none"
          style={{ touchAction: 'none' }}
          role="img"
          aria-label="九州大地图与百世足迹"
          onPointerDown={onMapPointerDown}
          onPointerMove={onMapPointerMove}
          onPointerUp={onMapPointerUp}
          onPointerCancel={onMapPointerUp}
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
          <g
            style={{
              transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`,
              transition: 'transform 420ms ease',
              transformOrigin: '0 0',
            }}
          >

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
                onClick={() => guardClick(() => { setSelected({ type: 'region', item: region }); focusRegion(region.id); })}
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
            onClick={() => guardClick(() => { setSelected({ type: 'region', item: REGION_BY_ID.haiwai }); focusRegion('haiwai'); })}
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
              onClick={() => guardClick(() => { setSelected({ type: 'region', item: region }); focusRegion(region.id); })}
            >
              {region.name === '海外仙岛与极西荒漠' ? '海外·极西荒漠' : region.shortName}
            </text>
          ))}

          {/* 纪元大劫：受波及大州的脉冲「劫」字标记 */}
          {(() => {
            const cal = activeCalamity ? sanitizeWorldCalamity(activeCalamity) : null;
            if (!cal) return null;
            return JIUZHOU_REGIONS.filter((region) => cal.regionId === 'all' || cal.regionId === region.id).map((region) => (
              <g
                key={'cal-' + region.id}
                data-testid={'map-calamity-' + region.id}
                transform={'translate(' + (region.labelX + 30) + ', ' + (region.labelY - 14) + ')'}
                style={{ cursor: 'pointer' }}
                onClick={() => guardClick(() => { setSelected({ type: 'region', item: region }); focusRegion(region.id); })}
              >
                <circle className="map-calamity-pulse" r="11" fill="var(--accent-seal)" opacity="0.35" />
                <rect x="-8" y="-8" width="16" height="16" rx="3" fill="var(--accent-seal)" stroke="var(--accent-gold-border)" strokeWidth="0.8" />
                <text y="4" textAnchor="middle" fill="#fff" fontSize="10" fontWeight="700" style={{ fontFamily: 'serif' }}>劫</text>
              </g>
            ));
          })()}

          {/* Landmark Markers */}
          {JIUZHOU_LANDMARKS.map((lm) => {
            const isCurrent = footprints.currentLandmarkId === lm.id;
            const isVisited = footprints.visitedLandmarkIds.has(lm.id);
            const deathLives = footprints.deathLivesByLandmark.get(lm.id) ?? [];
            const isSelected = selected?.type === 'landmark' && selected.item.id === lm.id;
            const overlay = overlayByFixedName.get(lm.id);
            const lx = lm.x + (lm.labelDx ?? 0);
            const ly = lm.y + (lm.labelDy ?? 18);

            return (
              <g
                key={lm.id}
                data-testid={`map-landmark-${lm.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  guardClick(() => setSelected({ type: 'landmark', item: lm }));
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

                {overlay?.status === 'ruined' && (
                  <rect
                    x={lm.x - 7}
                    y={lm.y - 7}
                    width="14"
                    height="14"
                    rx="1.5"
                    fill="none"
                    stroke="var(--text-muted)"
                    strokeWidth="1.3"
                    strokeDasharray="2 1.6"
                    transform={`rotate(45 ${lm.x} ${lm.y})`}
                  />
                )}
                {overlay?.status === 'boom' && (
                  <circle cx={lm.x} cy={lm.y} r="9" fill="none" stroke="var(--accent-gold)" strokeWidth="1.4" />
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
        
          {/* Story-grown dynamic landmarks */}
          {drawnDynamic.map((lm) => {
            const isSelected = selected?.type === 'dynamic' && selected.item.id === lm.id;
            const ruined = lm.status === 'ruined';
            const relic = lm.kind === 'past_relic' || lm.isPastLifeTrace;
            const boom = lm.status === 'boom';
            const fill = ruined
              ? 'var(--text-muted)'
              : relic
                ? 'var(--accent-seal-soft)'
                : boom
                  ? 'var(--accent-gold)'
                  : 'var(--accent-jade)';
            const stroke = ruined
              ? 'var(--text-secondary)'
              : relic
                ? 'var(--accent-seal)'
                : 'var(--accent-jade)';
            return (
              <g
                key={lm.id}
                data-testid={`map-dynamic-${lm.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  guardClick(() => setSelected({ type: 'dynamic', item: lm }));
                }}
                style={{ cursor: 'pointer' }}
              >
                <circle cx={lm.x} cy={lm.y} r="16" fill="transparent" />
                {isSelected && (
                  <circle cx={lm.x} cy={lm.y} r="11" fill="none" stroke="var(--text-primary)" strokeWidth="1.1" strokeDasharray="3 2" />
                )}
                {relic ? (
                  <g transform={`translate(${lm.x - 6}, ${lm.y - 7})`}>
                    <rect x="0" y="0" width="12" height="14" rx="2" fill="var(--accent-seal-soft)" stroke="var(--accent-seal)" strokeWidth="1.1" />
                    <text x="6" y="10.5" textAnchor="middle" fill="var(--accent-seal)" fontSize="8" fontWeight="700" style={{ fontFamily: 'serif' }}>迹</text>
                  </g>
                ) : ruined ? (
                  <rect
                    x={lm.x - 4.5}
                    y={lm.y - 4.5}
                    width="9"
                    height="9"
                    rx="1"
                    fill={fill}
                    stroke={stroke}
                    strokeWidth="1.1"
                    strokeDasharray="2 1.5"
                    transform={`rotate(45 ${lm.x} ${lm.y})`}
                  />
                ) : (
                  <polygon
                    points={`${lm.x},${lm.y - 5.5} ${lm.x + 5},${lm.y} ${lm.x},${lm.y + 5.5} ${lm.x - 5},${lm.y}`}
                    fill={fill}
                    stroke={boom ? 'var(--accent-gold)' : stroke}
                    strokeWidth="1.1"
                  />
                )}
                <text
                  x={lm.x}
                  y={lm.y + 16}
                  textAnchor="middle"
                  fill={isSelected ? 'var(--text-primary)' : 'var(--text-secondary)'}
                  fontSize={focusedRegionId && focusedRegionId !== lm.regionId ? '8' : '9.5'}
                  fontWeight={isSelected ? '700' : '500'}
                  stroke="var(--bg-surface)"
                  strokeWidth="3"
                  paintOrder="stroke"
                  opacity={focusedRegionId && focusedRegionId !== lm.regionId ? 0.35 : 1}
                  style={{ fontFamily: 'serif' }}
                >
                  {lm.name.length > 8 ? `${lm.name.slice(0, 8)}…` : lm.name}
                </text>
              </g>
            );
          })}

          {/* Live event and NPC pins */}
          {(worldEvents ?? [])
            .filter((ev) => ev && ev.status === 'active')
            .map((ev) => {
              const anchor = pinAnchor(ev.location, drawnDynamic);
              if (!anchor) return null;
              const gold = ev.category === 'opportunity' || ev.category === 'commission';
              return (
                <g key={`ev-${ev.id}`} pointerEvents="none">
                  <circle
                    cx={anchor.x + 8}
                    cy={anchor.y - 8}
                    r="4.2"
                    fill={gold ? 'var(--accent-gold)' : 'var(--accent-seal)'}
                    className="map-current-pulse"
                    opacity="0.9"
                  />
                </g>
              );
            })}
          {(npcs ?? [])
            .filter((n) => n && n.status === 'alive' && typeof n.location === 'string' && n.location.trim())
            .slice(0, 12)
            .map((n) => {
              const anchor = pinAnchor(n.location || '', drawnDynamic);
              if (!anchor) return null;
              return (
                <circle
                  key={`npc-${n.id}`}
                  cx={anchor.x - 8}
                  cy={anchor.y - 7}
                  r="3.2"
                  fill="#e0b84a"
                  stroke="var(--bg-surface)"
                  strokeWidth="0.8"
                  pointerEvents="none"
                />
              );
            })}
          </g>
        </svg>
        <div className="absolute right-2 bottom-2 flex flex-col gap-1">
          <button type="button" aria-label="放大地图" onClick={() => zoomAt(1.25)} className="w-7 h-7 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--bg-surface)]/90 text-[var(--text-primary)] text-sm font-bold leading-none">+</button>
          <button type="button" aria-label="缩小地图" onClick={() => zoomAt(0.8)} className="w-7 h-7 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--bg-surface)]/90 text-[var(--text-primary)] text-sm font-bold leading-none">−</button>
          <button type="button" aria-label="复原地图" onClick={resetView} className="px-1.5 h-7 rounded-lg border border-[var(--accent-gold-border)] bg-[var(--bg-surface)]/90 text-[var(--text-secondary)] text-[10px] font-bold">复原</button>
        </div>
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
                  className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${RISK_BADGE_CLASS[detailRisk]}`}
                >
                  {detailRisk}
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

          {(() => {
            const cal = activeCalamity ? sanitizeWorldCalamity(activeCalamity) : null;
            if (!cal || !selectedRegionId) return null;
            if (cal.regionId !== 'all' && cal.regionId !== selectedRegionId) return null;
            return (
              <div data-testid="map-calamity-detail" className="rounded-xl border border-[var(--accent-seal)]/40 bg-[var(--accent-seal-soft)]/40 px-2.5 py-2 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-1.5 py-0.5 rounded bg-[var(--accent-seal)] text-white text-[10px] font-bold">纪元大劫</span>
                  <span className="px-1.5 py-0.5 rounded border border-[var(--accent-seal)]/40 text-[var(--accent-seal)] text-[10px] font-bold">{calamityStageLabel(cal.stage)}</span>
                  <span className="text-[11px] font-bold text-[var(--text-primary)] break-words">{cal.title}</span>
                </div>
                <div className="text-[10.5px] text-[var(--text-secondary)]">波及：{calamityRegionName(cal.regionId)} · 始于玄历{cal.startedYear}年</div>
                {cal.summary && <div className="text-[10.5px] leading-snug text-[var(--text-secondary)] break-words">现状：{cal.summary}</div>}
                {cal.impactNote && <div className="text-[10.5px] leading-snug text-[var(--text-secondary)] break-words">世局影响：{cal.impactNote}</div>}
              </div>
            );
          })()}

          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-[var(--text-muted)]">典型势力：</span>
              {(selected.type === 'dynamic' ? [] : selected.item.factions).map((fac) => (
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
              <span>{selected.type === 'dynamic' ? (selected.item.summary || '剧情中新出现的地点。') : selected.item.riskNote}</span>
            </div>
          </div>


          <div className="space-y-1.5 text-[10.5px] leading-snug">
            <div>
              <div className="font-semibold text-[var(--text-primary)]">当前在此的活跃事件</div>
              {hereEvents.length === 0 ? (
                <div className="text-[var(--text-muted)]">暂无</div>
              ) : (
                hereEvents.map((ev) => (
                  <div key={ev.id} className="text-[var(--text-secondary)]">· {ev.title}</div>
                ))
              )}
            </div>
            <div>
              <div className="font-semibold text-[var(--text-primary)]">已知在此的故人</div>
              {hereNpcs.length === 0 ? (
                <div className="text-[var(--text-muted)]">暂无</div>
              ) : (
                hereNpcs.map((n) => (
                  <div key={n.id} className="text-[var(--text-secondary)]">· {n.name}{n.location ? `（${n.location}）` : ''}</div>
                ))
              )}
            </div>
            <div>
              <div className="font-semibold text-[var(--text-primary)]">跨世变迁备注</div>
              {changeNotes.length === 0 ? (
                <div className="text-[var(--text-muted)]">暂无</div>
              ) : (
                Array.from(new Set(changeNotes)).map((note) => (
                  <div key={note} className="text-[var(--text-secondary)]">· {note}</div>
                ))
              )}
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
        <button
          type="button"
          onClick={resetView}
          className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] border transition ${
            !focusedRegionId
              ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-bold'
              : 'border-[var(--glass-border)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
          }`}
        >
          九州总览
        </button>
        {JIUZHOU_REGIONS.map((r) => {
          const active =
            (selected?.type === 'region' && selected.item.id === r.id) ||
            (selected?.type === 'landmark' && selected.item.regionId === r.id);
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setSelected({ type: 'region', item: r });
                focusRegion(r.id);
              }}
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
