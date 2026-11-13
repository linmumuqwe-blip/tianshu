# 天枢 macOS 验证交接单（v2.2.1）

> 目的：在**没有 DeepSeek Harness（DSH）**的 macOS 机器（黑苹果 / x64）上，从源码构建天枢、跑起来、按清单逐项验证，并把结果回传。
>
> 这份文档是自包含的：所有命令都能直接在 macOS 终端里执行，不需要 DSH、不需要任何 Windows 环境。
>
> 仓库：`D:\work\tianshu`（Windows 侧已完成开发与 Windows 包验证）
> 版本：`2.2.1`　标签：`v2.2.1-tianshu.5`（含本交接单）　产品名：`天枢`（`com.tianshu.desktop`）

---

## 0. 你要交付什么

1. 一张**验收清单**（第 7 节）的填写结果：每项 `通过 / 失败 / 不适用`，失败附截图或日志。
2. 命令输出：`uname -m`、`sw_vers`、`node -v`、`pnpm -v`、构建命令的结尾输出。
3. 截图：启动主界面、账户菜单、设置→关于我们、设置→技能、设置→MCP。
4. 失败项的日志：`~/Library/Application Support/tianshu/logs/`（打包版）或终端输出（源码直跑）。

---

## 1. 背景：Windows 侧已经验证过什么

| 项 | 状态 |
|---|---|
| 基于 upstream/main（576f099748 + 天枢改造） | 已完成并打包 |
| 品牌：天枢 / `com.tianshu.desktop` / `Tianshu.exe` / `tianshu.sqlite` / `.tianshu` | Windows 已验证 |
| 移除订阅/额度/套餐/个人信息页 | Windows 已验证 |
| 运行时修复（`The selected branch belongs to another runtime`） | 单测 + e2e 已验证 |
| 内置技能 5 个：`docx` `pptx` `xlsx` `pdf` `webapp-testing` | Windows 已验证（`source: builtin`、默认启用） |
| 内置 MCP 5 个：`fetch` `sequentialthinking` `filesystem` `git` `memory` | Windows 已验证（全部 active） |
| 卸载/回滚演练 | Windows 已验证 |
| **macOS 构建与运行** | **未验证 ← 这次要做的事** |

---

## 2. 环境要求

| 项 | 要求 | 检查命令 |
|---|---|---|
| macOS | 13 及以上（黑苹果 x64 可用；Apple Silicon 也可，架构换 `arm64`） | `sw_vers` |
| CPU 架构 | 黑苹果通常是 `x86_64` | `uname -m` |
| Xcode Command Line Tools | 必须（提供 `xcrun` / `swift` / `clang`） | `xcode-select -p` |
| Node.js | **24.18.1**（仓库 `.node-version`） | `node -v` |
| pnpm | **12.6.0**（`packageManager` 字段锁定） | `pnpm -v` |
| Python 3 | 用于部分打包脚本 | `python3 -V` |
| 磁盘 | 至少 8 GB 可用（node_modules + 构建产物） | `df -h` |
| 网络 | 首次安装依赖需要；Electron 二进制约 100 MB | `curl -I https://registry.npmjs.org` |

安装命令（Homebrew 已装的情况下）：

```bash
xcode-select --install                  # 没装过 CLT 才需要
brew install node@24 python3            # 或使用 nvm 安装 24.18.1
corepack enable
corepack prepare pnpm@12.6.0 --activate
node -v && pnpm -v                      # 期望 v24.18.1 / 12.6.0
```

---

## 3. 取代码

三种方式任选其一。

### 方式 A：git bundle（带完整历史，推荐）

在 Windows 上执行：

```powershell
cd D:\work\tianshu
git bundle create D:\tianshu-2.2.1.bundle --all
```

把 `tianshu-2.2.1.bundle` 拷到 Mac，然后：

```bash
cd ~/work
git clone tianshu-2.2.1.bundle tianshu
cd tianshu
git checkout v2.2.1-tianshu.5
git log --oneline -1        # 期望最后一条以 "docs: 新增 macOS 验证交接单" 开头
```

### 方式 B：源码包（不带历史，体积小）

Windows 上：

```powershell
cd D:\work\tianshu
git archive --format=zip -o D:\tianshu-2.2.1-src.zip v2.2.1-tianshu.5
```

Mac 上解压即用（压缩包内已带 `tianshu/` 目录前缀：`unzip tianshu-2.2.1-src.zip && cd tianshu`）。这种方式没有 `.git`，`git log` 之类的检查跳过即可。

