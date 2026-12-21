import {
  APTITUDE_TIERS,
  BLOODLINE_TIERS,
  COMPREHENSION_TIERS,
  DESTINY_TRAITS,
  getSingleLifeOptionMeta,
} from '../data/worldRules';
import type { GameStatePayload, SaveSlot } from '../types/game';

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const id = window.setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        window.clearTimeout(id);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

function nextRealmOf(current: string): string {
  const ladder = [
    '凡人',
    '武者·三流',
    '武者·二流',
    '武者·一流',
    '武者·小后天',
    '武者·大后天',
    '武者·小先天',
    '武者·大先天',
    '通灵一重·入门',
    '通灵二重·初窥',
    '通灵三重·凝神',
    '通灵四重·神识',
    '通灵五重·神通',
    '通灵六重·灵台',
  ];
  const idx = ladder.indexOf(current);
  if (idx === -1) return '通灵一重·入门';
  return ladder[Math.min(idx + 1, ladder.length - 1)];
}

function buildMockResponse(save: SaveSlot, userAction: string, isOpening: boolean): string {
  const s = save.state;
  const turnCount = save.messages.filter((m) => m.role === 'assistant').length;
  const apt = APTITUDE_TIERS[s.heritage.aptitudeIndex]?.name ?? '凡品下';
  const comp = COMPREHENSION_TIERS[s.heritage.comprehensionIndex]?.name ?? '平庸';
  const blood = BLOODLINE_TIERS[s.heritage.bloodlineIndex]?.name ?? '凡胎';

  // 1. Opening of Life 1
  if (isOpening && s.lifeNumber === 1) {
    const narrative = `暮色沉沉，寒风掠过${s.identity.region}的檐角。你名为${s.identity.name}，年方${s.age}载，身负${s.realm}修为，出身于「${s.identity.origin}」。${s.openingBackground}

夜半灯油将尽之际，你于怀中触得一卷触手冰凉的无字黑书。书页无风自动，泛起一缕微不可察的鎏金墨痕——《凡人百世书》。一行小字缓缓浮现于识海深处：“凡躯百世，岁月为舟；身死道不消，因果自长存。”

你心头微震，忽闻窗外有更夫低声叹道：“这年月，紫衣门的人又在城里抓人了，夜里可别出门。”你垂眸看向掌心，**识海中那卷黑书已与神魂隐隐相连**，【凡人百世书】四个古篆在意识深处缓缓亮起。

窗外更鼓三响，远方山影如墨。仙凡隔绝的茫茫世道就在脚下，你是选择按兵不动、暗中蓄力，还是趁夜走入坊市风波？`;

    const payload: GameStatePayload = {
      ageDelta: 0,
      hp: s.hp,
      maxHp: s.maxHp,
      realm: s.realm,
      region: s.identity.region,
      faction: s.identity.faction,
      wealth: s.wealth,
      memory_updates: [
        {
          action: 'add',
          category: 'karma',
          title: '初启《凡人百世书》',
          content: `于${s.identity.region}夜半灯尽时觉醒无字黑书《凡人百世书》，得百世轮回之机，肉身虽陨而因果底蕴不灭。`,
          tags: ['凡人百世书', s.identity.region, s.identity.name],
          importance: 5,
          status: 'active',
        },
        {
          action: 'add',
          category: 'location',
          title: `${s.identity.region}初落脚处`,
          content: `第一世起始之地为${s.identity.region}，出身「${s.identity.origin}」，周边暗流涌动，青云集坊市与紫衣门势力皆在此境活动。`,
          tags: [s.identity.region, '青云集', '紫衣门'],
          importance: 3,
          status: 'active',
        },
      ],
      highlightEvent: {
        type: 'echo',
        title: '初启《凡人百世书》',
        detail: '识海生金页，凡躯自此得百世之机。',
      },
      choices: [
        '闭门静修吐纳，先摸清自身根骨与百世书玄机',
        '前往青云集坊市打听修仙界行情与灵药消息',
        '整理随身旧物，顺着线索探查附近古庙异动',
        '趁夜赴险，截杀城外落单的紫衣门外门弟子（极险）',
      ],
      triggerReincarnation: false,
      settlement: null,
    };
    return `${narrative}
<game_state>
${JSON.stringify(payload)}
</game_state>`;
  }

  // 2. Opening of Life 2+ (Reincarnation)
  if (isOpening && s.lifeNumber > 1) {
    const prevLife = save.pastLives[save.pastLives.length - 1];
    const traitNames = s.heritage.traits
      .map((id) => DESTINY_TRAITS.find((t) => t.id === id)?.name)
      .filter(Boolean)
      .join('、');
    const opts = s.heritage.activeSingleLifeOptions;
    const hasSectBias = opts.includes('region_bias_sect');
    const hasFamilyBias = opts.includes('region_bias_family');
    const hasPrefectureBias = opts.includes('region_bias_prefecture') || opts.includes('region_bias');
    const hasRelicSense = opts.includes('relic_sense');
    const hasHeavenVeil = opts.includes('heaven_veil');
    const hasSpiritGuard = opts.includes('spirit_guard');
    const imprintOptId = opts.find((id) => id.startsWith('imprint_art'));
    const imprintMeta = imprintOptId ? getSingleLifeOptionMeta(imprintOptId) : undefined;

    const birthPlaceText = hasSectBias
      ? `${s.identity.region}，灵雾缭绕的修仙小族别院（或将门大宗山脚）中，十六岁的你自宿慧阵痛中骤然睁眼。`
      : hasFamilyBias
        ? `${s.identity.region}，青瓦高墙的世家偏院里，十六岁的你自一场大病中骤然苏醒。`
        : hasPrefectureBias
          ? `${s.identity.region}一处定向投生的州府寒门小院内，十六岁的你自高烧昏迷中骤然睁眼。`
          : `${s.identity.region}一处简陋农舍中，十六岁的你自高烧昏迷中骤然睁眼。`;

    const customEffects: string[] = [];
    if (imprintMeta) {
      customEffects.push(`神魂中【${imprintMeta.name}】灼灼生辉，前世核心功法与百艺感悟历历在目，重修速度远胜常人`);
    }
    if (hasRelicSense) {
      customEffects.push('胸口隐隐浮现【残物感应】的微弱方位牵引，指向前世遗落随身法宝与旧洞府的东南荒山');
    }
    if (hasSpiritGuard) {
      customEffects.push('【随书渡灵】金光流转，前世认主的残魂器灵安然随书苏醒，未曾流落红尘');
    }
    if (hasHeavenVeil) {
      customEffects.push('一层灰蒙雾气悄然笼罩命格，【天机遮蔽】已令高阶大能与前世宿敌难以借因果卜算寻踪');
    }

    const karmaEcho = s.karma.length > 0 ? `隐约间，你记起前世留下的因果「${s.karma[0].title}」，不知历经数十载春秋后，故地是否已成荒冢。` : '';
    const customClause = customEffects.length > 0 ? `\n\n${customEffects.join('；')}。` : '';

    const narrative = `光阴如刃，距第${prevLife ? prevLife.lifeNumber : s.lifeNumber - 1}世身陨，世间已悄悄流过六十余载寒暑。

${birthPlaceText}识海深处，《凡人百世书》翻开第${s.lifeNumber}页，前世记忆如潮水倒灌。你细细内视己身：今世根骨已蜕变为【${apt}】、悟性【${comp}】、血脉【${blood}】${traitNames ? `，更有永久命格【${traitNames}】隐隐护持` : ''}，寿元上限达${s.maxAge}载。${customClause}

旧日习得的功法虽沦为脑海残影、须从凡躯重新打熬，但见识与心境早已非昔日吴下阿蒙。隔壁传来老妇人的絮语：“这孩子烧了三天三夜，竟是醒过来了。”你闭目凝神，前世所修《基础吐纳诀》的行气路线仍**历历在目**。${karmaEcho}屋外鸡鸣初起，第${s.lifeNumber}世的漫漫仙途，自此再启。`;

    const openingMemories: GameStatePayload['memory_updates'] = [
      {
        action: 'add',
        category: hasRelicSense ? 'location' : 'event',
        title: hasRelicSense
          ? `第${s.lifeNumber}世·残物感应方位牵引`
          : `第${s.lifeNumber}世·宿慧苏醒与新起点`,
        content: hasRelicSense
          ? `第${s.lifeNumber}世于${s.identity.region}苏醒，凭【残物感应】隐约察觉前世核心遗物与旧藏宝处位于东南荒山一带，待修为稍稳即可暗中探寻。`
          : `第${s.lifeNumber}世于${s.identity.region}以「${s.identity.origin}」身份重启仙途，资质【${apt}】、悟性【${comp}】、血脉【${blood}】。`,
        tags: [
          s.identity.region,
          ...(hasRelicSense ? ['残物感应', '前世遗物'] : ['转世苏醒']),
          ...(imprintMeta ? [imprintMeta.tierLabel ?? '功法刻印'] : []),
        ],
        importance: 4,
      },
    ];

    const payload: GameStatePayload = {
      ageDelta: 0,
      hp: s.maxHp,
      maxHp: s.maxHp,
      realm: '凡人',
      region: s.identity.region,
      faction: s.identity.faction,
      wealth: s.wealth,
      memory_updates: openingMemories,
      highlightEvent: {
        type: 'echo',
        title: `第 ${s.lifeNumber} 世·宿慧重醒`,
        detail: `资质【${apt}】·血脉【${blood}】，沧海桑田再入红尘。`,
      },
      choices: [
        imprintMeta
          ? `趁少年筋骨未定，借【${imprintMeta.tierLabel ?? '深度刻印'}】迅速重修前世绝学`
          : '趁少年筋骨未定，依前世记忆重修吐纳打熬气血',
        hasRelicSense
          ? '循着【残物感应】的微弱方位牵引，暗中打探前世遗物下落'
          : '离乡北上青云集坊市，探听数十载后的势力变迁',
        '寻访前世留下的藏物旧址与故人遗脉',
      ],
      triggerReincarnation: false,
      settlement: null,
    };
    return `${narrative}
<game_state>
${JSON.stringify(payload)}
</game_state>`;
  }

  // 3. Death / Reincarnation trigger (perilous action, explicit death keyword, or low HP/age)
  const act = userAction.trim();
  const wantsPeril =
    act.includes('截杀') ||
    act.includes('死战') ||
    act.includes('赴死') ||
    act.includes('自绝') ||
    act.includes('极险') ||
    act.includes('硬闯') ||
    act.includes('身陨') ||
    s.hp <= 25 ||
    s.age + 2 >= s.maxAge;

  if (wantsPeril) {
    const pts = s.realm.includes('通灵') ? 75 : s.realm.includes('武者') ? 45 : 35;
    const rating = s.realm.includes('通灵') ? '惊鸿' : '坚韧';
    const narrative = `寒风卷起血腥气。面对迎面压来的阴冷灵压，你咬牙运转残存气血，不退反进。对方冷哼一声：“不知死活的蝼蚁，也敢挡【紫衣门】的路？”袖中乌黑飞刃化作一道寒芒洞穿护体劲气，剧痛瞬间撕裂肺腑。

你踉跄跌落青石阶下，鲜血染透衣襟。意识涣散之际，识海深处的《凡人百世书》骤然大放鎏金微光，将你这一世的执念、见闻与未竟之恨尽数铭刻于书页之上。

“这一世……终究差了些火候。”**此世寿数至此而尽**，风声渐远，黑暗如潮水合拢，百世书缓缓合上当前一页，等待下一世的重开。`;

    const payload: GameStatePayload = {
      ageDelta: 1,
      hp: 0,
      maxHp: s.maxHp,
      realm: s.realm,
      highlightEvent: {
        type: 'crisis',
        title: '身死道消 · 书页合卷',
        detail: '肉身陨落，百世书启动轮回结算。',
      },
      choices: [],
      triggerReincarnation: true,
      settlement: {
        summary: `第 ${s.lifeNumber} 世「${s.identity.name}」历尽坎坷，止步${s.realm}，终年 ${s.age + 1} 岁。虽殒于强敌之手，然一腔孤勇与修道见闻皆已化作来世资粮。`,
        rating,
        pointsEarned: pts,
        causeOfDeath: '力战强敌，气血耗尽身陨',
        highlightEvents: [
          `觉醒《凡人百世书》并历练于${s.identity.region}`,
          `最终修为：${s.realm}`,
        ],
      },
    };
    return `${narrative}
<game_state>
${JSON.stringify(payload)}
</game_state>`;
  }

  // 4. Cultivation / Meditation action -> time skip + realm breakthrough
  if (act.includes('修') || act.includes('吐纳') || act.includes('闭关') || act.includes('重修')) {
    const promoted = nextRealmOf(s.realm);
    const years = 2;
    const narrative = `你摒弃杂念，择一处僻静之所日夜打熬筋骨、吐纳气息。春去秋来，两载寒暑倏忽而过。

${s.skills.some((k) => k.isPastLifeMemory) ? '前世记忆中的行气关窍在脑海逐一印证，原本晦涩的经脉竟如老马识途般贯通。' : '枯坐寒窗虽苦，但在《凡人百世书》微弱灵韵潜移默化之下，你终究摸到了一丝气血凝练的门槛。'}

某日黎明，丹田内一声闷响，浊气尽吐，你的修为水到渠成踏入【${promoted}】！只是市井流言渐起，坊市近来灵石愈发紧俏，光靠苦坐已难以为继。邻座的老修士摇头道：“如今一块下品灵石，能换的粮食都比往年少了三成。”`;

    const payload: GameStatePayload = {
      ageDelta: years,
      hp: Math.min(s.maxHp + 15, s.hp + 20),
      maxHp: s.maxHp + 15,
      realm: promoted,
      addSkills:
        turnCount % 2 === 0
          ? [{ name: '敛息藏气诀', category: '功法', rank: '入门' }]
          : [],
      memory_updates: [
        {
          action: 'add',
          category: 'technique',
          title: `第${s.lifeNumber}世破境${promoted}`,
          content: `苦修两载寒暑，于${s.identity.region}顺利踏入${promoted}，并摸索出吐纳敛息之法，亦察觉坊市灵石日益紧俏。`,
          tags: [promoted, '吐纳', '敛息藏气诀', s.identity.region],
          importance: 4,
          status: 'active',
        },
      ],
      highlightEvent: {
        type: 'breakthrough',
        title: `破境成功 · ${promoted}`,
        detail: `寒暑两载水磨工夫，修为更进一层。`,
      },
      choices: [
        '前往坊市采买灵材，顺便接一桩稳妥差事赚取灵石',
        '在深山隐秘岩缝布下标记，埋藏一处跨世备用藏物洞府',
        '服下一枚来路不明的廉价增气丹药强行冲关',
        '趁夜硬闯紫衣门外门据点夺取灵石（极险，可能身陨）',
      ],
      triggerReincarnation: false,
      settlement: null,
    };
    return `${narrative}
<game_state>
${JSON.stringify(payload)}
</game_state>`;
  }

  // 5. Pill / Alchemy action -> pill toxicity demonstration
  if (act.includes('丹') || act.includes('药')) {
    const narrative = `你自袖中取出那枚色泽略显浑浊的丹药吞入腹中。药力轰然化开，经脉瞬间滚烫如灼，灵气虽暴涨一截，却也在经脉壁垒上留下一层挥之不去的沉滞丹毒。

你强忍脏腑刺痛盘膝炼化三日，气血略损，却也借此看清了修仙界丹道“是药三分毒”的铁律。丹坊掌柜远远望见，淡淡提醒：“客官，**丹毒**郁结可不是一日能化的，若要清毒，少说也得备下三五块下品灵石。”看来日后若非万不得已，万不可滥服劣丹。`;

    const payload: GameStatePayload = {
      ageDelta: 1,
      hp: Math.max(15, s.hp - 12),
      maxHp: s.maxHp,
      pillToxicityDelta: 14,
      wealth: '下品灵石×6、碎银五两',
      choices: [
        '静心调息排毒，放缓进境步调',
        '前往青云集丹坊打听清毒灵茶与炼丹百艺',
        '孤注一掷，硬闯紫衣门矿场劫掠灵石（极险，可能身陨）',
      ],
      triggerReincarnation: false,
      settlement: null,
    };
    return `${narrative}
<game_state>
${JSON.stringify(payload)}
</game_state>`;
  }

  // 6. Exploration / Market / Karma stash
  const narrative = `你按心中所想付诸行动：「${act.slice(0, 40)}」。

青石长街雾气未散，往来修士与江湖客皆神色匆匆。你谨慎避开几名身着紫衣的狠辣宗门弟子，摊主压低嗓音道：“这卷《小隐阵图》虽残，藏东西却是极稳妥的，三块下品灵石，不二价。”你在角落摊位以微薄代价换得几块成色尚可的下品灵石与一卷残破阵图《小隐阵图》，并顺手在城外寒山北坡一处隐蔽枯松下记下了地形坐标，以备不时之需。

临近黄昏，茶楼里有人压低声音道：“听说三十年一开的【刀祖古墓】将近，紫衣门的人已经提前封了山口。”青州暗流已然涌动，你暗自记下这则**关键线索**。`;

  const payload: GameStatePayload = {
    ageDelta: 1,
    hp: Math.max(20, s.hp - 8),
    maxHp: s.maxHp,
    wealth: '下品灵石×15、纹银十两',
    addSkills: [{ name: '残破小隐阵图', category: '百艺', rank: '一品' }],
    addKarma: [
      {
        title: '寒山北坡枯松坐标',
        detail: `第${s.lifeNumber}世于寒山北坡暗记的隐秘岩穴，可供后世藏宝避祸。`,
      },
    ],
    memory_updates: [
      {
        action: 'add',
        category: 'location',
        title: '寒山北坡枯松暗穴',
        content: `于城外寒山北坡枯松下暗中记下一处隐蔽岩穴坐标，地势偏僻少人涉足，可作跨世藏宝与避祸之所。`,
        tags: ['寒山北坡', '藏宝洞府', '残破小隐阵图'],
        importance: 4,
        status: 'active',
      },
      {
        action: 'add',
        category: 'event',
        title: '刀祖古墓三十载将启',
        content: `茶楼偶闻青州秘闻：三十年一开的刀祖古墓开启在即，紫衣门与各方散修皆暗中集结，青州风雨欲来。`,
        tags: ['刀祖古墓', '紫衣门', '青州'],
        importance: 4,
        status: 'active',
      },
    ],
    highlightEvent: {
      type: 'treasure',
      title: '坊市拾遗 · 得残阵图',
      detail: '获下品灵石与一品残阵，并埋下跨世因果坐标。',
    },
    choices: [
      '回居所闭门苦修，借灵石冲击下一重境界',
      '前往百草镇打听丹道与解毒偏方',
      '暗中跟踪紫衣门执事，趁夜硬闯其据点（极险，可能身陨）',
    ],
    triggerReincarnation: false,
    settlement: null,
  };
  return `${narrative}
<game_state>
${JSON.stringify(payload)}
</game_state>`;
}

