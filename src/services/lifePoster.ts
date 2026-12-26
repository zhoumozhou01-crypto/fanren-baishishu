import { RATING_META } from '../data/worldRules';
import type { RatingGrade } from '../types/game';
import { formatWorldYear } from './chronicle';
import { getPortrait } from './portraitDb';

export type PosterTheme = 'paper' | 'ink';

export interface LifePosterInput {
  lifeNumber: number;
  name: string;
  origin?: string;
  finalRealm: string;
  finalAge: number;
  worldYear?: number;
  rating: RatingGrade;
  pointsEarned: number;
  summary: string;
  causeOfDeath?: string;
  tags?: string[];
  portraitKey?: string;
  portraitDataUrl?: string | null;
  /** AI 专属判词（4 句，可选；没有时沿用原有卷尾本地文案） */
  epitaphPoem?: string;
  /** AI 百年后江湖野史（可选） */
  folkLegend?: string;
}

export interface RenderedLifePoster {
  dataUrl: string;
  blob: Blob;
  width: number;
  height: number;
}

interface Palette {
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  cardBg: string;
  cardBorder: string;
  frameOuter: string;
  frameInner: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  gold: string;
  goldBright: string;
  goldSoftBg: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
  mountainFar: string;
  mountainNear: string;
  grainLight: string;
  grainDark: string;
  sealRed: string;
  sealBg: string;
  emblemBgTop: string;
  emblemBgBottom: string;
  emblemInk: string;
}

const PALETTES: Record<PosterTheme, Palette> = {
  paper: {
    bgTop: '#f7f0e2',
    bgMid: '#efe3cb',
    bgBottom: '#e5d4b3',
    cardBg: 'rgba(255, 250, 240, 0.62)',
    cardBorder: 'rgba(154, 109, 36, 0.34)',
    frameOuter: '#8f6524',
    frameInner: 'rgba(143, 101, 36, 0.45)',
    textPrimary: '#241b13',
    textSecondary: '#544332',
    textMuted: '#7c6954',
    gold: '#96681e',
    goldBright: '#b37d26',
    goldSoftBg: 'rgba(150, 104, 30, 0.10)',
    pillBg: 'rgba(150, 104, 30, 0.11)',
    pillBorder: 'rgba(150, 104, 30, 0.38)',
    pillText: '#6f4c14',
    mountainFar: 'rgba(66, 53, 39, 0.055)',
    mountainNear: 'rgba(46, 36, 26, 0.085)',
    grainLight: 'rgba(255, 252, 244, 0.32)',
    grainDark: 'rgba(92, 68, 38, 0.055)',
    sealRed: '#a82921',
    sealBg: 'rgba(168, 41, 33, 0.07)',
    emblemBgTop: '#ede1c8',
    emblemBgBottom: '#dfcca8',
    emblemInk: '#3d3023',
  },
  ink: {
    bgTop: '#191410',
    bgMid: '#100d0a',
    bgBottom: '#080605',
    cardBg: 'rgba(28, 23, 18, 0.72)',
    cardBorder: 'rgba(207, 168, 95, 0.30)',
    frameOuter: '#c9a259',
    frameInner: 'rgba(201, 162, 89, 0.40)',
    textPrimary: '#f3e8d2',
    textSecondary: '#cbbba0',
    textMuted: '#8f816a',
    gold: '#e0bd74',
    goldBright: '#f3d591',
    goldSoftBg: 'rgba(224, 189, 116, 0.11)',
    pillBg: 'rgba(224, 189, 116, 0.10)',
    pillBorder: 'rgba(224, 189, 116, 0.36)',
    pillText: '#e6c682',
    mountainFar: 'rgba(224, 189, 116, 0.045)',
    mountainNear: 'rgba(224, 189, 116, 0.075)',
    grainLight: 'rgba(243, 232, 210, 0.032)',
    grainDark: 'rgba(0, 0, 0, 0.22)',
    sealRed: '#c5382c',
    sealBg: 'rgba(197, 56, 44, 0.14)',
    emblemBgTop: '#211a14',
    emblemBgBottom: '#110d0a',
    emblemInk: '#d8b66f',
  },
};

