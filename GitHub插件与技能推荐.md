# 天枢可用：GitHub 插件（MCP）与技能（Skills）精选清单

> 检索时间：本轮 · 来源：GitHub 仓库 + MCP 注册表 + 技能市场
> 筛选前提：**天枢是离线优先的私有构建**，所以「本地运行 / 无云依赖 / 许可干净」是硬门槛，
> 云端 SaaS 类服务器（Stripe / Notion / Atlassian 等）虽然热门，这里一律不推荐。

---

## 一、先说清楚：你已经有什么

天枢内置的东西比一般用户想象的多，**下面这些不用再装**：

**技能（`resources/skills/`，11 个）**
`cherry-browser`、`cherry-computer`、`cherry-tool-guide`、`find-skills`、`office-transform`、
`skill-creator`、`webapp-testing`、`pdf`、`docx`、`pptx`、`xlsx`

**内置 MCP（15 个）**
`filesystem`、`fetch`、`git`、`memory`、`sequentialThinking`、`braveSearch`、`python`、
`browser`、`difyKnowledge`、`flomo`、`qveris`、`hub`、`didiMcp`、`nowledgeMem`、`mcpAutoInstall`

**自研能力（不走 MCP）**
`ComputerUseService`（桌面自动化）、`BrowserSessionService`、知识库、笔记、定时任务

所以下面的推荐**刻意避开了重复**。凡是天枢已覆盖的，我不列。

---

## 二、MCP 服务器推荐（按对你的价值排序）

### 🥇 1. Serena — 语义级代码检索与编辑

