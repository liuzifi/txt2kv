[下载最新正式版](https://github.com/liuzifi/txt2kv/releases/latest) · **v1.0.2 / versionCode 3** · Kotlin / Compose / Android 8+

# TEXT2KV Android

原生 Material 3 文档客户端，兼容 TEXT2KV Pro v17.1。服务地址与口令在设备内输入，源码不内置生产目标。正式 APK、版本清单与哈希通过 GitHub Releases 发布。

Android 工程位于仓库根目录；原网页与 Worker 工程完整保留在 [legacy-web](legacy-web)，原 Git 历史保留。构建验证与已知限制见 [验证记录](docs/VERIFICATION.md) 和 [功能对照](docs/FEATURE_MATRIX.md)。

## 使用

1. 安装调试或正式 APK，在设置填写 HTTPS 服务根地址、账户缓存名称和口令。
2. 相同服务的不同账户必须使用不同缓存名称；重新登录同一账户时沿用该名称。
3. 文档输入写入 Room，界面区分本地落盘与远端同步。正文未缓存时需要先联网下载；设置支持全量离线包，文件夹支持指定离线包。
4. 首页右上角、编辑器同步图标/状态行及设置均可进入同步中心，查看持久操作队列、失败原因、冲突及删除恢复副本；支持立即同步与仅上传待处理。冲突保留基线、本地、远端，支持人工合并、选远端与保留两份。编辑页点击标题或编辑图标可重命名，取消不保存；同账户已知重名及删除副本名称不可覆盖。
5. 导出使用系统文件选择器，不申请全盘存储权限。JSON 备份支持旧版名称到正文映射及携带元数据的新格式。

远端自动同步默认每 30 分钟，可在设置选择 15 / 30 / 60 / 120 / 360 分钟或仅手动。本地落盘独立于网络：打字、选区移动、打开页面不会追加全量同步。失败后自动退避；认证过期暂停至重新登录。后台受 Android 省电与网络条件限制，不承诺准点执行。分享管理搜索名称、链接或分享 key 时仅查询本地缓存，在线刷新需显式点击。

服务基于 KV 最终一致性，客户端版本检查不能提供跨实例原子 CAS。不要把本地“已保存”理解为所有设备已同步。刚写入后的短期旧读会延后核验，真实冲突仍保留。本轮修复记录见 [更新说明](docs/RELEASE_NOTES.md)，发布状态与下载核验见 [验证记录](docs/VERIFICATION.md)。

## 构建

固定 AGP 8.7.3、Kotlin/Compose plugin 2.0.21、KSP 2.0.21-1.0.28、Gradle 8.9、JDK 17、compile/target SDK 35、min SDK 26、Build Tools 35.0.0。版本统一来自 [版本配置](version.properties)。

Linux 安装 Android SDK 后，在工程根目录执行：

```sh
bash gradlew --no-daemon testDebugUnitTest lintDebug assembleDebug
```

完整 Wrapper 已附带，并配置官方分发校验和。普通 CI 上传调试 APK 和测试/lint 报告；调试 APK 不能作为正式版发布。

Windows 7 本地辅助工具全部隔离在被忽略的目录中。Python 下载器不修改系统安装。运行记录中的局部纯函数测试使用 Gradle 附带 Kotlin 编译器，不能替代 Android 工程构建。

## 正式发布

发布仓库为 liuzifi/txt2kv，默认分支 main。签名准备、Secrets 名称、版本规则及发布后核验见 [发布说明](docs/RELEASING.md)。

正式工作流支持版本 tag 和手动指定已有 tag；tag 必须对应当前提交且与版本配置完全一致。缺少签名或证书指纹时直接失败，不临时生成密钥、不回退 debug 签名。

发布资产包含带版本名 APK、校验和与机器可读版本信息。应用默认从 liuzifi/txt2kv 检查更新，设置中可修改发布来源，下载时核验包名、版本、哈希与签名连续性，再由用户打开系统安装器。

## 结构

- app：Compose 页面、Room 数据层、OkHttp 接口、WorkManager 同步、Markdown 与更新验证。
- tools：工程检查、发布门禁与本地工具链辅助程序。
- docs：功能边界、验证记录、发布操作与更新说明。
- .github/workflows：Linux CI 和严格签名发布。

凭据只保存于设备 Keystore 加密的禁止备份目录；退出登录清除认证并保留离线草稿。网络代码不记录正文、API Key 或 Cookie。
