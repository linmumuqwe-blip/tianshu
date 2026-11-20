# 天枢 2.2.16 / fork 33 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.16` |
| Fork 标签 | `v2.2.16-tianshu.33` |
| 源码提交 | 以本目录所在提交为准 |
| 构建日期 | 2026-11-20 11:00–11:25（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（未重新同步上游） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动

| 问题 | 修复 |
|---|---|
| 通过安装链接添加的 MCP 服务器（如 GitHub）上报的 `serverInfo.version` 是 `github-mcp-server/remote-<hash>` 这样的长 ID，卡片版本徽标不换行、不收缩，把服务器名挤成 0 宽并撑出卡片 | 版本徽标限制最大宽度并省略；卡片加 `overflow-hidden`；只有长度 ≤20 且不含 `/` 的短串才显示版本徽标，其余不展示 |
| 服务器详情页版本文字 `shrink-0`，长 ID 会把标题行挤出可视区 | 改为 `min-w-0 truncate` |

## 验证

- MCP 页面实测：GitHub 卡片显示 `GitHub` + `流式` + 地址，名称宽度 48px，无溢出
- `tsc --noEmit`（web）0 错误；eslint 0 错误

## 产物

见 `SHA256SUMS.txt`（setup / portable / blockmap 各一行）。

## 安装

```powershell
& "D:\Tianshu\Uninstall Tianshu.exe" /S /allusers
Start-Process ".\天枢-2.2.16-win-x64-setup.exe" -ArgumentList '/S','/allusers','/D=D:\Tianshu' -Wait
```