const SERIF_FONT =
  "'Songti SC', 'Noto Serif SC', 'STSong', 'Source Han Serif SC', 'SimSun', Georgia, serif";
const SANS_FONT =
  "'PingFang SC', 'Noto Sans SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines?: number
): string[] {
  const cleaned = (text || '').replace(/\r\n/g, '\n').trim();
  if (!cleaned) return [];
  const paragraphs = cleaned.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (lines.length > 0) lines.push('');
      continue;
    }
    let current = '';
    for (const ch of Array.from(trimmed)) {
      const next = current + ch;
      if (current && ctx.measureText(next).width > maxWidth) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
  }

  if (maxLines && lines.length > maxLines) {
    const sliced = lines.slice(0, maxLines);
    let last = sliced[maxLines - 1];
    while (last.length > 1 && ctx.measureText(last + '…').width > maxWidth) {
      last = last.slice(0, -1);
    }
    sliced[maxLines - 1] = last + '…';
    return sliced;
  }

  return lines;
}

function loadLocalImage(dataUrl: string): Promise<HTMLImageElement | null> {
  // 仅允许本地 data: 或 blob: URL，彻底杜绝外部图片导致 Canvas 跨域污染
  if (!dataUrl || (!dataUrl.startsWith('data:') && !dataUrl.startsWith('blob:'))) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function resolvePortraitImage(input: LifePosterInput): Promise<HTMLImageElement | null> {
  if (input.portraitDataUrl) {
    const img = await loadLocalImage(input.portraitDataUrl);
    if (img) return img;
  }
  if (input.portraitKey) {
    const record = await getPortrait(input.portraitKey);
    if (record?.dataUrl && !record.isExternalUrl) {
      const img = await loadLocalImage(record.dataUrl);
      if (img) return img;
    }
  }
  return null;
}

/** 绘制四角传统回纹角花 */
function drawFretworkCorner(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  flipX: number,
  flipY: number,
  color: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flipX, flipY);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  ctx.beginPath();
  ctx.moveTo(0, 44);
  ctx.lineTo(0, 0);
  ctx.lineTo(44, 0);
  ctx.stroke();

  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(10, 36);
  ctx.lineTo(10, 10);
  ctx.lineTo(36, 10);
  ctx.lineTo(36, 22);
  ctx.lineTo(22, 22);
  ctx.lineTo(22, 16);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.fillRect(14, 28, 5, 5);
  ctx.restore();
}

/** 绘制背景：渐变 + 纸纹颗粒 + 水墨远山 + 双层古风描边与四角回纹 */
function drawScrollBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  p: Palette,
  seed: number
): void {
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, p.bgTop);
  grad.addColorStop(0.48, p.bgMid);
  grad.addColorStop(1, p.bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width / 2, 240, 40, width / 2, 240, 560);
  glow.addColorStop(0, p.goldSoftBg);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 820);

  const rand = createPrng(seed);
  ctx.fillStyle = p.grainLight;
  for (let i = 0; i < 1600; i++) {
    const gx = rand() * width;
    const gy = rand() * height;
    ctx.fillRect(gx, gy, 1 + rand() * 3.5, 1 + rand() * 1.6);
  }
  ctx.fillStyle = p.grainDark;
  for (let i = 0; i < 1400; i++) {
    const gx = rand() * width;
    const gy = rand() * height;
    ctx.fillRect(gx, gy, 1 + rand() * 3, 1 + rand() * 1.4);
  }
  ctx.strokeStyle = p.grainDark;
  ctx.lineWidth = 1;
  for (let y = 24; y < height; y += 28) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(width - 40, y);
    ctx.stroke();
  }

  ctx.save();
  ctx.fillStyle = p.mountainFar;
  ctx.beginPath();
  ctx.moveTo(0, height);
  ctx.lineTo(0, height - 340);
  ctx.bezierCurveTo(180, height - 430, 320, height - 300, 520, height - 380);
  ctx.bezierCurveTo(720, height - 460, 890, height - 310, width, height - 370);
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = p.mountainNear;
  ctx.beginPath();
  ctx.moveTo(0, height);
  ctx.lineTo(0, height - 210);
  ctx.bezierCurveTo(210, height - 290, 390, height - 180, 610, height - 260);
  ctx.bezierCurveTo(810, height - 330, 960, height - 210, width, height - 240);
  ctx.lineTo(width, height);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const padOuter = 44;
  const padInner = 58;
  ctx.strokeStyle = p.frameOuter;
  ctx.lineWidth = 3;
  ctx.strokeRect(padOuter, padOuter, width - padOuter * 2, height - padOuter * 2);

  ctx.strokeStyle = p.frameInner;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(padInner, padInner, width - padInner * 2, height - padInner * 2);

  const cornerInset = 50;
  drawFretworkCorner(ctx, cornerInset, cornerInset, 1, 1, p.frameOuter);
  drawFretworkCorner(ctx, width - cornerInset, cornerInset, -1, 1, p.frameOuter);
  drawFretworkCorner(ctx, cornerInset, height - cornerInset, 1, -1, p.frameOuter);
  drawFretworkCorner(ctx, width - cornerInset, height - cornerInset, -1, -1, p.frameOuter);
}

