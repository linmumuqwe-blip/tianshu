# 桌宠视频动画素材授权与合规声明 · V1（30 段）

## 生成方式

- **唯一底图**：与帧动画同源的中性待机立绘（WorkBuddy ImageGen 图生图生成、
  抠图服务去水印、Pillow 对齐 600×700），形象为原创「鲸鱼娘」。
- **全部 30 段视频**由该底图驱动生成：绿幕合成 + chromakey 抠像
  （ffmpeg `-auto-alt-ref 0`，保 VP9 alpha），输出 VP9 alpha webm
  （600×700 @ 24fps，无音轨）。
- 首帧（poster `<id>@f0.png`）与角色静态图逐像素一致
  （角色一致性 30/30 IoU = 1.000，色差 0.0）。

## 交付批次

- 试产 5 段（2026-11-27）：`idle_main` `walk` `greet` `hop` `dance`。
- 全量 25 段（2026-11-27，分 5 批）：`idle_look` `sleep` `busy` `drag` `read`
  `write` `eat` `phone` `happy` `wave` `sad` `angry` `clap` `shy` `stretch`
  `sleepy` `nod` `spin` `shake` `surprise` `cheer` `think` `drink` `dizzy` `land`。
- 合计 30 段，全部通过 `check_webm.py` 机器自检
  （时长/宽高/音轨/fps/体积/循环档位 8.5–12.5s、单次 2.8–6.5s）。

## 授权（可商用）

- 全部素材为 AI 生成 + 程序化派生的原创内容，**可商用**。
- 以 **CC0 1.0（公有领域贡献）** 方式授权：可复制、修改、再分发、用于
  商业产品，无需署名、无需付费。
- 无第三方 IP：未参照、未临摹任何受版权保护的既有角色、动漫形象或商标。

## 合规

- 画面不含任何文字；不含音轨（音效由程序层播放）。
- 脚底基线 y=664±2、水平锚点 x=300±3，与帧动画素材一致，切换无位移。
- 循环段首尾无缝（接缝差 ≤ 2 倍相邻帧差）；单次段首尾回站姿。
