# 天枢 2.2.18 / fork 35 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.18` |
| Fork 标签 | `v2.2.18-tianshu.35` |
| 构建日期 | 2026-11-20 12:40–12:50（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（未重新同步上游） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动

| 问题 | 原因 | 修复 |
|---|---|---|
| 智能体所有消息都报「响应传输中断 / Duplicate export of retainNestedToolCall」 | 内置智能体运行时依赖 `@earendil-works/pi-ai@1.5.2`；某次安装把它的补丁重复打了一遍，`dist/index.js` 与 `dist/index.d.ts` 里出现两行相同的 `export { retainNestedToolCall }`，Node 拒绝加载该 ESM 模块，运行时无法应答 | 删除重复行；新增 `scripts/fix-duplicate-exports.cjs` 并挂到 `postinstall`，安装后幂等去重 |

## 验证

- 安装后实际发两条消息：均正常回复（“收到” / “第二条测试”），页面中 `Duplicate export` 仅剩历史记录，未新增
- 归档内 `SHA256SUMS.txt` 与实际文件一致

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
& "D:\Tianshu\Uninstall Tianshu.exe" /S /allusers
Start-Process ".\天枢-2.2.18-win-x64-setup.exe" -ArgumentList '/S','/allusers','/D=D:\Tianshu' -Wait
```
