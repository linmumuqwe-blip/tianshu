# 天枢 2.2.23 / fork 40 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.23` |
| Fork 标签 | `v2.2.23-tianshu.40` |
| 构建日期 | 2026-11-20 20:50–21:10（UTC+8） |
| 上游基线 | Cherry Studio `v2.2.3`（`ec32d838e6`，133 个提交） |
| 合并基线 | `d7e53eaf19`（2.2.2 同步时的 upstream/main） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45，安装于 `D:\VS\BuildTools`）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `pnpm build:win:x64`（内部：typecheck → electron-vite build → utility-process → electron-builder --win --x64） |

## 本版改动

- 同步上游 2.2.3 全部 133 个提交：会话分组/排序独立、DeepSeek v3 记录导入、命令审批（Bash/PowerShell）、Pi Durable 可靠性、PPTD 预览、模型新增（GPT-6.2 Astra/Sol、Gemini 4 Carbon/Hydrogen、混元 4 Flash）等。
- 天枢改造全部保留：品牌、私有构建断网、内置技能与内置 MCP、本地模型监控、备份兼容、技能设置列数切换与技能市场入口。
- 版本号 `2.2.23`；`resources/cherry-studio/release-history.json` 首位新增 2.2.23 双语说明。

## 验证

- `pnpm typecheck`（node + web）0 错误
- `pnpm i18n:check`：119,210 条通过
- `pnpm test:gate`：321 文件通过 / 5,519 通过 / 52 跳过；唯一 Windows 不兼容的 POSIX 附件 fixture 已按平台跳过，单文件复跑 16 通过
- `ResourceGrid.test.tsx`：34/34 通过
- 安装后 `app.asar` 内 `package.json` 版本 = `2.2.23`；`%APPDATA%\tianshu\version.log` 记录 `2.2.23|win|prod|packaged|install`
- 启动窗口标题「天枢」，主进程与渲染进程正常响应

## 产物

见 `SHA256SUMS.txt`。

## 安装（保留用户数据）

```powershell
Get-Process -Name 'Tianshu' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process ".\天枢-2.2.23-win-x64-setup.exe" -ArgumentList '/S','/D=D:\Tianshu' -Wait
```

> 本机启动 Electron 前必须清除 `ELECTRON_RUN_AS_NODE`（DSH 会话默认设为 1），否则 `Tianshu.exe` 会按 Node 解释参数并立即退出。