### 方式 C：已经在 Mac 上有仓库

```bash
cd <repo>
git fetch --all --tags
git checkout v2.2.1-tianshu.5
git status --short           # 期望为空
```

---

## 4. 安装依赖

```bash
cd ~/work/tianshu
pnpm install --frozen-lockfile
```

预期：3–6 分钟；结尾出现 `Done in …`，`node_modules` 约 2–3 GB。

> 如果 Electron 二进制下载卡住，可换镜像后重试：
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ pnpm install --frozen-lockfile`
>
> 如果公司网络有代理：`HTTPS_PROXY=http://127.0.0.1:7890 pnpm install --frozen-lockfile`

---

## 5. 路线 A：源码直跑（先做这条，最快）

```bash
# 1) 把 better-sqlite3 重编译成 Electron ABI（否则启动报 NODE_MODULE_VERSION 不匹配）
pnpm rebuild:electron

# 2) 构建应用代码（typecheck + electron-vite build，约 3–5 分钟）
pnpm build

# 3) 启动（前台的开发版）
pnpm exec electron .
```

**期望**：窗口标题「天枢」，无引导页，直接进入主界面；终端无红色错误。

退出：`Cmd+Q`。

> 想开远程调试看看页面有没有报错：
> `pnpm exec electron . --remote-debugging-port=9222`
> 然后 `curl -s http://127.0.0.1:9222/json/list | head -c 400` 应返回包含 `天枢` 的 JSON。
> （这只用于排查，验收不需要。）

---

## 6. 路线 B：打包 dmg 并安装（验证"真实安装形态"）

```bash
# 1) 编译 macOS 原生语音助手（必需，否则打包会缺 cherry-system-speech）
pnpm prepare:system-speech

# 2) 把产物同步到打包配置期望的位置
#    electron-builder.yml 的 mac.extraFiles 读取的是 packages/system-speech/dist/native/darwin-<arch>/
#    而 prepare:system-speech 输出在 native/system-speech/dist/native/darwin-<arch>/
ARCH=$(test "$(uname -m)" = "x86_64" && echo x64 || echo arm64)
mkdir -p "packages/system-speech/dist/native/darwin-$ARCH"
cp "native/system-speech/dist/native/darwin-$ARCH/cherry-system-speech" "packages/system-speech/dist/native/darwin-$ARCH/"
chmod +x "packages/system-speech/dist/native/darwin-$ARCH/cherry-system-speech"

# 3) 打包（无签名证书时跳过签名身份查找）
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm build:mac:x64
```

预期产物：`dist/天枢-2.2.1-x64.dmg`（以及 `.zip`），耗时 5–10 分钟。

安装与首次打开：

```bash
hdiutil attach dist/天枢-2.2.1-x64.dmg
cp -R "/Volumes/天枢 2.2.1/天枢.app" /Applications/
hdiutil detach "/Volumes/天枢 2.2.1"

# 本地测试包是 ad-hoc 签名，去隔离属性后才能打开
xattr -cr /Applications/天枢.app
open /Applications/天枢.app
```

Apple Silicon 机器把 `x64` 换成 `arm64`（`pnpm build:mac:arm64`）。

---

## 7. 验收清单（逐项打勾）

> UI 操作路径按中文界面描述；如果界面是英文，找对应英文项即可。

