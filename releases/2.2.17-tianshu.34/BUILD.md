# 天枢 2.2.17 / fork 34 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.17` |
| Fork 标签 | `v2.2.17-tianshu.34` |
| 构建日期 | 2026-11-20 12:30–12:45（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（未重新同步上游） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动

| 问题 | 修复 |
|---|---|
| 详情页标题旁仍显示 `github-mcp-server/remote-<hash>` 这类安装 ID（2.2.16 只处理了卡片） | 新增共享规则 `formatServerVersion`：长度 ≤20 且不含 `/` 才显示；卡片与详情页共用同一规则，长值一律不展示 |

## 验证

- `vitest`：McpSettings 全部 **59 项通过**（含新增的 `serverVersion` 单测 3 项）
- `tsc --noEmit`（web）0 错误；eslint 0 错误
- 安装后在 GitHub 服务器详情页实测：页面文本不再包含 `remote-`，只显示 `GitHub / 已连接 / 通用 / 工具 (46)`

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
& "D:\Tianshu\Uninstall Tianshu.exe" /S /allusers
Start-Process ".\天枢-2.2.17-win-x64-setup.exe" -ArgumentList '/S','/allusers','/D=D:\Tianshu' -Wait
```
