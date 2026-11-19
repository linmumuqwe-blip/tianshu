# 天枢发布归档

**策略：只保留最新一版。** 现在磁盘上只有 `releases/2.2.15-tianshu.32/`，旧版本目录与 `dist/` 里的旧安装包都会被清掉。

## 目录约定

`releases/<version>-tianshu.<n>/`，`<n>` 是 fork 的累计构建号（本版为 32）。

| 文件 | 进仓库 | 说明 |
|---|---|---|
| `天枢-<version>-win-x64-setup.exe` | ✗ | NSIS 安装器（静默安装：`/S /allusers /D=D:\Tianshu`） |
| `天枢-<version>-win-x64-portable.exe` | ✗ | 免安装版 |
| `*.blockmap` | ✗ | 增量更新元数据（本 fork 未启用自动更新，留着备用） |
| `SHA256SUMS.txt` | ✓ | 上面两个 exe 的摘要 |
| `更新说明.md` | ✓ | 与本版 `release-history.json` 一致的用户向说明 |
| `BUILD.md` | ✓ | 源码提交、构建时间与工具链、产物字节数、验证结果、安装说明 |

安装包约 284 MB/个，`releases/.gitignore` 只放行文档与校验和，仓库不存二进制。

## 清理旧版本

```powershell
pnpm release:prune          # 直接删
node scripts/release/prune-old-builds.js --dry-run   # 先看会删什么
```

脚本以 `package.json` 的 `version` 为准：

- 删除 `dist/` 里不属于当前版本的文件（`.exe` 与 `.blockmap`）；
- 删除 `releases/` 里不以 `<version>-` 开头的目录。

每完成一次打包 + 安装 + 归档后跑一次，磁盘就只留最新一版。删除只涉及本目录与 `dist/`，不会动 `%APPDATA%\tianshu` 里的用户数据。

## 安装（覆盖旧版要先卸载）

```powershell
& "D:\Tianshu\Uninstall Tianshu.exe" /S /allusers    # 先卸载
Start-Process ".\天枢-<version>-win-x64-setup.exe" -ArgumentList '/S','/allusers','/D=D:\Tianshu' -Wait
```

原地覆盖会触发 NSIS 的进程匹配问题（旧卸载器自匹配 → 静默退出 2），因此必须先卸载再装。
