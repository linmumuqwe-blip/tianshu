# 天枢发布归档

每一版一个目录：`releases/<version>-tianshu.<n>/`

例外：`releases/2.2.1/` 是引入 fork 编号之前的版本，只作为回滚备份保留（无 `更新说明.md`）。

| 文件 | 进仓库 | 说明 |
|---|---|---|
| `天枢-<version>-win-x64-setup.exe` | ✗ | NSIS 安装器（静默安装：`/S /D=D:\Tianshu`） |
| `天枢-<version>-win-x64-portable.exe` | ✗ | 免安装版 |
| `*.blockmap` | ✗ | 增量更新元数据（本 fork 未启用自动更新，留着备用） |
| `SHA256SUMS.txt` | ✓ | 上面两个 exe 的摘要 |
| `更新说明.md` | ✓ | 从 `resources/cherry-studio/release-history.json` 导出，与应用内更新页一致 |
| `BUILD.md` | ✓ | 源码提交、构建时间与工具链、产物字节数、验证结果、回滚方式 |

安装包体积大，`.gitignore` 只放行文档与校验和。**副本策略**：`dist/` 是构建输出（会被下次构建覆盖），
本目录才是长期归档；要长期保存请再拷一份到仓库之外的位置。
