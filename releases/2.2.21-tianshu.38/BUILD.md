# 天枢 2.2.21 / fork 38 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.21` |
| Fork 标签 | `v2.2.21-tianshu.38` |
| 构建日期 | 2026-11-20 19:40–20:15（UTC+8） |
| 上游基线 | `upstream/main` 2.2.2（未重新同步上游） |
| Electron | 45.2.2 |
| Node（构建用） | v24.21.0 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45）+ ATL + Windows SDK 10.0.22621 |
| 构建命令 | `electron-vite build` → `electron-vite build --config electron.vite.entries.config.ts` → `electron-builder --win --x64 --publish never --config.npmRebuild=false` |

## 本版改动

| 问题 | 修复 |
|---|---|
| 面板写死 `127.0.0.1:18090`，而实际每次挂载的模型与 llama-server 端口都不同（原 bun 服务里 `UPSTREAM` 也写死成 18083/18082，注释还要求手动改） | 监控改为**主进程自动发现 + 直接采样**：<br>1. `listLocalModelTargets()` 用 `Get-CimInstance` 找 `llama-server.exe`，从命令行取 `--port`，取不到再用 `netstat -ano` 映射监听端口；<br>2. `sampleLocalModel(port)` 直接读 `/props`、`/slots`、`/metrics`，自己算 tok/s、prefill、MTP 接受率、上下文；GPU 走 `nvidia-smi`，CPU/内存走 `os`，进程内存走 `tasklist`；<br>3. 新增 IPC 路由 `local_model.monitor_targets` / `local_model.monitor_snapshot`；<br>4. 面板每 5 秒重新发现、每 1.5 秒采样，多实例提供下拉切换，实例消失自动回落 |
| `--metrics` 未开启时速率显示 0，容易误判 | 面板明确提示"未开启 --metrics：生成速度、MTP 与累计计数不可用" |

## 验证（端到端）

1. 造一个假的 `llama-server.exe`（复制 node.exe 改名），带 `--port 18099 --metrics` 启动 mock 服务
2. 2.2.21 安装后打开面板：自动发现 `端口 18099 · PID 12576`，显示 119.8 tok/s、60.4 prefill、MTP 67.9%、GPU/CPU/内存
3. 杀掉假实例：面板在发现周期内自动回落到真实实例 `gpt-oss-20b-MXFP4 · 端口 18083 · PID 21600`
4. 多实例时下拉可切换，切换即时生效

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
& "D:\Tianshu\Uninstall Tianshu.exe" /S /allusers
Start-Process ".\天枢-2.2.21-win-x64-setup.exe" -ArgumentList '/S','/allusers','/D=D:\Tianshu' -Wait
```