| # | 检查项 | 操作 | 期望结果 | 实际 |
|---|---|---|---|---|
| 1 | 启动 | 打开应用 | 标题「天枢」，无引导/登录页，直接可用 | ☐ |
| 2 | 账户菜单 | 点左下角头像 | 菜单只有 **通知 / 外观 / 帮助 / 设置**，**没有「个人信息」** | ☐ |
| 3 | 设置导航 | 设置 → 左侧第一项 | 第一项是 **模型服务**，**没有「个人信息」**；也**没有「订阅」**入口 | ☐ |
| 4 | 关于我们 | 设置 → 系统 → 关于我们 | 显示 `天枢` / `全能 AI 工作站` / `v2.2.1` / `夜华网络出品` | ☐ |
| 5 | 默认头像 | 看左下角头像 | 是天枢图标（不是通用人像 emoji） | ☐ |
| 6 | 内置技能 | 设置 → 技能 | 列表含 `docx` `pptx` `xlsx` `pdf` `webapp-testing`，均处于启用状态 | ☐ |
| 7 | 内置 MCP | 设置 → MCP | 含 `@cherry/fetch` `@cherry/sequentialthinking` `@cherry/filesystem` `@cherry/git` `@cherry/memory`，均 **已启用** | ☐ |
| 8 | memory 路径 | 设置 → MCP → memory | 配置里 `MEMORY_FILE_PATH` 指向 `~/.tianshu/config/memory.json`，且不再提示"需要配置" | ☐ |
| 9 | git 审批 | 设置 → MCP → git → 工具列表 | `git_commit`、`git_branch_create` 标记为**需审批**；其余 5 个只读工具可直接调用 | ☐ |
| 10 | filesystem 范围 | 设置 → MCP → filesystem | 未配置路径时默认工作目录是 `~/Library/Application Support/tianshu/Data/Workspace`；写/改/删需审批 | ☐ |
| 11 | 数据落点 | 首次启动后 | 存在 `~/Library/Application Support/tianshu/Data/tianshu.sqlite` | ☐ |
| 12 | Agent 会话 | 新建一个智能体 → 发一句「你好」 | 能正常回复；**不出现** `belongs to another runtime` | ☐ |
| 13 | 消息流 | 打开一个多分支对话 → 点消息上的分支计数 | 能打开分支画布；滚轮可平移 | ☐ |
| 14 | 关闭到托盘 | 点窗口关闭按钮 | 应用不退出，菜单栏有托盘图标；点托盘可恢复窗口 | ☐ |
| 15 | 安装包形态 | 路线 B 的 dmg 装出来的 `/Applications/天枢.app` | 能启动、版本 2.2.1、无签名报错（ad-hoc 可接受） | ☐ |
| 16 | 卸载干净（可选） | 删 `/Applications/天枢.app` + `~/Library/Application Support/tianshu`（谨慎） | 重装后能重新初始化 | ☐ |

### 用命令行核对技能与 MCP（比 UI 更硬）

```bash
DB="$HOME/Library/Application Support/tianshu/Data/tianshu.sqlite"

# 内置技能（期望 5 行 builtin）
sqlite3 "$DB" "select name, source, is_enabled from agent_global_skill order by name;"

# 内置 MCP（期望 5 行，is_active=1，install_source=builtin）
sqlite3 "$DB" "select name, type, is_active, install_source from mcp_server order by name;"

# memory 的路径（期望 ~/.tianshu/config/memory.json）
sqlite3 "$DB" "select env from mcp_server where name='@cherry/memory';"

# git 的审批守卫（期望包含 git_commit / git_branch_create）
sqlite3 "$DB" "select disabled_auto_approve_tools from mcp_server where name='@cherry/git';"
```

---

## 8. 自动化回归（可选但推荐）

```bash
# 1) 类型检查（约 2 分钟）
pnpm typecheck

# 2) 单测门禁（约 8–10 分钟）
pnpm test:gate

# 3) Playwright 冒烟（3 个 spec / 4 个用例，约 1.5 分钟）
pnpm typecheck:e2e
pnpm exec playwright test \
  tests/e2e/smoke/forkInstallApproval.test.ts \
  tests/e2e/smoke/forkRuntimeRebind.test.ts \
  tests/e2e/smoke/topicBranchFlowLocate.test.ts \
  --reporter=list
```

预期结果：

| 命令 | 期望 |
|---|---|
| `pnpm typecheck` | 退出码 0 |
| `pnpm test:gate` | `Test Files 304 passed | 4 skipped`、`Tests 5127 passed | 52 skipped`，0 失败 |
| Playwright | `4 passed` |

> 已知偶发：`src/main/ai/runtime/piDurable/PiDurableRuntimeConnection.test.ts` 里有个别用例在机器负载高时会因超时失败（`Matcher did not succeed in time`），单独重跑该文件通常通过；如果稳定失败，请把完整报错回传，这属于需要修的问题。

> macOS 上不需要 `ELECTRON_RUN_AS_NODE` 之类处理（那是 Windows 环境变量污染的问题）。

---

## 9. 数据与日志位置（macOS）

| 内容 | 路径 |
|---|---|
| 用户数据（数据库、文件、Workspace） | `~/Library/Application Support/tianshu/` |
| 数据库 | `~/Library/Application Support/tianshu/Data/tianshu.sqlite` |
| 日志 | `~/Library/Application Support/tianshu/logs/` |
| 配置 / 内置记忆文件 | `~/.tianshu/config/memory.json` |
| 内置技能安装后的副本 | `~/Library/Application Support/tianshu/Data/Skills/` |
| Claude 技能镜像（若有） | `~/.claude/skills/` |

