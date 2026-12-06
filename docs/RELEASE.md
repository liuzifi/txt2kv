# 正式签名与本地发布

## 当前签名

应用：app.text2kv；独立正式签名，RSA 3072 / SHA256withRSA，JKS，有效期 10000 天。未复用 Android debug 签名。

公开证书 SHA-256：bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf。

私密材料位于项目外的 `txt2kv-signing-private` 与 `txt2kv-signing-backup` 目录。每份包括密码加密的密钥库、Windows DPAPI CurrentUser 保护的凭据、公开元数据和恢复说明。目录关闭 ACL 继承，仅当前用户及 SYSTEM 拥有访问权限。密码分别由密码学安全随机源生成，不在代码、命令行、文档或环境配置文件中保存明文。

**两份位于同一台机器，不是异地备份。** DPAPI 凭据要求原 Windows 用户配置及其 DPAPI 主密钥；账户密码被管理员重置、用户配置丢失、系统重装或机器损坏可能使两份同时无法恢复。当前没有生成跨机器便携密码托管。停用本机前，应另行准备受保护的离线灾难恢复方案，并实际演练；不要把加密凭据文件单独当作可移植密码备份。

## 本地工具

持久工具：[local_signing.py](../tools/local_signing.py)，不包含私密值。只在 Windows 上运行，使用现有隔离 JDK/SDK；不上传、不调用 GitHub，不修改系统工具链。

在项目根目录通过无启动配置的 Git Bash 边界设置 UTF-8 后运行：

```bash
python tools/local_signing.py verify
python tools/local_signing.py build --source backup
```

`verify` 分别恢复两份 DPAPI 凭据、打开密钥库、用私钥生成内存 CSR、导出公开证书并比较指纹与密钥库字节，同时检查并限制目录 ACL。CSR 与密码不写盘、不打印。`build --source backup` 使用备份解密出的凭据，通过现有四项环境变量输入约定运行 debug/release 单元测试、release lint 与正式 APK 构建，随后校验签名、证书连续性、包名、版本及非 debuggable 标志，并生成本地发布资产和校验清单。

`generate` 仅用于首次创建；只要任一签名目录存在就拒绝执行，禁止覆盖已有正式签名。不要删除已有目录以绕过保护。后续版本必须保留同一签名，否则已安装正式版无法正常升级。

当前签名输入约定与 [app/build.gradle.kts](../app/build.gradle.kts) 一致：ANDROID_KEYSTORE_PATH、ANDROID_KEYSTORE_PASSWORD、ANDROID_KEY_ALIAS、ANDROID_KEY_PASSWORD。密码只在进程内解密并传递给必要子进程；keytool 通过环境变量修饰参数取密码，命令行中不出现明文。不要以 debug、环境转储或构建扫描方式运行签名构建；进程环境和运行内存不防御已获得本机管理员权限的攻击者。

## 产物及验证

正式构建原始产物：[app-release.apk](../app/build/outputs/apk/release/app-release.apk)。

本地发布目录：[dist](../dist)，包含版本化 APK、version.json 和 SHA256SUMS；不提交构建产物。实际结果见 [VERIFICATION.md](VERIFICATION.md)。

本次通过备份直接完成发布构建，证明同账户同机恢复可用；主副本也通过独立恢复和私钥操作检查。此验证不等价于跨机器恢复或设备安装验收。

## 未来远程发布

尚未提供 GitHub owner/repo/branch；本次没有初始化仓库、创建仓库、配置远程 Secrets、上传文件、运行远程工作流或发布 Release。

现有 [release workflow](../.github/workflows/release.yml) 在 production 环境读取签名 Secrets，解码密钥库，按同一环境变量约定构建；随后校验证书、版本与包名并发布。未来经授权配置时必须使用本次同一正式密钥及证书指纹，安全配置已有 Secret 名称；不得把密钥或密码复制到聊天、日志或 Git。远程 Linux 基础 SDK 构建、远程发布及升级安装仍须实际验证。不要把本地签名目录上传仓库。
