# 天枢

<div align="center">
  <img src="./build/icon.png" width="120" height="120" alt="天枢" />
  <p><b>桌面 AI 助手</b> —— 多模型对话、内置 Agent、技能与 MCP 工具、本地知识库、桌面宠物</p>
  <p>
    <a href="https://github.com/linmumuqwe-blip/tianshu/releases/latest">下载</a> ·
    <a href="https://github.com/linmumuqwe-blip/tianshu/issues">反馈问题</a> ·
    <a href="https://github.com/linmumuqwe-blip/tianshu/releases">更新日志</a>
  </p>
</div>

## 这是什么

天枢是一个 Windows 桌面 AI 助手。它把常用的大模型服务商、Agent、技能（Skill）、MCP 工具和本地知识库收在同一个界面里，让对话、工具调用和文件处理在本地完成。

本项目基于开源项目 [Cherry Studio](https://github.com/CherryHQ/cherry-studio)（AGPL-3.0）分支而来，按「天枢」重新做了品牌与默认配置，并保留上游的许可与署名，详见文末。

## 主要功能

- **多服务商对话**：同时接入多家大模型服务商，按会话切换模型，支持推理模型与工具调用。
- **内置 Agent**：预置助手、反馈、诊断等 Agent，各自带独立的指令、技能与工具权限。
- **技能（Skill）**：内置浏览器控制、电脑控制、文档转换（Word / Excel / PPT / PDF）等技能，可自行扩展。
- **MCP 工具**：支持本地与远程 MCP 服务器，工具调用可逐条审批。
- **本地知识库**：把文档导入知识库后参与检索增强对话。
- **桌面宠物**：独立小窗口的桌宠，可对话、可提醒。

## 下载

到 [Releases](https://github.com/linmumuqwe-blip/tianshu/releases) 页面下载最新的 Windows 安装包（`Tianshu-<版本>-win-x64-setup.exe`）。安装包未做代码签名，Windows 可能提示「未知发布者」，选择「仍要运行」即可。

## 反馈

- 缺陷与建议：<https://github.com/linmumuqwe-blip/tianshu/issues>
- 提交前请附上版本号（设置 → 关于）与复现步骤。

## 开发

需要 Node.js 24 与 pnpm。

```bash
pnpm install --frozen-lockfile
pnpm build          # 先由 electron-vite 生成 out/
pnpm dev            # 开发模式
```

代码结构、构建与打包细节见 [docs/](./docs) 与 [CONTRIBUTING.md](./CONTRIBUTING.md)。

## 许可与署名

本项目以 **AGPL-3.0** 发布，完整条款见 [LICENSE](./LICENSE)。

天枢是 [Cherry Studio](https://github.com/CherryHQ/cherry-studio) 的分支，遵循 AGPL-3.0 保留原作者署名与许可声明；上游的第三方组件与素材署名见 [resources/cherry-studio/](./resources/cherry-studio)（含许可与隐私说明）及各子目录中的说明文件。
