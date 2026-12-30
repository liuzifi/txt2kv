# 正式签名与本地发布

## v1.0.7 / versionCode 8

本次继续使用既有正式证书，发布目标为 liuzifi/txt2kv 的 main、v1.0.7 tag 和 latest Release。起点 main 为 d88323198f3e9809af76d2bc1fe3801763e9d6c3（v1.0.6），普通快进提交，不 force 或改写历史；不修改生产 Worker。改动包含主题令牌、Markdown/格式化/搜索与按 id 查询优化、15 项属性测试及 [不变量文档](INVARIANTS.md)。本地完成 `testDebugUnitTest`、`lintDebug`、`assembleDebug` 后（正式变体任务在未配置持久签名环境时被 Gradle 配置阶段拒绝，未回退 debug 签名），由 GitHub Actions `production` 环境使用既有正式签名 Secrets 完成 `testReleaseUnitTest`、`lintRelease`、签名构建与发布，再核对 CI、公开下载资产并验签。结果与哈希记录于 [VERIFICATION.md](VERIFICATION.md)，不混用本地与远程产物。

## 当前签名

应用：app.text2kv；独立正式签名，RSA 3072 / SHA256withRSA，JKS，有效期 10000 天。未复用 Android debug 签名。

公开证书 SHA-256：bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf。

私密材料位于项目内的 `signing/private` 与 `signing/backup` 目录（已在 `.gitignore` 中排除，绝不提交）。每份包括密码加密的密钥库、Windows DPAPI CurrentUser 保护的凭据、公开元数据和恢复说明。目录关闭 ACL 继承，仅当前用户及 SYSTEM 拥有访问权限。密码分别由密码学安全随机源生成，不在代码、命令行、文档或环境配置文件中保存明文。

**两份位于同一台机器，不是异地备份。** DPAPI 凭据要求原 Windows 用户配置及其 DPAPI 主密钥；账户密码被管理员重置、用户配置丢失、系统重装或机器损坏可能使两份同时无法恢复。当前没有生成跨机器便携密码托管。停用本机前，应另行准备受保护的离线灾难恢复方案，并实际演练；不要把加密凭据文件单独当作可移植密码备份。

## 本地工具

持久工具：[local_signing.py](../tools/local_signing.py)，不包含私密值。只在 Windows 上运行，使用 `C:\android-tools` 统一提供的隔离 JDK 17 / Android SDK / Gradle（可通过环境变量 `ANDROID_TOOLS_HOME` 覆盖）；不上传、不调用 GitHub，不修改系统工具链。

在项目根目录通过无启动配置的 Git Bash 边界设置 UTF-8 后运行：

```bash
python tools/local_signing.py verify
python tools/local_signing.py build --source backup
```

`verify` 分别恢复两份 DPAPI 凭据、打开密钥库、用私钥生成内存 CSR、导出公开证书并比较指纹与密钥库字节，同时检查并限制目录 ACL。CSR 与密码不写盘、不打印。`build --source backup` 使用备份解密出的凭据，通过现有四项环境变量输入约定串行运行 debug/release 单元测试、debug/release lint、debug 与正式 APK 构建，随后校验签名、证书连续性、包名、版本及非 debuggable 标志，并生成本地发布资产和校验清单。本地脚本复用 `C:\android-tools` 的共享依赖缓存；正式发布以 GitHub Actions `production` 环境中的签名构建与测试为准。

`generate` 仅用于首次创建；只要任一签名目录存在就拒绝执行，禁止覆盖已有正式签名。不要删除已有目录以绕过保护。后续版本必须保留同一签名，否则已安装正式版无法正常升级。

当前签名输入约定与 [app/build.gradle.kts](../app/build.gradle.kts) 一致：ANDROID_KEYSTORE_PATH、ANDROID_KEYSTORE_PASSWORD、ANDROID_KEY_ALIAS、ANDROID_KEY_PASSWORD。密码只在进程内解密并传递给必要子进程；keytool 通过环境变量修饰参数取密码，命令行中不出现明文。不要以 debug、环境转储或构建扫描方式运行签名构建；进程环境和运行内存不防御已获得本机管理员权限的攻击者。

## 产物及验证

正式构建原始产物：[app-release.apk](../app/build/outputs/apk/release/app-release.apk)。

本地发布目录：[dist](../dist)，包含版本化 APK、version.json 和 SHA256SUMS；不提交构建产物。实际结果见 [VERIFICATION.md](VERIFICATION.md)。

本次通过备份直接完成发布构建，证明同账户同机恢复可用；主副本也通过独立恢复和私钥操作检查。此验证不等价于跨机器恢复或设备安装验收。

## GitHub 正式发布

发布目标为公开仓库 [liuzifi/txt2kv](https://github.com/liuzifi/txt2kv)，main 分支。原网页工程完整迁移到 legacy-web，保留全部 Git 历史；迁移前后所有旧文件的 Git blob 哈希逐项相同。原 main 基线为 80917b2c1cba9574657894a414115b8bed09b1ed。

[release workflow](../.github/workflows/release.yml) 在 production 环境读取五项正式签名 Secrets；本次通过 GitHub 公钥 sealed box 在内存加密后配置，逐项重读元数据确认。使用本次同一正式密钥及证书指纹，不生成替代签名。凭据、密钥库、DPAPI 文件均未进入 Git。

流程执行 debug/release 单元测试及 lint、签名构建、证书/版本/包名核验，发布版本化 APK、version.json 和 SHA256SUMS。公开下载后还须运行 [独立验证工具](../tools/verify_remote_release.py)；实际远程结果见 [验证记录](VERIFICATION.md)。真机安装与跨版本升级仍需设备验收。
