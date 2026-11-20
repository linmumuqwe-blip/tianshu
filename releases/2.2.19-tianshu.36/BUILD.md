# 天枢 2.2.19 / fork 36 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.19` |
| Fork 标签 | `v2.2.19-tianshu.36` |
| 构建日期 | 2026-11-20 13:40–13:55（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（未重新同步上游） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动

| 内容 | 说明 |
|---|---|
| 右栏新增「本地模型监控」面板 | 智能体会话右栏快捷键行新增仪表按钮（轨迹按钮旁），点开为独立面板，**不复用浏览器面板** |
| 面板数据 | 轮询 `http://127.0.0.1:18090/api/snapshot`：Token 生成/预填充速度、上下文占用、MTP 接受率、GPU（显存/利用率/温度/功耗/PCIe/时钟）、CPU/内存/llama-server 进程/请求/累计/草稿位/采样参数，以及三条 30 分钟曲线 |
| 离线提示 | 监控服务未启动时面板明确提示"无法连接 127.0.0.1:18090"并给出来源 |

## 验证

- 2.2.19 安装后，在智能体会话右栏点击「本地模型监控」：面板渲染成功（含 3 个 canvas 曲线）
- 实测数据：RTX 4080 13743/16376 MiB、利用率 8%、39°C、CPU 16%、上下文 296/128K
- `tsc --noEmit`（web）0 错误；eslint 0 错误

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
& "D:\Tianshu\Uninstall Tianshu.exe" /S /allusers
Start-Process ".\天枢-2.2.19-win-x64-setup.exe" -ArgumentList '/S','/allusers','/D=D:\Tianshu' -Wait
```
