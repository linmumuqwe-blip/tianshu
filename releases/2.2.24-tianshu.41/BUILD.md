# 天枢 2.2.24 / fork 41 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.24` |
| Fork 标签 | `v2.2.24-tianshu.41` |
| 构建日期 | 2026-11-21 07:15–07:21（UTC+8） |
| 上游基线 | 天枢 2.2.23（Cherry Studio 2.2.3） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45，`D:\VS\BuildTools`） |
| 构建命令 | `pnpm build:win:x64`（typecheck → electron-vite build → utility-process → electron-builder --win --x64） |

## 本版改动

- 聊天表格卡片：复制、导出 Excel、下载 PNG、全屏；聊天之外的普通表格保持原样。
- 图表卡片：Mermaid / PlantUML / SVG / ECharts 带标题，复用现有复制/下载/放大；LaTeX 不变。
- 回答格式：系统提示让助手按内容选择表格、Mermaid 流程图或正文，并给流程图统一柔和色 `classDef` 调色板。

## 验证

- `pnpm typecheck`（全部 packages）：通过
- 定向测试：BlockCard / MarkdownTable / CodeBlockView / CodeToolbar / LaTeX / prompt 共 42 项通过
- `pnpm i18n:check`：119,295 条通过
- 生产构建：`EXIT=0`
- 安装产物内检查：`out/renderer/assets/*` 含 `chat.block.table`，`out/main` 含 `Choosing a response format`
- 安装后 `app.asar` 内 `package.json` = `2.2.24`；`version.log` 记录 `2.2.24|win|prod|packaged|install`
- 启动窗口标题「天枢」，进程响应正常

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
Get-Process -Name 'Tianshu' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process ".\天枢-2.2.24-win-x64-setup.exe" -ArgumentList '/S','/D=D:\Tianshu' -Wait
```
