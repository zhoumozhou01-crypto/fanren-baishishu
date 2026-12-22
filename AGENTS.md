# AGENTS.md — 《凡人百世书》项目长期规范

本文件供后续新开对话窗口自动读取，确保每次协作都延续既有约束与代码风格。

## 1. 语言与沟通
- 全程使用**简体中文**进行回复、变更说明与 Git 提交信息。
- 回答保持简洁直接，涉及文件与符号时给出清晰路径。

## 2. 不可违背的红线
- **严禁改动 `src/data/worldbook.ts`** 完整世界书静态前缀，以及 `src/data/systemPrompt.ts` 中的 **`SYSTEM_PROMPT_STATIC_PREFIX`**，以保护 Prompt Caching 命中率。
- 保留现有核心业务与存档兼容性（如 `.json` 导入导出、旧存档兜底字段）。

## 3. 核心业务逻辑约定
- **物品与因果同步（`src/services/stateEngine.ts`）**：
  - `applyGameStatePayload` 保持**先执行 `removeSkills`，再执行 `addSkills`**（避免同回合更新剩余数量时误删）。
  - 物品按基础名（`extractSkillBaseName`）去重合并、智能扣减与消耗移除，丹药/符箓/令牌/玉简/法器等自动归类为 `随身物`。
  - 因果按归一化标题去重，支持宽松结案（`resolveKarma`）；面板中已了结因果默认折叠，支持手动切换/删除。
- **文风与人称（`src/data/backgrounds.ts` / `src/services/llmClient.ts`）**：
  - 创角背景卡（`summary`、`openingHook`）与默认正文统一为**「通俗大白话网文风 + 第二人称『你』」**。
  - AI 实时抽卡（「再抽 6 个」）同步联动当前 `writingStyle`（`plain` / `classical`）与 `narrativePerson`。
  - 剧情节奏遵循**张弛有度，严禁没事找事**：玩家闭关休整时允许安稳推进时间收获进展，不强行每回合塞新麻烦。
- **境界与品质硬映射（`src/data/worldRules.ts`）**：
  - 所有创角背景卡的 `quality` 必须通过 `deriveQualityByRealm(realm)` 统一映射与校验（包括 AI 实时抽卡结果）：
    - `普通`：凡人、武者·三流 / 三流武者、武者·二流 / 二流武者
    - `精良`：武者·一流 / 一流武者、小后天、大后天、小先天、大先天
    - `稀有`：通灵一重·入门（含所有通灵一重开局）
    - `传世`：通灵二重·初窥及以上更高修仙境界

## 4. UI、主题与移动端适配规范
- **双主题**：保持 `玄墨`（`ink`）与 `宣纸`（`paper`）双主题与平滑过渡，保证对比度达 WCAG AA；金色主按钮文字统一使用 `--accent-gold-ink` token。
- **移动端竖屏（390×844）**：
  - 顶栏单行水平居中不拥挤、不竖排折行、不截断境界名；图标/胶囊按钮统一高度并加 `shrink-0 whitespace-nowrap`。
  - 全屏侧边抽屉（`AttributesDrawer`、`MemoryVaultDrawer`、`WorldEventsDrawer`、`NpcBookDrawer`、`AchievementsDrawer` 等）在移动端使用 **`rounded-none border-l-0`**，桌面端保留 **`sm:rounded-l-3xl sm:border-l`**。
  - 底部弹窗（`ApiSettingsModal`、`ReincarnationModal` 等）使用对称圆角 **`rounded-t-3xl rounded-b-none sm:rounded-3xl`**。
  - 弹窗/抽屉底部操作栏保留安全区 **`pb-[max(1rem,env(safe-area-inset-bottom))]`**。
- **动效性能**：仅使用 GPU 合成属性（`transform` / `opacity` / `backdrop-filter`），保持 60fps 并尊重 `prefers-reduced-motion`。

## 5. 现有关键功能与资产
- **已集成 React Bits 组件**（零额外依赖，位于 `src/components/reactbits/`）：
  - `DarkVeil.tsx`（首页英雄区背景）
  - `ShinyText.tsx`（首页主标题）
  - `SpotlightCard.tsx`（首页存档卡与创角 6 张背景卡）
  - `ClickSpark.tsx`（核心行动主按钮点击火花）
  - `HoldButton.tsx`（删除存档长按确认）
- **核心扩展模块**：九州纪年（`worldYear` / `eraChronicles`）、百世问道录（24 项修仙成就与奖励）、纯 Web Audio 古风微音效与环境白噪音（默认静音）。
- **设计升级前备份**（如需一键回退，请勿擅自删除）：
  - 分支：`backup/pre-design-upgrade`
  - 标签：`pre-design-upgrade`（指向 `2f40be5`）

## 6. 构建、部署与安全规范
- 每次修改应用代码后，必须运行 **`npm run build`** 验证 0 报错，再提交并推送至 **`main`** 分支触发 GitHub Pages 自动部署。
- 若需引入新的第三方组件或安装 Skill，**只认 GitHub 官方原仓库**并先做静态安全排查，绝不盲目安装 `skills.sh` 等排行榜来源内容。
