import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Dices,
  Feather,
  Loader2,
  ScrollText,
  Sparkles,
} from 'lucide-react';
import { drawRandomBackgrounds } from '../data/backgrounds';
import { ALL_REALMS, YAO_SPECIES_PRESETS, formatRealmForRace, getRealmBaseMaxAge, getYaoSpeciesPreset } from '../data/worldRules';
import { generateBackgroundsWithAI } from '../services/llmClient';
import ClickSpark from './reactbits/ClickSpark';
import SpotlightCard from './reactbits/SpotlightCard';
import type { ApiConfig, BackgroundCard, BackgroundQuality, CharacterRace, CharacterState, SaveSlot } from '../types/game';

interface Props {
  apiConfig: ApiConfig;
  onCancel: () => void;
  onComplete: (newSave: SaveSlot) => void;
}

const QUALITY_STYLES: Record<BackgroundQuality, string> = {
  普通: 'border-[var(--border-subtle)] text-[var(--text-secondary)] bg-[var(--bg-surface-2)]',
  精良: 'border-[var(--accent-jade)]/50 text-[var(--accent-jade)] bg-[var(--accent-jade-soft)]',
  稀有: 'border-[var(--accent-gold)]/60 text-[var(--accent-gold)] bg-[var(--accent-gold-soft)]',
  传世: 'border-[var(--accent-seal)]/70 text-[var(--accent-seal)] bg-[var(--accent-seal-soft)]',
};

interface DraftCharacter {
  title: string;
  name: string;
  gender: string;
  realm: string;
  age: number;
  maxAge: number;
  origin: string;
  faction: string;
  region: string;
  wealth: string;
  itemsText: string;
  skillsText: string;
  openingBackground: string;
  race: CharacterRace;
  yaoSpecies: string;
}

function cardToDraft(card: BackgroundCard): DraftCharacter {
  return {
    title: card.title,
    name: card.suggestedName,
    gender: card.gender,
    realm: card.initialRealm,
    age: card.initialAge,
    maxAge: card.initialMaxAge,
    origin: card.origin,
    faction: card.faction,
    region: card.region,
    wealth: card.wealth,
    itemsText: card.items.join('、'),
    skillsText: card.skills.join('、'),
    openingBackground: `${card.summary} ${card.openingHook}`,
    race: card.race === 'yao' ? 'yao' : 'human',
    yaoSpecies: card.race === 'yao' ? (card.yaoSpecies || '').trim() || '山野小妖' : '',
  };
}