/** 绘制无立绘时的古风山海剑意水墨徽章 */
function drawMountainSwordEmblem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  lifeNumber: number,
  p: Palette
): void {
  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, 20);
  ctx.clip();

  const bg = ctx.createLinearGradient(x, y, x, y + h);
  bg.addColorStop(0, p.emblemBgTop);
  bg.addColorStop(1, p.emblemBgBottom);
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);

  const cx = x + w / 2;
  const cy = y + h * 0.46;

  const moonGrad = ctx.createRadialGradient(cx, cy - 26, 8, cx, cy - 26, 108);
  moonGrad.addColorStop(0, p.goldSoftBg);
  moonGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = moonGrad;
  ctx.beginPath();
  ctx.arc(cx, cy - 26, 108, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = p.gold;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy - 24, 88, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 0.28;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy - 24, 78, 0, Math.PI * 2);
  ctx.stroke();

  ctx.globalAlpha = 0.22;
  ctx.fillStyle = p.emblemInk;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + h * 0.66);
  ctx.lineTo(x + w * 0.26, y + h * 0.50);
  ctx.lineTo(x + w * 0.48, y + h * 0.62);
  ctx.lineTo(x + w * 0.74, y + h * 0.45);
  ctx.lineTo(x + w, y + h * 0.64);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.36;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + h * 0.78);
  ctx.lineTo(x + w * 0.34, y + h * 0.63);
  ctx.lineTo(x + w * 0.62, y + h * 0.74);
  ctx.lineTo(x + w * 0.88, y + h * 0.66);
  ctx.lineTo(x + w, y + h * 0.75);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = 0.86;
  ctx.strokeStyle = p.goldBright;
  ctx.fillStyle = p.goldBright;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 92);
  ctx.lineTo(cx + 6, cy - 68);
  ctx.lineTo(cx + 4, cy + 44);
  ctx.lineTo(cx - 4, cy + 44);
  ctx.lineTo(cx - 6, cy - 68);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(cx - 24, cy + 44);
  ctx.quadraticCurveTo(cx, cy + 36, cx + 24, cy + 44);
  ctx.lineWidth = 4.5;
  ctx.stroke();
  ctx.fillRect(cx - 3.5, cy + 46, 7, 28);
  ctx.beginPath();
  ctx.arc(cx, cy + 78, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 0.85;
  ctx.fillStyle = p.textSecondary;
  ctx.font = '600 22px ' + SERIF_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('第 ' + lifeNumber + ' 世 · 剑影留痕', cx, y + h - 38);

  ctx.restore();
}

