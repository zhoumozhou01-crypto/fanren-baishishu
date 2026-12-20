import type { GameStatePayload } from '../types/game';

const OPEN_TAG = '<game_state>';
const CLOSE_TAG = '</game_state>';

export function stripGameStateForDisplay(raw: string): string {
  const idx = raw.indexOf(OPEN_TAG);
  if (idx !== -1) {
    return raw.slice(0, idx).replace(/```(?:json|xml)?s*$/i, '').trimEnd();
  }

  const maxCheck = Math.min(OPEN_TAG.length - 1, raw.length);
  for (let len = maxCheck; len >= 1; len--) {
    const suffix = raw.slice(-len);
    if (OPEN_TAG.startsWith(suffix)) {
      return raw.slice(0, -len).trimEnd();
    }
  }

  return raw;
}

function tryParseJson(candidate: string): GameStatePayload | null {
  let cleaned = candidate.trim();
  cleaned = cleaned.replace(/^```(?:json)?s*/i, '').replace(/s*```$/i, '').trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object') return parsed as GameStatePayload;
  } catch {
    const noTrailingComma = cleaned.replace(/,s*([}]])/g, '$1');
    try {
      const parsed = JSON.parse(noTrailingComma);
      if (parsed && typeof parsed === 'object') return parsed as GameStatePayload;
    } catch {
      const firstBrace = noTrailingComma.indexOf('{');
      const lastBrace = noTrailingComma.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        try {
          const parsed = JSON.parse(noTrailingComma.slice(firstBrace, lastBrace + 1));
          if (parsed && typeof parsed === 'object') return parsed as GameStatePayload;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export interface ParsedGameResponse {
  narrative: string;
  payload: GameStatePayload | null;
  parseWarning: boolean;
}

export function parseGameResponse(raw: string): ParsedGameResponse {
  const openIdx = raw.indexOf(OPEN_TAG);
  if (openIdx !== -1) {
    const narrative = raw
      .slice(0, openIdx)
      .replace(/```(?:json|xml)?s*$/i, '')
      .trim();
    const afterOpen = raw.slice(openIdx + OPEN_TAG.length);
    const closeIdx = afterOpen.indexOf(CLOSE_TAG);
    const jsonBlock = closeIdx !== -1 ? afterOpen.slice(0, closeIdx) : afterOpen;
    const payload = tryParseJson(jsonBlock);
    return {
      narrative: narrative || '（天机晦暗，书页无字。）',
      payload,
      parseWarning: !payload,
    };
  }

  const fenceMatch = raw.match(/```jsons*([sS]*?)```s*$/i);
  if (fenceMatch && fenceMatch.index !== undefined) {
    const payload = tryParseJson(fenceMatch[1]);
    if (payload) {
      const narrative = raw.slice(0, fenceMatch.index).trim();
      return {
        narrative: narrative || '（书页微颤，墨痕渐显。）',
        payload,
        parseWarning: false,
      };
    }
  }

  return {
    narrative: raw.trim() || '（天机晦暗，未得回应。）',
    payload: null,
    parseWarning: true,
  };
}