/** 离线演示模式：为示例回复补充随机事件板更新 */
function withMockEvents(save: SaveSlot, userAction: string, isOpening: boolean, full: string): string {
  const start = full.lastIndexOf('<game_state>');
  const end = full.lastIndexOf('</game_state>');
  if (start === -1 || end === -1) return full;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(full.slice(start + '<game_state>'.length, end));
  } catch {
    return full;
  }
  const region = save.state.identity.region || '青石镇';
  const life = save.state.lifeNumber;
  const active = (save.worldEvents ?? []).filter((e) => e.status === 'active' && e.lifeNumber === life);
  const add: Array<Record<string, string>> = [];
  const resolve: string[] = [];
  const danger = {
    title: '紫衣门暗探盯上了你',
    summary: '你无意中撞见紫衣门的秘密，对方已派人四处打听你的下落，拖得越久越危险，可能被通缉甚至遭追杀。',
    location: region,
    category: 'danger',
    risk: '高险',
  };
  const opportunity = {
    title: '高阶秘境即将开启',
    summary: '城外古洞的禁制松动，据说里面有前人留下的功法，但觊觎的修士不少，去晚了可能被抢，还可能遇上埋伏。',
    location: '城外古洞',
    category: 'opportunity',
    risk: '中险',
  };
  const m = userAction.match(/我决定去处理这件事：【(.+?)】/);
  let narrativePrefix = '';
  if (isOpening) {
    // 宁缺毋滥：开局只刷 1 条险情事件
    if (active.length === 0) add.push(danger);
  } else if (m) {
    const target = active.find((e) => e.title === m[1]);
    if (target) resolve.push(target.id);
    const existsOpp = (save.worldEvents ?? []).some((e) => e.title === opportunity.title && e.lifeNumber === life);
    if (!existsOpp && active.length - resolve.length < 3) add.push(opportunity);
  } else {
    // 无关日常回合：未处理的险情主动找上门纠缠
    const threat = active.find((e) => e.category === 'danger');
    if (threat) {
      const elapsed = typeof threat.turnsElapsed === 'number' ? threat.turnsElapsed : 0;
      narrativePrefix =
        elapsed >= 1
          ? '你正忙着自己的事，街口忽然贴出一张新的通缉画像，画上的人竟与你有几分相似。巷口两个戴斗笠的汉子压低声音：「就是他，跟紧点，别让他跑了。」紫衣门的暗探已经盯上你，【' + threat.title + '】这桩麻烦正在步步紧逼。\n\n'
          : '街角有个陌生面孔朝你这边多看了两眼，又很快低下头去，像是在记你的样子。【' + threat.title + '】的风声似乎已经传开了。\n\n';
    }
  }
  if (add.length > 0 || resolve.length > 0) payload.event_updates = { add, resolve };
  // 离线演示同步产出示例 NPC 与好感变动
  const existingNpcs = save.npcs ?? [];
  if (isOpening && existingNpcs.length === 0) {
    payload.npc_updates = [
      {
        name: '李老倌',
        title: region + '回春堂掌柜',
        gender: '男',
        realm: '凡人',
        appearance: '花白胡须，灰布长衫，袖口常沾草药渍',
        personality: '世故热心、嘴碎惜命',
        affinityDelta: 15,
        status: 'alive',
        summary: '初到' + region + '时曾提点过你坊市规矩，对你略有照拂。',
      },
      {
        name: '周执事',
        title: '紫衣门外门执事',
        gender: '男',
        realm: '通灵二重·小成',
        appearance: '面色阴鸷，紫纹黑袍，腰悬寒铁令',
        personality: '阴狠多疑、睚眦必报',
        affinityDelta: -35,
        status: 'alive',
        summary: '怀疑你撞破了紫衣门在镇上的勾当，已暗中派人盯梢。',
      },
    ];
  } else if (/李老倌/.test(userAction)) {
    payload.npc_updates = [
      { name: '李老倌', affinityDelta: 12, summary: '你专程登门拜访，李老倌悄悄塞给你半瓶金疮药并提醒你避开紫衣门暗探。' },
    ];
  }
  const body = narrativePrefix + full.slice(0, start);
  return body + '<game_state>\n' + JSON.stringify(payload) + '\n</game_state>' + full.slice(end + '</game_state>'.length);
}

export async function streamMockCompletion(
  save: SaveSlot,
  userAction: string,
  isOpening: boolean,
  onChunk: (fullTextSoFar: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const full = withMockEvents(save, userAction, isOpening, buildMockResponse(save, userAction, isOpening));
  let cursor = 0;
  const step = 12;
  while (cursor < full.length) {
    cursor = Math.min(full.length, cursor + step);
    onChunk(full.slice(0, cursor));
    await delay(14, signal);
  }
  return full;
}