export const CharacterCreation: React.FC<Props> = ({ apiConfig, onCancel, onComplete }) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [race, setRace] = useState<CharacterRace>('human');
  const [cards, setCards] = useState<BackgroundCard[]>(() => drawRandomBackgrounds(6));
  const [drawing, setDrawing] = useState(false);
  const [drawNotice, setDrawNotice] = useState<string | null>(null);
  const [maxAgeLocked, setMaxAgeLocked] = useState(false);
  const [draft, setDraft] = useState<DraftCharacter>(() => cardToDraft(cards[0]));

  const handleRedraw = async () => {
    setDrawing(true);
    setDrawNotice(null);
    if (apiConfig.apiKey.trim()) {
      const aiResult = await generateBackgroundsWithAI(apiConfig, race);
      const aiCards = aiResult.cards;
      if (aiCards && aiCards.length >= 3) {
        setCards(aiCards);
        setDrawNotice('已由当前大模型实时推演 6 张全新第一世背景。');
        setDrawing(false);
        return;
      }
      const reason = (aiResult.reason || '返回格式异常').trim();
      setDrawNotice(`AI 抽卡失败（${reason}），已从内置精选池为您抽取 6 张背景。`);
    }
    const next = drawRandomBackgrounds(6, cards.map((c) => c.id), race);
    setCards(next);
    setDrawing(false);
  };

  const handleSelectCard = (card: BackgroundCard) => {
    setDraft(cardToDraft(card));
    setMaxAgeLocked(false);
    setStep(2);
  };

  const handleRaceChange = (nextRace: CharacterRace) => {
    if (nextRace === race || drawing) return;
    setRace(nextRace);
    setDrawNotice(null);
    setCards(drawRandomBackgrounds(6, [], nextRace));
  };

  const handleCustomEntry = () => {
    setDraft({
      title: '自定命途',
      name: '沈长青',
      gender: '男',
      realm: '武者·一流',
      age: 19,
      maxAge: getRealmBaseMaxAge('武者·一流', 0),
      origin: '',
      faction: '无门无派',
      region: '青州·青云集坊市',
      wealth: '下品灵石×5、白银十两',
      itemsText: '祖传铁剑、旧皮囊',
      skillsText: '基础吐纳诀',
      openingBackground: '',
      race,
      yaoSpecies: race === 'yao' ? '鬼狐' : '',
    });
    setMaxAgeLocked(false);
    setStep(2);
  };

  const handleStartAdventure = () => {
    const items = draft.itemsText
      .split(/[、,，\n]+/)
      .map((x) => x.trim())
      .filter(Boolean);
    const skills = draft.skillsText
      .split(/[、,，\n]+/)
      .map((x) => x.trim())
      .filter(Boolean);

    const state: CharacterState = {
      lifeNumber: 1,
      age: Math.max(10, Math.round(draft.age) || 16),
      maxAge: Math.max(Math.round(draft.age) + 10, Math.round(draft.maxAge) || 80),
      hp: 100,
      maxHp: 100,
      realm: draft.realm.trim() || '凡人',
      wealth: draft.wealth.trim() || '碎银数两',
      pillToxicity: 0,
      heritage: {
        aptitudeIndex: 0,
        comprehensionIndex: 0,
        bloodlineIndex: 0,
        points: 0,
        traits: [],
        activeSingleLifeOptions: [],
      },
      identity: {
        name: draft.name.trim() || '无名氏',
        gender: draft.gender || '男',
        origin: draft.origin.trim() || '青州山野间出身微末的凡尘游子',
        faction: draft.faction.trim() || '无门无派',
        region: draft.region.trim() || '青州',
        ...(draft.race === 'yao'
          ? { race: 'yao' as const, yaoSpecies: draft.yaoSpecies.trim() || '山野小妖' }
          : { race: 'human' as const }),
      },
      skills: [
        ...skills.map((name) => ({ name, category: '功法' as const })),
        ...items.map((name) => ({ name, category: '随身物' as const })),
      ],
      karma: [],
      openingBackground:
        draft.openingBackground.trim() ||
        '出身青州乡野，身世微末，于凡尘俗世中艰难求存。某夜风雨骤至，你于避雨的破庙神像之后，拾得一卷触手冰凉的无字黑书。',
    };

    const now = Date.now();
    const newSave: SaveSlot = {
      id: 'save-' + now + '-' + Math.random().toString(36).slice(2, 6),
      title: `${state.identity.name} · ${draft.title || '百世行'}`,
      createdAt: now,
      updatedAt: now,
      state,
      messages: [],
      pastLives: [],
      compressedMemory: '',
      pendingSettlement: null,
      worldEvents: [],
      worldYear: 301,
      eraChronicles: [],
      claimedAchievementIds: [],
      isEnded: false,
    };
    onComplete(newSave);
  };

  return (
    <div className="min-h-dvh ink-bg flex flex-col">
      {/* Header */}
      <header className="safe-top sticky top-0 z-20 px-4 py-3 flex items-center justify-between glass-bar border-b border-[var(--glass-border)]">
        <button
          type="button"
          onClick={step === 1 ? onCancel : () => setStep(1)}
          className="flex items-center gap-1 text-xs font-sans-ui text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{step === 1 ? '返回大厅' : '重选背景'}</span>
        </button>

        <div className="flex items-center gap-1.5 text-xs font-sans-ui">
          <span
            className={`px-2 py-0.5 rounded-full ${
              step === 1
                ? 'bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold'
                : 'bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
            }`}
          >
            1. 抽取背景
          </span>
          <span className="text-[var(--text-muted)]">›</span>
          <span
            className={`px-2 py-0.5 rounded-full ${
              step === 2
                ? 'bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold'
                : 'bg-[var(--bg-surface-2)] text-[var(--text-muted)]'
            }`}
          >
            2. 确认入世
          </span>
        </div>

        <div className="w-12" />
      </header>

      {step === 1 ? (
        <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-5 pb-10">
          <div className="mb-4">
            <h1 className="text-xl font-bold tracking-wider text-[var(--text-primary)] mb-1">
              第一世 · 命途择卷
            </h1>
            <p className="text-xs font-sans-ui text-[var(--text-secondary)]">
              从下方 6 张命途卡中择一启卷，或完全自定义你的初始身份与境界。
            </p>
          </div>

          <div className="mb-4 flex flex-col items-center gap-1.5 font-sans-ui">
            <div className="text-[11px] text-[var(--text-secondary)]">种族选择</div>
            <div className="grid grid-cols-2 w-full max-w-[240px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1 gap-1">
              {([
                ['human', '人族'],
                ['yao', '妖族'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  data-testid={`creation-race-${id}`}
                  disabled={drawing}
                  onClick={() => handleRaceChange(id)}
                  className={`py-1.5 rounded-lg text-xs font-semibold ${
                    race === id
                      ? 'bg-[var(--accent-gold)] text-[var(--accent-gold-ink)]'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Action bar */}
          <div className="flex gap-2.5 mb-4 font-sans-ui">
            <button
              type="button"
              disabled={drawing}
              onClick={handleRedraw}
              className="flex-1 py-2.5 px-3 rounded-xl border border-[var(--accent-gold-border)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)] font-semibold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60"
            >
              {drawing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  推演新命途…
                </>
              ) : (
                <>
                  <Dices className="w-4 h-4" />
                  再抽 6 个
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleCustomEntry}
              className="flex-1 py-2.5 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium text-xs flex items-center justify-center gap-1.5 hover:border-[var(--accent-gold-border)]"
            >
              <Feather className="w-4 h-4 text-[var(--accent-gold)]" />
              完全自定义背景
            </button>
          </div>

          {drawNotice && (
            <div className="mb-4 px-3 py-2 rounded-xl bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-xs font-sans-ui text-[var(--text-secondary)]">
              {drawNotice}
            </div>
          )}

          {/* 6 Background Cards (45ms staggered entrance + SpotlightCard glow) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {cards.map((card, idx) => (
              <SpotlightCard
                key={card.id}
                spotlightColor="var(--accent-gold)"
                intensity={0.14}
                borderGlow={0.48}
                spotlightSize={220}
                style={
                  {
                    '--stagger-idx': idx,
                    '--spotlight-card-surface': 'var(--bg-surface)',
                    '--spotlight-card-border': 'var(--ancient-border-outer)',
                    '--spotlight-card-shadow': 'var(--shadow-card)',
                  } as React.CSSProperties
                }
                className="stagger-item !p-0 !rounded-[20px] flex"
              >
                <button
                  type="button"
                  onClick={() => handleSelectCard(card)}
                  className="relative z-[2] w-full p-4 text-left flex flex-col justify-between group rounded-[20px]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <h3 className="text-base font-bold text-[var(--text-primary)] group-hover:text-[var(--accent-gold)] transition">
                        {card.title}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-sans-ui font-bold border shrink-0 ${QUALITY_STYLES[card.quality]}`}
                      >
                        {card.quality}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-1.5 mb-2.5 font-sans-ui text-[11px]">
                      {card.race === 'yao' && (
                        <span className="px-2 py-0.5 rounded bg-[var(--accent-seal-soft)] text-[var(--accent-seal)] font-semibold">
                          妖族 · {card.yaoSpecies || '山野小妖'}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--accent-gold)]">
                        {formatRealmForRace(card.initialRealm, card.race === 'yao' || race === 'yao' ? 'yao' : 'human')}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--text-secondary)]">
                        {card.initialAge}岁 / 寿{card.initialMaxAge}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[var(--bg-surface-2)] text-[var(--text-secondary)]">
                        {card.region}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-[var(--text-secondary)] mb-3">
                      {card.summary}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2 font-sans-ui text-[11px]">
                    <span className="text-[var(--text-muted)] truncate">
                      随身物：{card.items.join('、')}
                    </span>
                    <span className="text-[var(--accent-gold)] shrink-0 flex items-center gap-0.5 font-medium">
                      择此入世
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              </SpotlightCard>
            ))}
          </div>
        </main>
      ) : (
        <main className="flex-1 w-full max-w-xl mx-auto px-4 py-5 pb-28 font-sans-ui">
          <div className="mb-4">
            <h1 className="text-xl font-bold tracking-wider text-[var(--text-primary)] font-serif mb-1">
              确认第一世命格与身世
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              可自由微调姓名、性别、初始境界与随身物。开局将严格尊重你的设定。
            </p>
          </div>

          <div className="scroll-card rounded-2xl p-4 space-y-3.5 text-xs">
            <div>
              <label className="block text-[var(--text-secondary)] mb-1">种族</label>
              <div className="grid grid-cols-2 gap-1.5">
                {([
                  ['human', '人族'],
                  ['yao', '妖族'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`draft-race-${id}`}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        race: id,
                        yaoSpecies: id === 'yao' ? draft.yaoSpecies.trim() || '鬼狐' : draft.yaoSpecies,
                      })
                    }
                    className={`py-2 rounded-xl border font-medium ${
                      draft.race === id
                        ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {draft.race === 'yao' && (
                <div className="mt-2 space-y-2">
                  <div className="grid grid-cols-3 gap-1.5">
                    {YAO_SPECIES_PRESETS.map((preset) => {
                      const active = draft.yaoSpecies.trim() === preset.name;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setDraft({ ...draft, yaoSpecies: preset.name })}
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
                    value={draft.yaoSpecies}
                    placeholder="自定义妖种，可手打任意妖怪名称"
                    onChange={(e) => setDraft({ ...draft, yaoSpecies: e.target.value })}
                    className="w-full min-w-0 rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                  />
                  {(() => {
                    const preset = getYaoSpeciesPreset(draft.yaoSpecies);
                    return (
                      <p className="text-[11px] leading-relaxed text-[var(--text-muted)] break-words">
                        {preset ? `${preset.name}：${preset.trait}` : '自定义妖种：开局后按你写下的本体来写。'}
                      </p>
                    );
                  })()}
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-2">
                <label className="block text-[var(--text-secondary)] mb-1">角色姓名</label>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-gold)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">性别</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {['男', '女'].map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setDraft({ ...draft, gender: g })}
                      className={`py-2 rounded-xl border font-medium ${
                        draft.gender === g
                          ? 'border-[var(--accent-gold)] bg-[var(--accent-gold-soft)] text-[var(--accent-gold)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)] text-[var(--text-secondary)]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="col-span-1">
                <label className="block text-[var(--text-secondary)] mb-1">初始年龄</label>
                <input
                  type="number"
                  min={10}
                  max={200}
                  value={draft.age}
                  onChange={(e) => setDraft({ ...draft, age: Number(e.target.value) })}
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </div>
              <div className="col-span-1">
                <label className="block text-[var(--text-secondary)] mb-1">寿元上限</label>
                <input
                  type="number"
                  min={50}
                  max={10000}
                  value={draft.maxAge}
                  onChange={(e) => {
                    setMaxAgeLocked(true);
                    setDraft({ ...draft, maxAge: Number(e.target.value) });
                  }}
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </div>
              <div className="col-span-1">
                <label className="block text-[var(--text-secondary)] mb-1">初始境界</label>
                <select
                  value={ALL_REALMS.includes(draft.realm) ? draft.realm : ''}
                  onChange={(e) => {
                    const realm = e.target.value;
                    if (!realm) return;
                    setDraft({
                      ...draft,
                      realm,
                      maxAge: maxAgeLocked ? draft.maxAge : getRealmBaseMaxAge(realm, 0),
                    });
                  }}
                  className="w-full rounded-xl px-2 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--accent-gold)]"
                >
                  {ALL_REALMS.map((r) => (
                    <option key={r} value={r}>
                      {formatRealmForRace(r, draft.race)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] -mt-1.5">
              <span className="text-[var(--text-muted)]">
                {maxAgeLocked
                  ? '寿元上限已手动设定，切换境界不再自动同步'
                  : `寿元上限随初始境界自动同步（当前推荐 ${getRealmBaseMaxAge(draft.realm, 0)} 岁）`}
              </span>
              {maxAgeLocked && (
                <button
                  type="button"
                  onClick={() => {
                    setMaxAgeLocked(false);
                    setDraft({ ...draft, maxAge: getRealmBaseMaxAge(draft.realm, 0) });
                  }}
                  className="shrink-0 text-[var(--accent-gold)] underline"
                >
                  恢复随境界同步
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">当世出身</label>
                <input
                  type="text"
                  value={draft.origin}
                  placeholder="留空默认：青州山野间出身微末的凡尘游子"
                  onChange={(e) => setDraft({ ...draft, origin: e.target.value })}
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">所在地域</label>
                <input
                  type="text"
                  value={draft.region}
                  onChange={(e) => setDraft({ ...draft, region: e.target.value })}
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">所属势力</label>
                <input
                  type="text"
                  value={draft.faction}
                  onChange={(e) => setDraft({ ...draft, faction: e.target.value })}
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-[var(--text-secondary)] mb-1">初始财物</label>
                <input
                  type="text"
                  value={draft.wealth}
                  onChange={(e) => setDraft({ ...draft, wealth: e.target.value })}
                  className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] mb-1">
                初始功法与百艺（顿号分隔）
              </label>
              <input
                type="text"
                value={draft.skillsText}
                onChange={(e) => setDraft({ ...draft, skillsText: e.target.value })}
                className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] mb-1">
                核心随身物（顿号分隔）
              </label>
              <input
                type="text"
                value={draft.itemsText}
                onChange={(e) => setDraft({ ...draft, itemsText: e.target.value })}
                className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-[var(--text-secondary)] mb-1">开局背景与场景</label>
              <textarea
                rows={4}
                value={draft.openingBackground}
                placeholder="自由填写第一世开局设定（留空将使用默认开局背景；开局严格尊重你设定的境界与身份）"
                onChange={(e) => setDraft({ ...draft, openingBackground: e.target.value })}
                className="w-full rounded-xl px-3 py-2 bg-[var(--bg-surface-2)] border border-[var(--border-subtle)] text-[var(--text-primary)] leading-relaxed focus:outline-none focus:border-[var(--accent-gold)]"
              />
            </div>
          </div>

          {/* Sticky Bottom CTA */}
          <div className="fixed bottom-0 inset-x-0 safe-bottom px-4 pt-3 pb-3 bg-[var(--bg-page)]/95 backdrop-blur-md border-t border-[var(--border-subtle)]">
            <div className="max-w-xl mx-auto flex gap-2.5">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] text-sm font-medium"
              >
                返回重选
              </button>
              <ClickSpark
                className="flex-1"
                sparkColor={['#cfa85f', '#f0cf84', '#e8cfa0']}
                sparkCount={10}
                sparkRadius={30}
                sparkSize={8}
                shape="star"
                duration={440}
                glow={0.35}
              >
                <button
                  type="button"
                  onClick={handleStartAdventure}
                  className="w-full py-3 px-5 rounded-2xl bg-[var(--accent-gold)] text-[var(--accent-gold-ink)] font-bold text-sm flex items-center justify-center gap-2 shadow-md"
                >
                  <ScrollText className="w-4 h-4" />
                  启卷入世 · 开启第一世
                  <Check className="w-4 h-4" />
                </button>
              </ClickSpark>
            </div>
          </div>
        </main>
      )}
    </div>
  );
};
