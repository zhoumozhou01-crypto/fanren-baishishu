import React from 'react';

/** 四隅极简 SVG 回纹角花（11×11px，低饱和鎏金/褐墨色，pointer-events-none） */
export const AncientCorners: React.FC<{ className?: string }> = ({ className = '' }) => {
  const cornerSvg = (
    <svg
      width="11"
      height="11"
      viewBox="0 0 12 12"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M1 11V1H11M1 6.5H4.5V4.5H6.5V1"
        stroke="var(--corner-ornament)"
        strokeWidth="1.1"
        strokeLinecap="square"
      />
    </svg>
  );

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit] ${className}`}
      aria-hidden="true"
    >
      <span className="absolute top-1.5 left-1.5">{cornerSvg}</span>
      <span className="absolute top-1.5 right-1.5 rotate-90">{cornerSvg}</span>
      <span className="absolute bottom-1.5 right-1.5 rotate-180">{cornerSvg}</span>
      <span className="absolute bottom-1.5 left-1.5 -rotate-90">{cornerSvg}</span>
    </div>
  );
};

/** 首页封面水墨远山与云纹剪影（极淡背景层，双主题分别调色，带极缓呼吸漂浮） */
export const InkMountainBackdrop: React.FC = () => (
  <svg
    className="pointer-events-none absolute inset-x-0 bottom-0 w-full h-36 select-none"
    viewBox="0 0 480 150"
    preserveAspectRatio="none"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    {/* Distant mountain silhouette */}
    <path
      className="ink-mountain-far"
      d="M0 150V108C34 94 66 72 104 78C136 83 162 52 204 46C244 40 278 66 318 58C358 50 392 28 432 42C454 50 468 62 480 68V150H0Z"
      fill="var(--mountain-far)"
    />
    {/* Closer mountain ridge */}
    <path
      className="ink-mountain-near"
      d="M0 150V122C46 112 88 92 138 102C182 110 220 84 268 88C314 92 350 74 402 84C438 91 462 100 480 106V150H0Z"
      fill="var(--mountain-near)"
    />
    {/* Minimal cloud scroll lines */}
    <path
      className="ink-cloud-drift"
      d="M28 52C44 46 62 46 76 52C86 56 98 55 106 50M352 34C368 28 386 28 400 34C412 39 426 38 438 33"
      stroke="var(--cloud-stroke)"
      strokeWidth="1.2"
      strokeLinecap="round"
    />
  </svg>
);

/** 线装古籍左侧装订装饰线（含微弱缝线与四枚订眼） */
export const BookSpineBinding: React.FC = () => (
  <div
    className="pointer-events-none absolute inset-y-0 left-0 w-5 flex flex-col justify-between py-3 items-center border-r border-[var(--ancient-border-inner)] bg-[var(--spine-tint)]"
    aria-hidden="true"
  >
    {[0, 1, 2, 3].map((i) => (
      <span
        key={i}
        className="relative flex items-center justify-center w-full"
      >
        <span className="w-2.5 h-[1px] bg-[var(--corner-ornament)] opacity-75" />
        <span className="absolute left-[11px] w-1 h-1 rounded-full bg-[var(--corner-ornament)] opacity-85" />
      </span>
    ))}
  </div>
);

/** 竖排朱砂小印章（封面标题旁） */
export const VerticalCinnabarSeal: React.FC<{ text?: string; className?: string }> = ({
  text = '百世',
  className = '',
}) => (
  <span
    className={`cinnabar-seal-mini inline-flex flex-col items-center justify-center px-1.5 py-1 rounded-[3px] select-none leading-[1.15] text-[11px] font-bold tracking-normal ${className}`}
    aria-hidden="true"
  >
    {text.split('').map((ch, idx) => (
      <span key={idx}>{ch}</span>
    ))}
  </span>
);