查看日志：

```bash
ls -lt "$HOME/Library/Application Support/tianshu/logs" | head
tail -n 100 "$HOME/Library/Application Support/tianshu/logs/"*.log
```

---

## 10. 常见问题

| 现象 | 原因 | 处理 |
|---|---|---|
| 启动报 `NODE_MODULE_VERSION …` | better-sqlite3 是 Node ABI | `pnpm rebuild:electron` 后重试（路线 A） |
| 打包报缺 `darwin-x64/cherry-system-speech` | 没编原生语音助手，或没同步到 `packages/system-speech/` | 先 `pnpm prepare:system-speech`，再按第 6 节第 2 步复制到 `packages/system-speech/dist/native/darwin-$ARCH/` |
| `pnpm prepare:system-speech` 报 `xcrun: error` | 没装 Xcode CLT | `xcode-select --install` |
| 打开 app 提示"已损坏"/"无法验证开发者" | ad-hoc 签名 + 隔离属性 | `xattr -cr /Applications/天枢.app` |
| 打包时卡在签名 | 本机没有证书 | 加 `CSC_IDENTITY_AUTO_DISCOVERY=false` |
| Electron 下载失败 | 网络 | `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` |
| 打包报 `EBUSY`/文件被占用 | 有测试或应用在跑 | 先退出应用、等 `pnpm test:gate` 结束再打包（两者不要并行） |
| Playwright 启动失败 | 没装浏览器依赖（本仓库用 Electron，不需要） | 确认 `pnpm install` 完整；必要时 `pnpm exec playwright install` |

---

## 11. 回传模板

```
【环境】macOS ___ ；arch ___ ；node ___ ；pnpm ___ ；Xcode CLT 有/无
【路线】A 源码直跑 / B dmg 安装（可都做）
【构建】pnpm install ✅/❌ ；pnpm build ✅/❌ ；打包 ✅/❌（产物路径：___）
【验收清单】1–16 项结果（粘贴上表并填"实际"列）
【自动化】typecheck ___ ；test:gate ___ ；playwright ___
【失败项】编号 + 现象 + 截图/日志片段
```

---

## 12. 附录：命令速查

```bash
# 环境
xcode-select --install; corepack enable && corepack prepare pnpm@12.6.0 --activate

# 依赖
pnpm install --frozen-lockfile

# 源码直跑
pnpm rebuild:electron && pnpm build && pnpm exec electron .

# 打包（x64 黑苹果）
pnpm prepare:system-speech
ARCH=$(test "$(uname -m)" = "x86_64" && echo x64 || echo arm64)
mkdir -p "packages/system-speech/dist/native/darwin-$ARCH"
cp "native/system-speech/dist/native/darwin-$ARCH/cherry-system-speech" "packages/system-speech/dist/native/darwin-$ARCH/" && chmod +x "packages/system-speech/dist/native/darwin-$ARCH/cherry-system-speech"
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm build:mac:x64

# 装出来的应用
xattr -cr /Applications/天枢.app && open /Applications/天枢.app

# 回归
pnpm typecheck && pnpm test:gate
pnpm exec playwright test tests/e2e/smoke/forkInstallApproval.test.ts tests/e2e/smoke/forkRuntimeRebind.test.ts tests/e2e/smoke/topicBranchFlowLocate.test.ts --reporter=list

# 数据核对
DB="$HOME/Library/Application Support/tianshu/Data/tianshu.sqlite"
sqlite3 "$DB" "select name,source from agent_global_skill;"
sqlite3 "$DB" "select name,is_active,install_source from mcp_server;"
```

---

**关键事实（供核对）**

| 项 | 值 |
|---|---|
| 版本 / 标签 | `2.2.1` / `v2.2.1-tianshu.5` |
| 提交 | 以 tag 指向的提交为准：`git rev-parse --short 'v2.2.1-tianshu.5^{commit}'` |
| 产品名 / appId | `天枢` / `com.tianshu.desktop` |
| 内置技能 | `docx` `pptx` `xlsx` `pdf` `webapp-testing`（`source: builtin`） |
| 内置 MCP | `@cherry/fetch` `@cherry/sequentialthinking` `@cherry/filesystem` `@cherry/git` `@cherry/memory` |
| MCP 版本 | fetch `0.1.0`、sequentialthinking `0.2.0`、filesystem `2.0.0`、git `1.0.0`、memory `1.1.0` |
