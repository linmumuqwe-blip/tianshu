# 天枢 2.2.2 / fork 18 —— 构建记录

| 项目 | 值 |
|---|---|
| 产品版本 | `2.2.2` |
| Fork 标签 | `v2.2.2-tianshu.18` |
| 源码提交 | `2527137780`「fix(seeding): 清掉上游播种的 CherryAI/Cherry Cloud 托管服务商…」 |
| 构建日期 | 2026-11-16 12:40 – 12:44（UTC+8） |
| 上游基线 | `upstream/main` 2.2.0（`d7e53eaf19`）+ 115 个 main 提交 + fork 修复 |
| Electron | 45.2.2 |
| Node（构建用） | v24.18.1 |
| 构建命令 | `pnpm build:win:x64`（electron-vite + electron-builder） |
| 构建环境 | Windows x64，VS 2022 BuildTools 17.14，`VSCMD_VER=17.14.35207.1`，HTTP(S)_PROXY=127.0.0.1:10808 |

## 产物

| 文件 | 字节 | SHA-256 |
|---|---|---|
| `天枢-2.2.2-win-x64-setup.exe` | 298,052,417 | `38148AFF9BCF589DA359A5591F60716F4994C9D376AAA7CAF1D4CB6AD0426A4E` |
| `天枢-2.2.2-win-x64-portable.exe` | 297,634,194 | `43B4E12D270F1F70D641DFEDE8616B558AF2EF4EA5F09B821C01B2CE6B9514E1` |
| `天枢-2.2.2-win-x64-setup.exe.blockmap` | 312,398 | —（增量更新用，本 fork 未启用自动更新） |

安装器：NSIS，`oneClick: false`、`allowToChangeInstallationDirectory: true`、`createDesktopShortcut: always`；
默认安装到 `D:\Tianshu`，数据目录 `%APPDATA%\tianshu`，数据库 `Data\tianshu.sqlite`。

## 安装与校验

```powershell
# 静默安装到指定目录
.\天枢-2.2.2-win-x64-setup.exe /S /D=D:\Tianshu

# 校验（应输出两个 OK）
Get-FileHash .\天枢-2.2.2-win-x64-setup.exe -Algorithm SHA256
```

安装后自检：

```powershell
(Get-Item D:\Tianshu\Tianshu.exe).VersionInfo.FileVersion   # 2.2.2
Test-Path D:\Tianshu\resources\icon.ico                     # 快捷方式图标来源
```

## 这一版相对 2.2.1 的 fork 侧改动

1. 升级检测同时识别 `tianshu.sqlite` / `cherrystudio.sqlite`，2.2.1 → 2.2.2 不再误判为 1.x。
2. 品牌残留清理（OAuth 授权页、托盘、协议名、独立窗标题、API 网关文档、语言包 233 处、更新说明 115 处）。
3. 内置 MCP 同名预设复用，不再产生重复行；MCP 卡片版本探测加 60 秒上限，开关不再卡死。
4. QVeris 改成「配了 API Key 就用 Bearer 头」，不再回落 OAuth（OAuth 只签 5 个 scope，查不到用量）。
5. 内置助手（agent + assistant 两个实体）在所有露出面显示天枢图标；小尺寸图标改为简化标记，
   `icon.ico` 扩到 10 帧；快捷方式改指 `resources/icon.ico`，换图标不再需要注销。
6. 停止轮询上游公告，安装器不再跳 `cherryai.com`，打印样式字体名与单实例日志去掉旧品牌名。
7. 清掉上游播种的 `CherryAI` / `Cherry Cloud` 托管服务商与 `cherryai::qwen`，
   「对话」不再报 `CherryAI client secret is not configured`（本版新增，见 `待办与未完成事项.md`）。

## 已验证

| 项目 | 结果 |
|---|---|
| `pnpm typecheck` | exit 0 |
| main 门禁（656 文件） | 10,296 passed / 65 skipped，0 失败 |
| seeding 单测 | 20 文件 / 113 用例通过 |
| 装包启动 | providers 74 → 72、models 10 → 9，`cherryai::qwen` 消失 |
| 真实模型调用 | `ai.text.generate` → `"OK"` |
| 路由巡检 | 46 条设置/主页路由全部正常 |

## 回滚

- 同系列（2.2.x）回滚：直接装旧版安装包，`migrations/` 相同，数据可继续用。
- 跨系列（2.1.x）回滚：会报 `no such column: agent_session.task_schedule_id`，需先备份并删除
  `%APPDATA%\tianshu\Data`，或恢复对应备份目录。

## 注意

- 本目录里的 `.exe` 被 `releases/.gitignore` 排除，不进仓库；文本文件（说明、校验和、本记录）进仓库。
- 构建产物与源码提交一一对应：先出包、后提交，仓库内容与该包一致；再改代码必须重新出包才会生效。
