# 天枢 2.2.26 / fork 43 — 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.26` |
| Fork 标签 | `v2.2.26-tianshu.43` |
| 上游基线 | 天枢 2.2.25（fork 42） |
| Electron | 45.2.2 |
| 编译器 | MSVC 14.44.35207（VS BuildTools 17.14.45） |
| 构建命令 | `pnpm run build` + `electron-builder --win --x64` |

## 本版改动

把 DSH 桌面宠物的若干行为搬进天枢桌宠，全部走天枢已有能力，不引入新依赖：

- 聊天记忆：最近 N 轮对话以 model messages 回放，轮数可调（0 = 每次从头）。
- 模型可指定：桌宠可用专用模型，未指定时跟随「默认模型」。
- 点击音效：WebAudio 现场合成的一声轻响，不打包音频素材。
- 系统通知：后台任务完成或失败弹系统通知。
- 语音朗读：用本地 TTS 模型朗读碎碎念与聊天回答。
- 工作状态分档：思考中 / 干活中 / 等待回答 / 完成 / 失败五类台词随机。
- 天气台词：碎碎念带上当前时间与当地天气（Open-Meteo，无需密钥）。

## 验证

- `pnpm run typecheck`：通过
- `pnpm run i18n:check`：120485 条翻译通过
- 相关单测（preboot / workspaceRoot / useModel）：95 项通过
- 生产构建：`EXIT=0`
- 装机后 app.asar 内 `package.json` = `2.2.26`

## 产物

见 `SHA256SUMS.txt`。

## 安装

```powershell
Get-Process -Name 'Tianshu' -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Process ".\天枢-2.2.26-win-x64-setup.exe" -ArgumentList '/S' -Wait
```
