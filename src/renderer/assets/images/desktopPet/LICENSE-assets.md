# 天枢桌宠素材 · 版权与来源声明

本目录（`desktopPet/`）自 2026-11-28 起改为采用 **dsh-pet** 项目的角色素材（「吃白饭的蓝色大肥鱼」）。原先由腾讯混元 ImageGen 生成、以「鲸鱼娘」为形象的 CC0 素材（`pets/whale/` 三态图、`memes/` 25 张表情、`clips/` 48 帧精灵图、`clips-video/` 30 段 webm）已按委托方要求全部删除，`LICENSE-clips.md`、`LICENSE-video.md` 一并移除。

## 上游项目与许可

- **项目**：dsh-pet（`dsh-pet@0.4.9`），作者 **PC2005-cloud**
- **许可**：**MIT License** —— `Copyright (c) 2026 PC2005-cloud`
- MIT 允许使用、复制、修改、合并、发布、再分发、再许可及销售本软件与素材，**条件是保留版权与许可声明**。本文件即为该声明，分发天枢（含本目录素材）时须一并保留。

## 素材清单与本地改动

- **宠物三态图**（`pet.png` 与 `pets/whale/{pet,sleep,drag}.png`）：从 `dsh-pet/assets/webm/` 的三段动画（`待机呼吸休闲.webm`、`睡觉-循环.webm`、`被鼠标拖拽悬空反馈.webm`）中抽取单帧导出的 PNG（640×360，保留 VP9 alpha 通道），用作视频片段未就绪时的静态回退与点击命中掩膜来源。未改画面内容。
- **表情包**（`memes/*.png`，27 张）：原样复制自 `dsh-pet/assets/memes/`（384×384、RGB PNG），仅重命名为 ASCII slug；`memes.json` 的名称、画面描述与权重为本项目重新撰写。
- **动画片段**（`clips-video/<id>/<id>.webm`，36 段）：原样复制自 `dsh-pet/assets/webm/`（640×360、VP9、带 alpha、24fps），按天枢的片段 id 重新命名并登记在 `clips-video.json`。未转码、未裁切。
- **吃白饭道具图**（`baifan/{bowl-full,bowl-empty,rice-ball}.png`）：取自 `dsh-pet/assets/pic/baifan/`（原 512×512 RGBA），等比缩放至 128×128。
- **人物设定文字**（`pets/whale/manifest.json` 的 `name`/`description`/`persona`/`lines`、`memes.json` 的描述）：本项目自行撰写，描述对象为上游角色形象。

## 注意

1. `clips.json` 现为空片段表（`clips: []`），原有的鲸鱼娘精灵图已删除，视频片段是唯一动画来源。
2. 桌宠窗口已改为 16:9（560×315 基准），以匹配 640×360 的片段画幅。
3. 如日后需要脱离 MIT 素材，可替换 `clips-video/`、`memes/`、`pets/`、`baifan/` 下的文件并保留目录结构与 id，无需改动代码；同时须删除本文件中对应的 MIT 声明段。