| | |
|---|---|
| 仓库 | [`oraios/serena`](https://github.com/oraios/serena) |
| 星数 | ~31.4k（近 61 天 +2,090，活跃） |
| 许可 | **GPL-3.0-or-later**（SolidLSP 层是 MIT） |
| 运行 | 本地 stdio（`uvx --from git+https://github.com/oraios/serena serena start-mcp-server`） |

**为什么对你有用**：天枢本身是个 164 万行的 TypeScript 仓库。`filesystem` + `grep` 只能做文本级搜索，Serena 做的是**符号级**（找引用、改函数体、重命名），靠 LSP 后端，支持 40+ 语言。我这几轮在你仓库里翻代码，如果接上它会省掉大量 grep。

**注意**：GPL-3.0 有 copyleft 义务 —— 自用没问题，但**如果哪天你要分发天枢，别把它打进安装包**。它作为独立进程跑反而是安全的。

**装法**：天枢设置 → MCP → 添加，命令用 `uvx`（需要本机有 uv）。

---

### 🥈 2. Chrome DevTools MCP — 浏览器深层调试

| | |
|---|---|
| 仓库 | [`ChromeDevTools/chrome-devtools-mcp`](https://github.com/ChromeDevTools/chrome-devtools-mcp) |
| 星数 | ~55.6k（官方，Apache-2.0，最后提交 0 天前） |
| 运行 | 本地 stdio，npm 包 `chrome-devtools-mcp` |

**为什么对你有用**：天枢是 Electron 应用，你已经踩过「tab bar 用 console.log 当传输通道」这种坑。这个服务器能抓 console、看网络请求、录性能 trace、拿带 sourcemap 的堆栈 —— 调试渲染层比盲目加日志强得多。

**和已有的 `browser` 内置 MCP 的区别**：内置那个是**给智能体用的浏览器自动化**（开标签、点击、导航）；Chrome DevTools 是**给你调试用的开发者工具**。用途不重叠。

**注意**：它用 puppeteer 驱动一个独立的 Chrome 实例，会吃内存。按需开，别常驻。

---

### 🥉 3. Context7 — 实时库文档注入

| | |
|---|---|
| 仓库 | [`upstash/context7`](https://github.com/upstash/context7) |
| 星数 | ~64.8k（官方，MIT，活跃） |
| 运行 | 远程 / 本地均可 |

**为什么对你有用**：天枢的技术栈版本都很新（Rolldown、TanStack Router、AI SDK 6、Vitest 5、oxlint 1.80），模型对这些的训练数据往往落后。Context7 在提问时注入当前版本的官方文档。

**⚠️ 但对你的离线构建是个问题**：它的主用法是**远程服务**，需要联网。有本地模式但要自己搭索引。

**结论**：**你的场景下优先级应该降到最低**，除非你愿意接受联网。我把它列出来是因为如果哪天你恢复联网，它是这个类别里最值得的一个。

---

### 4. Basic Memory / QMD — 本地 Markdown 知识库

| | |
|---|---|
| 仓库 | [`basicmachines-co/basic-memory`](https://github.com/basicmachines-co/basic-memory)（~4.6k 星，AGPL-3.0） |
| 备选 | **QMD**（~31k 星，本地 markdown 混合检索，npm 周下载 58k） |
| 运行 | 本地 stdio |

**为什么对你有用**：你已经有 `nowledgeMem` 和 `memory` 两个内置服务器。这个是**双向 Markdown 磁盘同步** —— AI 和你写同一批 `.md` 文件，还能直接被 Obsidian 打开。如果你有 Obsidian 仓库，这是最自然的衔接。

**⚠️ 重复度高**：和内置 `memory`（知识图谱）+ `nowledgeMem` 功能重叠。**除非你确实需要 Markdown 双向同步，否则不值得装第三个记忆系统。**

---

### 5. SQLite 技能/MCP — 直查你的天枢数据库

这个类别**没有单一权威项目**，但思路对你很实用：我已经验证过天枢的数据库在
`%APPDATA%\tianshu\Data\tianshu.sqlite`（9.7 MB，59 张表）。

内置 `filesystem` 只能读文件不能查库。如果你想让我直接分析会话/用量/模型配置，
一个 SQLite 访问能力就很值。候选：

- [`SecureSkills-io/sqlite-skill`](https://github.com/SecureSkills-io/sqlite-skill)（零依赖，用系统 `sqlite3`，`--json` 输出）
- 技能市场里的 `eyadsibai/ltk/document-processing`（1,291 次安装，热度最高）

**但注意**：`modelcontextprotocol/servers` 官方的 SQLite 参考实现**已归档**
（`servers-archived`），别照着旧教程装。

---

### 不建议装的（说明理由，省你时间）

| 项目 | 为什么不推荐 |
|---|---|
| `punkpeye/awesome-mcp-servers`（97.7k 星） | 它是**清单不是服务器**。README 自己说星数衡量的是发现度不是可靠性，列在上面的项目可能一年没更新 |
| `modelcontextprotocol/servers`（89.6k 星） | 官方 README **明确警告**：这些是**教学示例，非生产可用**。而且你要的 filesystem/fetch/git/memory/sequentialthinking **天枢已内置** |
| Serena 的 JetBrains 后端 | 付费插件，且不支持 Rider/CLion |
| 各种云 SaaS 服务器 | 与你的离线设计目标冲突 |

---

## 三、技能（Skills）推荐

技能比 MCP 更轻、更安全（纯文本指令，不执行代码），**更适合你的离线场景**。

### 权威技能仓库（找技能的源头）

| 仓库 | 星数 | 定位 |
|---|---|---|
| [`anthropics/skills`](https://github.com/anthropics/skills) | 官方 | 你现有的 pdf/docx/pptx/xlsx 就来自这里 |
| [`VoltAgent/awesome-agent-skills`](https://github.com/VoltAgent/awesome-agent-skills) | ~37.2k | **最值得看**：1,497+ 技能，明确标榜「人工挑选，非 AI 批量生成」，官方团队贡献为主 |
| [`heilcheng/awesome-agent-skills`](https://github.com/heilcheng/awesome-agent-skills) | — | 同一个维护者的镜像站，附 `agent-skill.co` 在线目录 |
| [`ComposioHQ/awesome-claude-skills`](https://github.com/ComposioHQ/awesome-claude-skills) | ~79.5k | 量大（1000+），但**AI 生成比例高**，需逐个甄别 |
| [`appssemble/awesome-skill-md`](https://github.com/appssemble/awesome-skill-md) | — | 256 个精挑仓库，含各家官方（Vercel / Google / HuggingFace / Microsoft / .NET / Android） |

**我的建议**：优先看 **VoltAgent**（质量）和 **appssemble**（有官方背书），
把 ComposioHQ 当搜索词来源而不是直接安装源 —— 79.5k 星里有大量批量生成内容。

### 具体到你的场景，值得优先看的技能类别

1. **Office 深化** —— 你已有 xlsx/docx/pptx/pdf，但缺 `doc-coauthoring`（协作式文档编辑）
   和 `office-transform` 的高级用法。`anthropics/doc-coauthoring` 是官方的。
2. **数据分析** —— 你本机有 Ollama + llama.cpp，做本地数据分析很合适。
   `AlexMercedCoder/MagAgent` 的 `data-analysis` 技能是 pandas + SQLite 组合，思路可直接借鉴。
3. **代码审查/重构** —— Trail of Bits 的安全审查技能系列（在 VoltAgent 清单里），
   对你这种要长期维护的 fork 有用。
4. **图表/可视化** —— `anthropics/algorithmic-art`、`canvas-design`，本地跑无依赖。

### 装法（天枢专用）

天枢的技能是**目录同步**机制（`installBuiltinSkills()`）：
- 内置技能从 `resources/skills/` 同步到 `{userData}/Data/Skills/{folderName}/`
- 每个技能有 `.version` 文件记录版本，启动时比对版本 + 内容哈希
- **手工放进 `Data/Skills/` 的技能不会被内置同步覆盖**

所以第三方技能直接放 `{userData}\Data\Skills\` 即可（Windows 上即 `%APPDATA%\tianshu\Data\Skills\`），
**不要**塞进 `resources/skills/`（那是内置区，会被同步逻辑管）。

也可以用天枢自带的 `find-skills` 技能从 [skills.sh](https://skills.sh) 搜索安装。

---

## 四、如果只让我推荐三个

万一你不想看完整清单，按这个顺序：

1. **Serena**（MCP）—— 天枢是 164 万行代码库，符号级检索的收益最直接。GPL 注意别打包分发。
2. **VoltAgent/awesome-agent-skills**（技能源）—— 当作你挑技能的入口，质量比其他 awesome 列表高。
3. **Chrome DevTools MCP** —— 你调 Electron 渲染层时会明显省时间。按需开。

Context7 我特意没放进前三个：**它需要联网，与你的离线设计冲突**。等你哪天恢复联网再说。

---

## 五、我核实过的信息与没核实的

**已核实（有来源）**：
- Serena 31.4k 星 / GPL-3.0 / 活跃 / 本地 stdio
- Chrome DevTools MCP 55.6k 星 / Apache-2.0 / 官方 / 最后提交当天
- Context7 64.8k 星 / MIT / 官方
- 官方 `modelcontextprotocol/servers` 明确自述为「参考实现，非生产可用」，SQLite 参考实现已归档
- VoltAgent 37.2k 星 / MIT / 「人工挑选」
- ComposioHQ 79.5k 星 / 1000+ 技能 / 自述含 AI 生成内容
- Basic Memory 4.6k 星 / AGPL-3.0

**没核实（别当事实用）**：
- 各 MCP 在 **Windows** 下的实际可用性（多数文档默认 macOS/Linux）
- 和天枢内置同名能力的**实际冲突情况**（需实测才知）
- 各技能的真实质量（我只看了仓库定位和描述，没逐个读 SKILL.md）

**建议的验证顺序**：先装 Serena 试一天（最能直接解决你看代码的痛点），
再决定要不要碰其他的。别一次装一堆 —— 每个 MCP 都占上下文预算。
