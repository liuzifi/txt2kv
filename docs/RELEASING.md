# 正式构建与发布

Android 工程位于公开仓库 liuzifi/txt2kv 根目录，默认分支 main；原工程保留于 legacy-web，Git 历史连续。README 顶部固定链接到最新版 Release，应用默认更新源为 liuzifi/txt2kv。

## 工具链依据

- AGP 8.7 官方兼容表：Gradle 8.9、JDK 17、最大 API 35： https://developer.android.com/build/releases/past-releases/agp-8-7-0-release-notes
- Kotlin Gradle 插件兼容说明： https://kotlinlang.org/docs/gradle-configure-project.html
- Kotlin 2.0 起使用同版本 Compose compiler plugin： https://developer.android.com/develop/ui/compose/compiler
- Kotlin 2.0.21 与 AGP 8.7.3 的组合须以实际构建为准；官方 Kotlin 表的完整测试范围可能落后于 AGP，本地 Gradle 配置已运行，完整编译结果见验证记录。

## 签名

首次正式签名须在受信任环境生成持久 keystore，并离线备份。所有后续版本使用同一证书。禁止提交 keystore、密码或将私钥写到日志/对话；工作流不生成临时正式密钥。

在 GitHub 的 production environment 安全配置以下 Secrets：

| 名称 | 用途 |
|---|---|
| ANDROID_KEYSTORE_BASE64 | 原始持久 keystore 的 Base64 编码 |
| ANDROID_KEYSTORE_PASSWORD | keystore 密码 |
| ANDROID_KEY_ALIAS | 签名别名 |
| ANDROID_KEY_PASSWORD | 签名项密码 |
| ANDROID_CERT_SHA256 | 预期证书 SHA-256 指纹，十六进制，可带冒号 |

Base64 不是加密。使用 GitHub Secrets 页面或受信任命令安全输入，不要贴到 issue、PR、对话或提交。

## 发版步骤

1. 修改唯一版本配置中的 versionName 与 versionCode。versionName 是三段数字；versionCode 必须比最新版严格增加。
2. 运行普通 CI，确认调试编译、单测与 lint。
3. 更新发布说明，创建与版本对应的 tag，例如 v1.0.0。手动发布也必须指定已存在且指向被检出提交的 tag。
4. 正式流程检查 Wrapper、tag、签名配置，运行测试/lint，生成签名 release APK。
5. 使用 apksigner 验证签名，使用 aapt 核对包名、版本和非调试属性；证书必须匹配预期指纹。
6. 发布版本 APK、SHA256SUMS、version.json，标记 latest，然后重新读取 Release，下载资产并核验校验和。签名文件始终在最后清理。

缺少任意正式签名配置时，脚本和 Gradle 正式打包均失败。调试签名与正式签名不同，调试安装不能用正式 APK 直接覆盖；应用更新器会拒绝不同签名。

## 权限与工作流

普通 CI 仅 contents:read；正式发布 job 才获得 contents:write。action 使用完整提交 SHA，升级时需核查来源。生产环境保护规则可由仓库管理员按需要设置。

工作流依赖 GitHub Ubuntu 22.04 托管 runner 的 Android command-line tools，显式安装基础 API 35 和 Build Tools 35.0.0，不使用本地 ext15 元数据修正。远程执行与下载验签结果记录于 [VERIFICATION.md](VERIFICATION.md)。