/** 绘制微倾 -6deg 仿真双框朱砂篆刻评定印章 */
function drawVermilionSeal(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  rating: RatingGrade,
  subtitle: string,
  p: Palette,
  seed: number
): void {
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate((-6 * Math.PI) / 180);

  const w = 152;
  const h = 152;
  const x = -w / 2;
  const y = -h / 2;

  drawRoundedRectPath(ctx, x, y, w, h, 10);
  ctx.fillStyle = p.sealBg;
  ctx.fill();

  ctx.strokeStyle = p.sealRed;
  ctx.lineWidth = 5.5;
  drawRoundedRectPath(ctx, x, y, w, h, 10);
  ctx.stroke();

  ctx.lineWidth = 1.8;
  drawRoundedRectPath(ctx, x + 9, y + 9, w - 18, h - 18, 6);
  ctx.stroke();

  ctx.fillStyle = p.sealRed;
  ctx.font = '700 50px ' + SERIF_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(rating, 0, -14);

  ctx.strokeStyle = p.sealRed;
  ctx.globalAlpha = 0.5;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(x + 22, 22);
  ctx.lineTo(x + w - 22, 22);
  ctx.stroke();

  ctx.globalAlpha = 0.92;
  ctx.font = '600 18px ' + SERIF_FONT;
  ctx.fillText(subtitle.slice(0, 6), 0, 44);

  const rand = createPrng(seed + 77);
  ctx.fillStyle = p.bgMid;
  ctx.globalAlpha = 0.45;
  for (let i = 0; i < 42; i++) {
    ctx.fillRect(x + rand() * w, y + rand() * h, 1.5 + rand() * 2.2, 1.5 + rand() * 2.2);
  }

  ctx.restore();
}

