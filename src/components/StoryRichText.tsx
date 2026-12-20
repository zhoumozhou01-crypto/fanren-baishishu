import React from 'react';

/**
 * Streaming-safe rich text renderer for story narratives.
 * Only fully closed markers are styled; unclosed openers (during streaming)
 * are rendered verbatim as plain narration, so nothing flickers or disappears.
 */

type SegKind = 'text' | 'dialogue' | 'emphasis' | 'tag' | 'artifact';

interface Seg {
  kind: SegKind;
  /** raw text for leaf segments (includes the markers themselves where relevant) */
  text?: string;
  open?: string;
  close?: string;
  children?: Seg[];
}

const CLOSERS: Record<string, { close: string; kind: SegKind }> = {
  '“': { close: '”', kind: 'dialogue' },
  '「': { close: '」', kind: 'dialogue' },
  '【': { close: '】', kind: 'tag' },
  '《': { close: '》', kind: 'artifact' },
};

const METRIC_RE =
  /(极品灵石|上品灵石|中品灵石|下品灵石|寿元上限|寿元)/g;

function renderMetrics(text: string, keyPrefix: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  METRIC_RE.lastIndex = 0;
  let i = 0;
  while ((m = METRIC_RE.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(
      <span key={`${keyPrefix}-m${i++}`} className="story-metric">
        {m[0]}
      </span>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function parseStorySegments(src: string, depth = 0): Seg[] {
  const segs: Seg[] = [];
  let buf = '';
  let i = 0;
  const flush = () => {
    if (buf) {
      segs.push({ kind: 'text', text: buf });
      buf = '';
    }
  };

  while (i < src.length) {
    const ch = src[i];

    // **emphasis**
    if (ch === '*' && src[i + 1] === '*') {
      const end = src.indexOf('**', i + 2);
      if (end !== -1 && end > i + 2) {
        flush();
        segs.push({
          kind: 'emphasis',
          children: depth < 4 ? parseStorySegments(src.slice(i + 2, end), depth + 1) : [{ kind: 'text', text: src.slice(i + 2, end) }],
        });
        i = end + 2;
        continue;
      }
      // unclosed (still streaming) -> render the opener and everything after it verbatim
      buf += src.slice(i);
      break;
    }

    const opener = CLOSERS[ch];
    if (opener) {
      // find matching closer; do not cross paragraph boundary
      const end = src.indexOf(opener.close, i + 1);
      if (end !== -1 && end > i + 1) {
        flush();
        const inner = src.slice(i + 1, end);
        if (opener.kind === 'dialogue' || opener.kind === 'emphasis') {
          segs.push({
            kind: opener.kind,
            open: ch,
            close: opener.close,
            children:
              depth < 4
                ? parseStorySegments(inner, depth + 1)
                : [{ kind: 'text', text: inner }],
          });
        } else {
          // tags / artifacts: allow nested emphasis inside, otherwise plain
          segs.push({
            kind: opener.kind,
            open: ch,
            close: opener.close,
            children:
              depth < 4 && inner.includes('**')
                ? parseStorySegments(inner, depth + 1)
                : [{ kind: 'text', text: inner }],
          });
        }
        i = end + 1;
        continue;
      }
      // unclosed (still streaming) -> render the opener and everything after it verbatim
      buf += src.slice(i);
      break;
    }

    buf += ch;
    i += 1;
  }
  flush();
  return segs;
}

function renderSegs(segs: Seg[], keyPrefix: string, insideStyled: boolean): React.ReactNode[] {
  return segs.map((seg, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (seg.kind) {
      case 'dialogue':
        return (
          <span key={key} className="story-dialogue">
            {seg.open}
            {renderSegs(seg.children ?? [], key, true)}
            {seg.close}
          </span>
        );
      case 'emphasis':
        return (
          <strong key={key} className="story-emphasis">
            {renderSegs(seg.children ?? [], key, true)}
          </strong>
        );
      case 'tag':
        return (
          <span key={key} className="story-tag-highlight">
            {seg.open}
            {renderSegs(seg.children ?? [], key, true)}
            {seg.close}
          </span>
        );
      case 'artifact':
        return (
          <span key={key} className="story-artifact">
            {seg.open}
            {renderSegs(seg.children ?? [], key, true)}
            {seg.close}
          </span>
        );
      default:
        return (
          <React.Fragment key={key}>
            {insideStyled ? seg.text : renderMetrics(seg.text ?? '', key)}
          </React.Fragment>
        );
    }
  });
}

interface Props {
  text: string;
  className?: string;
}

/** Renders story text split into paragraphs with streaming-safe inline styling. */
export const StoryRichText: React.FC<Props> = ({ text, className }) => {
  const paragraphs = text.split(/\n+/).filter((p) => p.trim());
  return (
    <div className={className}>
      {paragraphs.map((p, i) => (
        <p key={i}>{renderSegs(parseStorySegments(p), `p${i}`, false)}</p>
      ))}
    </div>
  );
};