function drawOrnamentalDivider(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  y: number,
  halfSpan: number,
  color: string
): void {
  ctx.save();
  const leftGrad = ctx.createLinearGradient(centerX - halfSpan, y, centerX - 18, y);
  leftGrad.addColorStop(0, 'rgba(0,0,0,0)');
  leftGrad.addColorStop(1, color);
  ctx.strokeStyle = leftGrad;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centerX - halfSpan, y);
  ctx.lineTo(centerX - 18, y);
  ctx.stroke();

  const rightGrad = ctx.createLinearGradient(centerX + 18, y, centerX + halfSpan, y);
  rightGrad.addColorStop(0, color);
  rightGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.strokeStyle = rightGrad;
  ctx.beginPath();
  ctx.moveTo(centerX + 18, y);
  ctx.lineTo(centerX + halfSpan, y);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(centerX, y - 6);
  ctx.lineTo(centerX + 6, y);
  ctx.lineTo(centerX, y + 6);
  ctx.lineTo(centerX - 6, y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** 渲染高清古风生平战报海报（1080 宽，最低 1920 高，长文案自动适配高度防裁切） */
export async function renderLifePoster(
  input: LifePosterInput,
  theme: PosterTheme
): Promise<RenderedLifePoster> {
  const width = 1080;
  const p = PALETTES[theme];
  const ratingInfo = RATING_META[input.rating] ?? RATING_META['坚韧'];
  const portraitImg = await resolvePortraitImage(input);

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = width;
  measureCanvas.height = 1920;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('当前环境不支持 Canvas 2D 绘图');

  const contentX = 96;
  const contentW = width - contentX * 2;
  const summaryInnerW = contentW - 72;

  mctx.font = '400 29px ' + SERIF_FONT;
  const summaryLines = wrapText(
    mctx,
    input.summary || '此世尘埃落定，凡躯虽逝，道痕犹存。',
    summaryInnerW,
    14
  );
  const summaryLineH = 48;

  mctx.font = '400 24px ' + SANS_FONT;
  const causeLines = input.causeOfDeath
    ? wrapText(mctx, '终局死因：' + input.causeOfDeath, summaryInnerW, 3)
    : [];
  const causeLineH = 36;

  const cleanTags = (input.tags ?? [])
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 4);

  mctx.font = '600 23px ' + SANS_FONT;
  const pillRows: { text: string; w: number }[][] = [];
  if (cleanTags.length > 0) {
    let curRow: { text: string; w: number }[] = [];
    let curW = 0;
    const gap = 14;
    for (const rawTag of cleanTags) {
      let label = rawTag;
      while (label.length > 4 && mctx.measureText(label).width > 360) {
        label = label.slice(0, -1);
      }
      if (label !== rawTag) label = label + '…';
      const pillW = Math.ceil(mctx.measureText(label).width) + 42;
      if (curRow.length > 0 && curW + gap + pillW > contentW) {
        pillRows.push(curRow);
        curRow = [{ text: label, w: pillW }];
        curW = pillW;
      } else {
        curRow.push({ text: label, w: pillW });
        curW = curRow.length === 1 ? pillW : curW + gap + pillW;
      }
    }
    if (curRow.length > 0) pillRows.push(curRow);
  }

  const headerBottomY = 330;
  const heroTopY = headerBottomY + 26;
  const heroH = 450;
  const summaryTopY = heroTopY + heroH + 40;
  const summaryCardH =
    96 +
    Math.max(summaryLines.length, 2) * summaryLineH +
    (causeLines.length > 0 ? 34 + causeLines.length * causeLineH : 0) +
    36;
  const pillsTopY = summaryTopY + summaryCardH + 34;
  const pillsH = pillRows.length > 0 ? 44 + pillRows.length * 58 : 0;
  const poemLines = (input.epitaphPoem || '')
    .split(/\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 4);
  mctx.font = '400 24px ' + SANS_FONT;
  const legendLines = input.folkLegend ? wrapText(mctx, input.folkLegend.trim(), summaryInnerW, 4) : [];
  const epitaphH =
    poemLines.length > 0 || legendLines.length > 0
      ? 28 + (poemLines.length > 0 ? 40 + poemLines.length * 46 : 0) + (legendLines.length > 0 ? 40 + legendLines.length * 38 : 0) + 24
      : 0;
  const footerNeededBottom = pillsTopY + pillsH + epitaphH + 178;
  const height = Math.max(1920, Math.ceil(footerNeededBottom + 48));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化高清画布');

  const seed = input.lifeNumber * 131 + (input.finalAge || 1) * 17 + (input.pointsEarned || 0);
  drawScrollBackground(ctx, width, height, p, seed);

  // 1. 卷首标题区
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawOrnamentalDivider(ctx, width / 2, 118, 220, p.frameOuter);

  ctx.fillStyle = p.textPrimary;
  ctx.font = '700 62px ' + SERIF_FONT;
  ctx.fillText('《凡人百世书》', width / 2, 184);

  ctx.fillStyle = p.gold;
  ctx.font = '600 30px ' + SERIF_FONT;
  ctx.fillText('第 ' + input.lifeNumber + ' 世 · 往生画卷', width / 2, 246);

  const eraText = input.worldYear ? formatWorldYear(input.worldYear) : '百世轮回 · 墨痕留证';
  ctx.font = '600 22px ' + SANS_FONT;
  const eraW = Math.ceil(ctx.measureText(eraText).width) + 52;
  const eraH = 42;
  const eraX = (width - eraW) / 2;
  const eraY = 282;
  drawRoundedRectPath(ctx, eraX, eraY, eraW, eraH, 21);
  ctx.fillStyle = p.goldSoftBg;
  ctx.fill();
  ctx.strokeStyle = p.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = p.gold;
  ctx.fillText(eraText, width / 2, eraY + eraH / 2 + 1);

  // 2. 主角风采区 + 朱砂篆刻方印
  drawRoundedRectPath(ctx, contentX, heroTopY, contentW, heroH, 24);
  ctx.fillStyle = p.cardBg;
  ctx.fill();
  ctx.strokeStyle = p.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  const portX = contentX + 28;
  const portY = heroTopY + 27;
  const portW = 300;
  const portH = 396;

  if (portraitImg && portraitImg.naturalWidth > 0 && portraitImg.naturalHeight > 0) {
    ctx.save();
    drawRoundedRectPath(ctx, portX, portY, portW, portH, 18);
    ctx.clip();
    const srcRatio = portraitImg.naturalWidth / portraitImg.naturalHeight;
    const dstRatio = portW / portH;
    let drawW = portW;
    let drawH = portH;
    let drawX = portX;
    let drawY = portY;
    if (srcRatio > dstRatio) {
      drawH = portH;
      drawW = portH * srcRatio;
      drawX = portX - (drawW - portW) / 2;
    } else {
      drawW = portW;
      drawH = portW / srcRatio;
      drawY = portY - (drawH - portH) / 2;
    }
    ctx.drawImage(portraitImg, drawX, drawY, drawW, drawH);
    ctx.restore();
  } else {
    drawMountainSwordEmblem(ctx, portX, portY, portW, portH, input.lifeNumber, p);
  }

  ctx.strokeStyle = p.frameOuter;
  ctx.lineWidth = 3;
  drawRoundedRectPath(ctx, portX, portY, portW, portH, 18);
  ctx.stroke();
  ctx.strokeStyle = p.frameInner;
  ctx.lineWidth = 1.2;
  drawRoundedRectPath(ctx, portX + 6, portY + 6, portW - 12, portH - 12, 14);
  ctx.stroke();

  const infoX = portX + portW + 34;
  const infoMaxW = contentX + contentW - infoX - 28;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.fillStyle = p.textPrimary;
  ctx.font = '700 46px ' + SERIF_FONT;
  const nameLines = wrapText(ctx, input.name || '无名散修', infoMaxW - 140, 1);
  ctx.fillText(nameLines[0] || '无名散修', infoX, portY + 6);

  const originText = input.origin?.trim() || '凡尘微末';
  ctx.fillStyle = p.textSecondary;
  ctx.font = '400 24px ' + SANS_FONT;
  const originLines = wrapText(ctx, '出身：' + originText, infoMaxW - 150, 2);
  let curInfoY = portY + 68;
  for (const ol of originLines) {
    ctx.fillText(ol, infoX, curInfoY);
    curInfoY += 34;
  }

  const realmY = Math.max(curInfoY + 14, portY + 146);
  ctx.fillStyle = p.textMuted;
  ctx.font = '500 21px ' + SANS_FONT;
  ctx.fillText('终局境界', infoX, realmY);

  ctx.fillStyle = p.goldBright;
  ctx.font = '700 38px ' + SERIF_FONT;
  const realmLines = wrapText(ctx, input.finalRealm || '凡人', infoMaxW - 20, 1);
  ctx.fillText(realmLines[0] || '凡人', infoX, realmY + 30);

  const statDividerY = realmY + 88;
  ctx.strokeStyle = p.cardBorder;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(infoX, statDividerY);
  ctx.lineTo(contentX + contentW - 28, statDividerY);
  ctx.stroke();

  const statY = statDividerY + 22;
  ctx.fillStyle = p.textMuted;
  ctx.font = '500 21px ' + SANS_FONT;
  ctx.fillText('享年寿数', infoX, statY);
  ctx.fillText('本世轮回点', infoX + 210, statY);

  ctx.fillStyle = p.textPrimary;
  ctx.font = '700 34px ' + SERIF_FONT;
  ctx.fillText(input.finalAge + ' 岁', infoX, statY + 32);

  ctx.fillStyle = p.gold;
  ctx.fillText('+' + input.pointsEarned + ' 点', infoX + 210, statY + 32);

  drawVermilionSeal(
    ctx,
    contentX + contentW - 96,
    portY + 82,
    input.rating,
    ratingInfo.subtitle,
    p,
    seed
  );

  // 3. 生平纪要与高光标签
  drawRoundedRectPath(ctx, contentX, summaryTopY, contentW, summaryCardH, 24);
  ctx.fillStyle = p.cardBg;
  ctx.fill();
  ctx.strokeStyle = p.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = p.gold;
  ctx.font = '700 26px ' + SERIF_FONT;
  ctx.fillText('【本世生平纪要】', contentX + 34, summaryTopY + 32);

  ctx.fillStyle = p.textPrimary;
  ctx.font = '400 29px ' + SERIF_FONT;
  let textY = summaryTopY + 84;
  for (const line of summaryLines) {
    if (line) ctx.fillText(line, contentX + 36, textY);
    textY += summaryLineH;
  }

  if (causeLines.length > 0) {
    textY += 10;
    ctx.strokeStyle = p.cardBorder;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(contentX + 36, textY);
    ctx.lineTo(contentX + contentW - 36, textY);
    ctx.stroke();
    textY += 20;

    ctx.fillStyle = p.textMuted;
    ctx.font = '400 24px ' + SANS_FONT;
    for (const cl of causeLines) {
      ctx.fillText(cl, contentX + 36, textY);
      textY += causeLineH;
    }
  }

  if (pillRows.length > 0) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = p.textSecondary;
    ctx.font = '600 22px ' + SERIF_FONT;
    ctx.fillText('道途印记 · 功法与因果', contentX + 8, pillsTopY);

    let rowY = pillsTopY + 40;
    const gap = 14;
    const pillH = 44;
    ctx.font = '600 23px ' + SANS_FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const row of pillRows) {
      let curX = contentX + 4;
      for (const pill of row) {
        drawRoundedRectPath(ctx, curX, rowY, pill.w, pillH, 22);
        ctx.fillStyle = p.pillBg;
        ctx.fill();
        ctx.strokeStyle = p.pillBorder;
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.fillStyle = p.pillText;
        ctx.fillText(pill.text, curX + pill.w / 2, rowY + pillH / 2 + 1);
        curX += pill.w + gap;
      }
      rowY += 58;
    }
  }

  // 3.5 史官判词与百年江湖野史（仅在已生成时绘制）
  if (epitaphH > 0) {
    const epTopY = pillsTopY + pillsH + 8;
    drawRoundedRectPath(ctx, contentX, epTopY, contentW, epitaphH - 16, 24);
    ctx.fillStyle = p.cardBg;
    ctx.fill();
    ctx.strokeStyle = p.cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    let epY = epTopY + 28;
    if (poemLines.length > 0) {
      ctx.fillStyle = p.textSecondary;
      ctx.font = '600 24px ' + SANS_FONT;
      ctx.fillText('【百世史官判词】', contentX + 34, epY);
      epY += 40;
      ctx.textAlign = 'center';
      ctx.fillStyle = p.textPrimary;
      ctx.font = '500 30px ' + SERIF_FONT;
      for (const line of poemLines) {
        ctx.fillText(line, width / 2, epY);
        epY += 46;
      }
      ctx.textAlign = 'left';
    }
    if (legendLines.length > 0) {
      ctx.fillStyle = p.textSecondary;
      ctx.font = '600 24px ' + SANS_FONT;
      ctx.fillText('【百年后江湖野史】', contentX + 34, epY);
      epY += 40;
      ctx.fillStyle = p.textPrimary;
      ctx.font = '400 24px ' + SANS_FONT;
      for (const line of legendLines) {
        if (line) ctx.fillText(line, contentX + 36, epY);
        epY += 38;
      }
    }
  }

  // 4. 卷尾题跋
  const footerLineY = height - 164;
  drawOrnamentalDivider(ctx, width / 2, footerLineY, 320, p.frameOuter);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.textPrimary;
  ctx.font = '600 28px ' + SERIF_FONT;
  ctx.fillText('一世不成，便修百世；凡尘微末，亦可问鼎。', width / 2, footerLineY + 52);

  ctx.fillStyle = p.textMuted;
  ctx.font = '400 20px ' + SANS_FONT;
  ctx.fillText('凡人百世书 · 一世一画卷', width / 2, footerLineY + 96);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('生成 PNG Blob 失败'))),
      'image/png'
    );
  });

  return { dataUrl, blob, width, height };
}

export function buildPosterFilename(lifeNumber: number, name: string): string {
  const safeName = (name || '无名散修').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 24) || '无名散修';
  return '凡人百世书_第' + lifeNumber + '世_' + safeName + '.png';
}
