# 构建与发布验证记录

验证日期：2026-12-06。已完成本地构建、GitHub Linux 标准 SDK 干净构建、正式签名发布及公开下载独立验签。未修改生产 Worker 服务。

## v1.0.7 主题、渲染性能与不变量验证（2026-12-30）

版本 1.0.7 / versionCode 8，基线 main 为 d88323198f3e9809af76d2bc1fe3801763e9d6c3（v1.0.6），发布提交 49e4653162f9c5bfc91a8d5f1e0aa060498b90b8，v1.0.7 轻量 tag 指向同一提交。普通快进，不 force、不改写历史；保留 `legacy-web`，未修改生产 Worker、绑定、数据库或服务端接口。

改动摘要：

- 新增 shadcn 风格语义色令牌主题 `Theme.kt`（亮/暗两套语义色、形状与排版），应用根主题切换为 `Text2KvTheme`。
- Markdown 预编译正则并合并为单次解析（同时产出 HTML 与代码块）；编辑器预览改为 `LaunchedEffect` + 60ms 防抖 + `Dispatchers.Default`；修复含链接/图片输入绕过 Jsoup 协议清洗的快速路径缺陷（阻断 `data:` 链接与 `http:` 图片）。
- `Formatting` 预编译正则，修复标题/列表/任务/引用切换吞掉正文行首空格；`SearchText` 空白拆分正则预编译；`Database`/`Repository` 新增 `operation(id)`、`folder(id)` 按 id 查询，消除多处账户级全量列表扫描。
- 新增 `InvariantPropertyTest`（15 项确定性属性/小域穷举/反例测试）与 [INVARIANTS.md](INVARIANTS.md)；`DocumentOrganizationUiTest` 的移动到分类用例在点击分类前等待异步分类数据，避免时序偶发失败。

本地验证（Windows，隔离工具链 `C:\android-tools`）：

- `gradle --no-daemon --offline testDebugUnitTest lintDebug assembleDebug`：BUILD SUCCESSFUL。
- JUnit XML：debug 150 tests，0 failures / 0 errors / 0 skipped（CollapsingSearchUiTest 13、DocumentNamesTest 8、DocumentOrganizationUiTest 6、FeatureGapTest 18、FormattingTest 10、InvariantPropertyTest 15、MarkdownTest 3、MoveDocumentsUiTest 2、RepositorySyncTest 47、SyncCenterUiTest 6、SyncPolicyTest 18、ThreeWayMergeTest 4）。
- lintDebug：0 errors / 5 warnings（OldTargetApi、DataExtractionRules、ObsoleteSdkInt、UnusedResources、MonochromeLauncherIcon，均为既有非阻断警告）。
- `tools/verify_project.py --tag v1.0.7` PASS（wrapper 校验、版本/标签、Android XML、空白与凭据模式扫描）；`git diff --check` 通过。
- 本地未配置 `ANDROID_KEYSTORE_*` 时，正式变体任务在 Gradle 配置阶段被拒绝（不回退 debug 签名），因此本地未生成正式 APK；正式变体单测、lint、签名与发布由 CI 的 `production` 环境保护的既有正式签名 Secrets 完成。

远程验证（2026-12-30）：

- Android CI（push main）run 52789579783：success。
- Signed Android release（push tag v1.0.7）run 52789622236：success。
- `tools/verify_remote_release.py --version 1.0.7 --code 8` PASS：公开下载 `latest` 指向的 `text2kv-v1.0.7.apk`（12,662,512 bytes）、`version.json`、`SHA256SUMS`；SHA256SUMS 校验通过；APK SHA-256 `3b18989f29cea432c2b0be405fab3a0da962229ec88aa67f3adaf18d2ea2dea6`；包名 `app.text2kv`、版本 1.0.7 / code 8、minSdk 26 / targetSdk 35、非 debuggable；apksigner 验证 v2 签名，RSA 3072，证书 SHA-256 `bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf`，与既有正式证书一致。

未新增真机或模拟器验收；键盘、触屏、返回、TalkBack、旋转、升级安装与设备性能仍需真机验证。性能数字仅为桌面 JVM 微基准，不代表端到端提升；未以“100 倍”或“删除一半代码”作为目标或结论。

## v1.0.5 交互优化与验证（2026-12-12）

版本 1.0.5 / versionCode 6。发布前 GitHub MCP 读取 main，基线为 28a943fe6a6f805224a91dc31e6059b38fd2d655；远程最高标签及现有正式发布为 v1.0.4。保留并合入此前批准的 MintFold 图标、搜索清空/取消、独立多选与批量操作、导航样式及分类共用菜单。

本轮有限修复：取消文档对话框同时清理来源菜单，避免菜单回弹；切换导航、打开文档和批量弹窗前释放焦点/键盘；重复点击当前导航项保留页面，已打开文档不重复加载；自动命名新建防重复点击并显示进行中反馈；批量处理中禁用最近搜索，避免筛选变化清空选择。未新增动画或被否决功能，未修改生产 Worker。

首轮实际编译发现此前批量保护使用并发映射隐式 contains，Kotlin 2.0.21 拒绝该歧义；改为显式 containsKey 后重新执行完整构建。新增“编辑标签→取消后来源菜单不回弹”Compose 回归。

本轮本地实际验证：

- tools/local_signing.py build --source backup 串行执行 testDebugUnitTest、testReleaseUnitTest、lintDebug、lintRelease、assembleDebug、assembleRelease；最终 BUILD SUCCESSFUL in 4m 14s。既有 DPAPI 主/备份恢复及正式证书连续性检查通过，未生成或替换密钥。
- verify_build_reports 实际统计 debug 133、release 61，均 0 failures / 0 errors / 0 skipped。debug 套件：CollapsingSearchUiTest 11、DocumentOrganizationUiTest 6、RepositorySyncTest 47，另有名称/格式/Markdown/移动/同步中心/策略/合并等测试。
- 两变体 lint 各 0 errors、13 warnings：GradleDependency 9、DataExtractionRules 1、ObsoleteSdkInt 1、UnusedResources 1、MonochromeLauncherIcon 1。后三项来自已批准图标资源；v33 自适应资源确实包含 monochrome，lint 指向无 monochrome 的 v26 资源，仍保留警告，不宣称零警告。编译另有 Label 图标及 GET_SIGNATURES 弃用提示。
- 本地正式 APK 12,613,360 bytes，SHA-256 ab64ef415ec1465b5a4d76a385458b5c57b458214d489d84323f18a03c29a2cc；签名校验、包名 app.text2kv、1.0.5 / code 6、minSdk 26 / targetSdk 35、非 debuggable 均通过。正式证书 SHA-256 bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf。
- verify_project --tag v1.0.5 及 git diff --check 通过，版本/标签、wrapper 校验、Android XML、空白与凭据模式扫描通过；批量源码守卫通过。

设备限制：无真机或模拟器验收。Compose/Robolectric 结果不等于触屏、输入法、返回、TalkBack、旋转或升级安装实测；没有 FPS 测量，不宣称设备流畅度已实测。批量远端仍逐文档同步，不提供跨文档事务。

远程发布与独立下载复验（2026-12-12）：

- 发布源码提交 5a991c892f93ad45e2e5139c119771ceb66f57e6 已普通快进上传 main，GitHub MCP 重读一致；v1.0.5 标签创建后 API 重读确认指向同一提交。
- Android CI 成功：https://github.com/liuzifi/txt2kv/actions/runs/48973347144 。云端执行调试测试、lint、构建、APK 验签及报告上传成功。
- 正式签名发布成功：https://github.com/liuzifi/txt2kv/actions/runs/48973375569 。云端调试/正式测试、两变体 lint、正式构建、证书连续性及包名版本校验、发布资产及下载校验全部成功。
- 正式发布：https://github.com/liuzifi/txt2kv/releases/tag/v1.0.5 。APK：https://github.com/liuzifi/txt2kv/releases/download/v1.0.5/text2kv-v1.0.5.apk 。README 顶部版本及 latest 链接已更新。
- tools/verify_remote_release.py --version 1.0.5 --code 6 从无认证公开 latest 地址重新下载 APK、版本清单与 SHA256SUMS，独立验证通过。公开 APK 12,613,360 bytes；SHA-256 0d70189de724c927b032123692b3e739a23b02860a8ff4b85ef2a5a90cbb6d1e。清单哈希、apksigner、app.text2kv、1.0.5 / code 6、minSdk 26 / targetSdk 35、非 debuggable 及证书连续性全部通过。
- 公开产物与本地产物哈希分别记录，不假设不同环境构建逐字节一致；两者证书均为既有正式证书，未替换签名。无设备更新安装或流畅度实测。

## v1.0.4 修复与验证（2026-12-07）

版本 1.0.4 / versionCode 5，仅修改 txt2kv-publish。发布前 GitHub MCP 重读 main 为 0ff4021549a3cc5ad4be350dfee428bf28623462。以下记录本轮证据，不沿用历史版本测试结果作为本轮证明。

根因与实现：

- 原搜索内部 layout 虽可返回零高度，外层仍有最小 48dp 且折叠按钮保留同一高度。现完全折叠不输出布局节点，顶部工具栏负责展开聚焦；部分折叠裁剪输入框，避免越界绘制与触摸。列表状态与查询在页面保存，不随搜索节点退出而丢失。
- 宽屏入口位于左侧 360dp 文档栏，右侧编辑器不参与搜索滚动；焦点或真实 IME insets 可见时展开，下滑及回顶部展开，无动画。
- 原移动目标按钮清空 menuDoc 后，异步任务仍执行 menuDoc!!.id。现单篇与批量移动固定捕获 ID，在全屏“移动到”选择目标及新建分类；失败保留选择与错误，可重试。
- 批量移动提交前检查账户/文档/分类，分类与队列在同一 Room 事务内更新。仅目录文档先加载正文，加载失败不提交分类；正文、修订和元数据基线受保护。远端逐文档同步，不宣称跨文档事务。

几何实测（Compose JVM 固定场景，单位 dp）：搜索完整占高 86；展开时首项与列表 top 均为 182，列表可视高度 288；完全折叠后搜索节点不存在、占高为 0，列表 top 为 96，可视高度 374。top 上移与可视高度增加均为 86（断言容差 1dp）。该值属于测试字体/密度场景，不承诺所有设备输入框固定为 86dp。

调试过程记录（单篇路径测试曾长期失败）：

- 症状为等待“已选择 1 篇文档”超时。先从语义树取证：点击“移动到”后菜单窗口仍在（`重命名` 仍可查到），选择器节点为 0，说明点击未生效而非选择器渲染失败。
- 更早的诊断显示菜单存在两个 root（主窗口 + `ModalBottomSheet` 独立窗口）。Robolectric 不会把触摸坐标派发进该独立窗口，`performClick()` 的物理点击落在主窗口，`clickable` 的 `onClick` 从未执行，`moveTargets` 因此保持为空。
- 结论是该失败源于测试基础设施限制，不是应用缺陷；同一 `onClick` 分支在真机正常。改用 `performSemanticsAction(SemanticsActions.OnClick)` 后仍执行真实 `clickable` 处理逻辑（未绕过应用代码），用例随即通过；同时把等待条件改为节点存在再 `assertIsDisplayed`，避免不可见节点被误判为失败。
- 未削弱断言：仍校验目标分类写入、文档二不受影响、迁移后 `folder=="folder"`。

本轮本地最终结果（实际执行，未沿用历史数据）：

- `tools/local_signing.py build --source backup` 实际串行执行 testDebugUnitTest、testReleaseUnitTest、lintDebug、lintRelease、assembleDebug、assembleRelease，BUILD SUCCESSFUL in 1m 55s。
- JUnit XML 实际统计：debug 119、release 61，均 0 failures / 0 errors / 0 skipped。debug 套件分布：CollapsingSearchUiTest 9、DocumentNamesTest 8、DocumentOrganizationUiTest 2、FeatureGapTest 18、FormattingTest 10、MarkdownTest 3、MoveDocumentsUiTest 2、RepositorySyncTest 39、SyncCenterUiTest 6、SyncPolicyTest 18、ThreeWayMergeTest 4。
- 两变体 lint 均 0 errors / 10 warnings（9 GradleDependency、1 DataExtractionRules）。`Icons.Label`、`GET_SIGNATURES` 编译弃用提示仍在，非构建错误。
- 正式 APK 12,577,276 bytes；SHA-256 c3b8fce01b8ec28967d2a8583df1797e7457e8b8f2789fd5908280a56211cadd。apksigner 通过：v2、单签名者 RSA 3072，证书 SHA-256 bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf，与既有正式版连续；aapt 确认 app.text2kv、1.0.4 / code 5、minSdk 26 / targetSdk 35、非 debuggable。
- `tools/verify_build_reports.py` 在最终报告上退出码 0 并输出上述计数，可作为本轮机器可读证据。

远程发布与独立验签（实际执行，未沿用历史数据）：

- 本地提交 7217bfe9a2b455dfa734a195b813415cff74ee6a（17 文件，+588/−95）以普通快进推送至 main；推送前 `git ls-remote` 为 0ff4021，推送后读为 7217bfe。`tools/github_admin.py tag` 先断言 main 已更新且 tag/release 均不存在，再创建 v1.0.4，并重读引用确认指向同一提交。
- 普通 CI [run 47800222048](https://github.com/liuzifi/txt2kv/actions/runs/47800222048) 成功，10 个步骤全绿：verify wrapper and version、安装固定 Android 包、Compile/unit test/lint、Verify debug APK、上传产物。
- 签名发布 [run 47800460554](https://github.com/liuzifi/txt2kv/actions/runs/47800460554) 成功，逐步骤确认：Check version and tag before signing、Validate and decode persistent signing key、Tests/lint/signed release、Verify signature/package/version/certificate continuity、Publish verified release assets、工作流内部 `sha256sum --check`、Remove signing material。
- [Release v1.0.4](https://github.com/liuzifi/txt2kv/releases/tag/v1.0.4) 为 latest、非 draft、非 prerelease，含 3 个资产：`text2kv-v1.0.4.apk` 12,577,276 bytes、`version.json` 1,933 bytes、`SHA256SUMS` 164 bytes。
- `tools/verify_remote_release.py` 从 `releases/latest/download` 重新下载全部资产并通过：SHA256SUMS 逐文件匹配；manifest 的 applicationId/versionName/versionCode/asset/sha256 一致；apksigner 单签名者 v2/RSA 3072，证书 SHA-256 bed0c403…，与既有正式版连续；aapt 确认 app.text2kv / 1.0.4 / code 5 / minSdk 26 / targetSdk 35 / 非 debuggable。
- 远程 APK SHA-256 为 36b12a4423b752414c72837a800b6c810acaf1ca0b16f268c092edc3e8903b07，与本地构建的 c3b8fce0… 不同属正常：CI 在干净环境重新执行 Gradle 构建，产物非逐字节可复现；两者签名证书、包名与版本元数据一致。证据保存在 `dist/remote-v1.0.4/`（含 verification.json）。

设备边界：没有真机或模拟器验收；实际输入法、旋转、大字号、TalkBack、触屏及升级安装仍待设备验证。Room/fake API 和 Compose JVM 测试不等于生产端到端验证。未修改生产 Worker。

## v1.0.3 修复与验证（2026-12-06）

版本 1.0.3 / versionCode 4，仅修改 txt2kv-publish。发布前远程 main 经 GitHub MCP 重读为 e5b8e95af00be695ebc70bce19cc938eae6eea70，v1.0.3 tag 不存在；既有公开仓库和 production 环境存在。本版本本地正式构建、普通/正式 CI、latest Release 与公开下载独立验签均已完成，以下历史版本结果单独保留。

根因与修复：

- 旧草稿 snapshot 与 pull 竞态：writer session 隔离、真实正文 dirty、offer/close 互斥；先登记未落盘输入保护，再事务核对会话和最新值，关闭排空最终输入。干净编辑器接收远端正文，无真实输入不写回旧快照。
- local == base 的仅分类改动采纳 remote 正文；正文相等、timestamp 不同时刷新 baseline。成功上传先记录 snapshot 正文 ack，metadata 失败重试不重复正文或已成功置顶；后续 revision 保留待同步。
- 409 重读目标，仅可证明等正文时收敛，不假成功；remoteExists 独立于 timestamp 0。旧 conflict 只在正文、远端身份和分类均可证明安全相等时逐条消解，不全局清冲突。
- 持久 KV 哈希/已见版本和分类旧值证据，已知旧读不在两分钟后回滚；重启、后续正文版本和一次收敛目录读不丢弃分类旧值证据。Room schema 1→2 增加 RemoteEvidence 和 remoteExists，保留时间戳为 0 的真实冲突。
- rename/delete 核对正文和独立分类差量基线，rename 后目标改变保留双方冲突。KV 无原子 CAS，检查到写入之间仍有竞态。分类无独立版本，主动改回已知旧值和旧读不可分，保守延后；不宣称强一致。
- 低干扰状态图标保留 48dp 可访问操作，本地失败明确显示。列表共享有界 nestedScroll offset；真实上/下滑、顶部、焦点/IME、query、精确列表位置回归，无动画。新查询按各页面筛选规则回顶部，单纯折叠/展开不重置查询和列表。

本地最终结果：

- 使用 tools/local_signing.py build --source backup 实际执行 testDebugUnitTest、testReleaseUnitTest、lintDebug、lintRelease、assembleDebug、assembleRelease，BUILD SUCCESSFUL in 4m；120 actionable tasks，62 executed、58 up-to-date。全部 Gradle 串行；未重装依赖。
- JUnit XML 实际统计：debug 109、release 61，均 0 failures / errors / skipped。debug 为 61 原纯测试、6 原 UI、35 RepositorySyncTest（fake API + 实际 Room + 迁移/草稿）、7 CollapsingSearch UI；上轮定向 95/完整 102 已被此完整轮次取代。
- 两变体 lint 均 0 errors / 10 warnings：9 GradleDependency、1 DataExtractionRules。既有 Icons.Label、GET_SIGNATURES 编译弃用提示仍在，不属于构建错误。
- 使用现成隔离工具链和 Robolectric init（原版运行库、代理传递），本地关闭 Kotlin 增量编译；这些本地设置不提交、不改 Linux CI。两份正式签名 DPAPI 恢复、密钥库打开、私钥 CSR、证书一致性与受限 ACL 通过，并实际从备份构建。
- 本地正式 APK 12,560,888 bytes；SHA-256 0792e299bf2fe0ef4e4aac1e98639a158f2601e2c43e42d4b584134263a052ec。apksigner 与 aapt 门禁通过：app.text2kv，1.0.3 / code 4，非 debuggable；证书 SHA-256 bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf，与既有正式版一致。
- Wrapper / version-tag / Android XML / whitespace / credential pattern 和 git diff --check 通过；提交前历史 160 个 Git blob 敏感扫描通过。公开下载验证工具改为优先使用当前项目已有 SDK，保留旧兄弟目录兼容，不下载工具链。

远程已取得证据：

- 发布提交 [c859396e3bbe6e411f3335f9e30fdb48a6cddeab](https://github.com/liuzifi/txt2kv/commit/c859396e3bbe6e411f3335f9e30fdb48a6cddeab)，父提交 e5b8e95；普通快进上传，无 force、无历史改写。上传后 GitHub MCP 重读 main 一致；v1.0.3 tag 创建前核对不存在，创建后重读指向该提交。
- [Android CI 47686181900](https://github.com/liuzifi/txt2kv/actions/runs/47686181900) completed / success。实际下载报告，Linux debug JUnit XML 为 109 tests、0 failures/errors/skipped；debug lint 0 errors / 11 warnings（OldTargetApi 1、GradleDependency 9、DataExtractionRules 1），与本地 10 warnings 分别记录。报告与日志保存在被忽略的 dist/remote-v1.0.3，日志按实际签名密码内存匹配扫描通过。
- [Signed Android release 47686762823](https://github.com/liuzifi/txt2kv/actions/runs/47686762823) completed / success。逐步骤重读：tag/版本门禁、SDK、持久密钥恢复、Tests/lint/signed release、签名/包名/版本/证书连续性、发布与重新下载校验、密钥清理均 success。该流程未上传 release XML/lint 报告，不沿用本地数量作为远程 release 精确统计。实际下载日志并按实际签名密码内存匹配扫描通过。
- [Release v1.0.3](https://github.com/liuzifi/txt2kv/releases/tag/v1.0.3)，ID 471443074，非 draft、非 prerelease；latest API 重读确认为 v1.0.3。三个资产均实际从公开 latest/download 下载，SHA256SUMS 完整覆盖 APK/manifest，逐项 SHA-256 与 GitHub API digest 匹配。
- 公开 APK 12,560,888 bytes，SHA-256 6e447104fba7930df911a59bc6784151aeee356b9953c63d1183d92988fa6cab；version.json 2,560 bytes，SHA-256 8b8e9ae50d5ca122e5ac4b0cf8150e61e44c18283b1a54aeedffc8cffd3a0008；SHA256SUMS 164 bytes，SHA-256 fe3144a2e680e6845cf74fc686262905d245d3c994eb36882a440ffa0cada6e9。
- 独立 apksigner 验证 APK v2、单签名者 RSA 3072，证书 SHA-256 bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf，与既有正式版及本地密钥一致。aapt/manifest 确认 app.text2kv、1.0.3 / code 4、minSdk 26 / targetSdk 35、非 debuggable。
- 本地与远程 APK 哈希分别记录，不声明跨工具链逐字节可复现。下载资产、verification.json、Release 元数据、两类 CI 日志/状态与普通 CI 报告保存在被忽略的 dist/remote-v1.0.3。

提交前扫描 55 份本地构建/daemon 日志，未发现实际签名密码明文。暂存检查发现三个新增 Kotlin 文件为 CRLF，统一为 LF 后检查通过再提交，未改变代码逻辑。

设备边界：没有用户真机日志、可用设备或模拟器验收。实际 Room/fake API 的 JVM 集成回归不是生产端到端或设备证明，不能宣称用户问题已真机消除；安装升级、实际输入法、TalkBack、旋转、WorkManager 调度仍待设备验证。

## v1.0.2 修复与验证（2026-12-06）

版本 1.0.2 / versionCode 3，仅修改 txt2kv-publish。以下为实际本地与远程发布结果。

根因证据：v1.0.1 AppScreen.kt 第 200–201 行，在同一 LazyColumn 中分别以 SyncConflict.docId 和删除 Document.id 作为未分区键；同一文档同时冲突与删除时重复。队列通常使用 doc: 前缀，但不能代替跨分区命名。现 SyncCenter.kt 使用 operation:、conflict:、deleted: 与 header: 独立命名空间，状态项用 Column 包裹。原 Dialog 的 Surface fillMaxSize 和有界 Column 内 weight 列表未显示纵向无限约束的确定证据；未用 catch 隐藏布局异常。日期使用 java.time（minSdk 26），零时间单独显示；空队列和缺失关联名称已覆盖。

编辑页标题增加 48dp 点击高度、按钮角色、操作标签与编辑图标。名称对话框预填并选择当前名称，仅修改独立名称状态，确认调用原 repo.mutate 的最新文档事务，正文、草稿写入器、选区和滚动不重建。空白、保留名、过长、无效字符及同账户名称冲突清晰提示；事务同时检查其他文档本地名、远端旧名和删除副本。取消 / no-op 不调用 mutate；mutate 本身保留相同数据不排队门控。离线只能检查本地已知目录，未知远端同名仍由同步核验。

本地实际结果：

- 独立纯 Kotlin 61 项通过；Gradle debug 67 项（含 6 项 Robolectric / Compose UI）、release 61 项，全部 0 失败、0 错误、0 跳过。新增 8 项名称规则和 6 项 UI 测试。UI 覆盖空队列返回、失败队列/同 ID 冲突/删除副本共存及按钮回调、空转非空再清空、取消与无变化、空白错误、事务重名提示后重试。
- testDebugUnitTest、testReleaseUnitTest、lintDebug、lintRelease、assembleDebug、assembleRelease 完整联合构建最终 BUILD SUCCESSFUL in 37s，120 tasks（5 executed、115 up-to-date）。两变体 lint 均 0 errors / 10 warnings（9 项既有依赖提示、1 项备份规则）。
- 下载曾遭遇截断、429、Robolectric Android 镜像校验失败；重叠构建曾触发 Kotlin 增量缓存冲突，已停止并串行恢复。最终本地运行使用已核对官方 SHA-1 的原版 nativeruntime-dist-compat 1.0.16 测试库与仅本地 init 脚本，传递代理、关闭增量编译；这些本地替代不提交且不改变 CI 配置。重试后 6 项 UI 均实际通过，不把下载失败计为测试通过。
- 正式 APK 12,528,124 bytes；SHA-256 a69059229a7fe4886aae08c125757b1ba88459935a8fe774b5100b6c925904cc。apksigner 校验通过，证书 SHA-256 bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf，与既有正式版一致；aapt 包名 app.text2kv，1.0.2 / code 3、min 26 / target 35。远程产物哈希独立记录，不承诺不同环境字节一致。
- Wrapper / version-tag / Android XML / whitespace / credential pattern 检查与 git diff --check 通过。

远程发布结果：

- 发布提交 [9468639f3adb8326c57d034668deabc1d3220942](https://github.com/liuzifi/txt2kv/commit/9468639f3adb8326c57d034668deabc1d3220942)，父提交 36b74a2；普通快进上传，无 force、无历史改写。tag v1.0.2 由 API 创建后重读确认为该提交，Release 不存在时先创建。
- [Android CI 47648082715](https://github.com/liuzifi/txt2kv/actions/runs/47648082715)：completed / success，Linux 标准 Android 35 构建含 debug 单元测试（Compose UI 测试在 debug 变体中执行）。
- [Signed Android release 47648967436](https://github.com/liuzifi/txt2kv/actions/runs/47648967436)：completed / success。逐步骤核对：版本与 tag 门禁、Android 包安装、密钥恢复、Tests, lint, signed release、签名/包名/版本/证书连续性校验、发布资产上传与重新下载哈希校验、签名材料清理全部 success；Gradle 阶段 12:23:31–12:29:25。该流程未上传 release XML/lint 报告，精确 release 测试数量沿用本地报告，不冒充远程独立统计。
- [Release v1.0.2](https://github.com/liuzifi/txt2kv/releases/tag/v1.0.2)（ID 471168924）非 draft、非 prerelease，作为 latest 发布。API 重读三资产：text2kv-v1.0.2.apk 12,528,124 字节、version.json 1,566 字节、SHA256SUMS 164 字节。
- 通过 [独立验证工具](../tools/verify_remote_release.py) 从公开 `releases/latest/download` 实际下载全部资产：SHA256SUMS 逐项匹配、manifest 包名/版本/哈希一致、apksigner 通过（APK Signature Scheme v2，单签名者 RSA 3072，证书 SHA-256 bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf，与 v1.0.0/v1.0.1 连续）、aapt 确认 app.text2kv、1.0.2 / code 3、minSdk 26、targetSdk 35、非 debuggable。
- 远程 APK SHA-256：1442275ece8d45a195137121ae8bebd86579d957cceaf3254015b3a1ed1c1eed。远程与本地构建哈希不同，属不同工具链/签名流程的正常差异，不声明逐字节可复现；证据保存在被忽略的 dist/remote-v1.0.2。

设备边界：本地 SDK 新 adb 在 Windows 7 启动失败；现有 adb devices -l 正常返回空设备列表。无可用设备、无用户崩溃 log，未进行真机安装、升级、触屏、IME、旋转、TalkBack 或 Room 并发集成验收；不能据此声称用户真机闪退已复测消失。Compose JVM 测试只证明覆盖的组合状态与回调。

## v1.0.1 修复与发布验证（2026-12-06）

本轮仅修改 txt2kv-publish，版本 1.0.1 / code 2，已发布到公开仓库 main，并创建独立 v1.0.1 tag 和 latest Release；未修改生产 Worker。下文 v1.0.0 保留为历史发布证据。

发布提交：[bcf5999872ac595175550e5149a5652e7f0f7ad4](https://github.com/liuzifi/txt2kv/commit/bcf5999872ac595175550e5149a5652e7f0f7ad4)。tag v1.0.1 经重读确认指向该提交；普通快进上传，无 force、无历史改写。v1.0.0 Release（ID 471071216）及其三个资产仍保留。

远程 Linux Ubuntu 22.04 / JDK 17 / 标准 Android 35 SDK：

- [Android CI 47642542002](https://github.com/liuzifi/txt2kv/actions/runs/47642542002)：completed / success。已下载报告资产，debug JUnit XML 合计 53 tests、0 failures/errors/skipped；lint debug 为 0 errors、11 warnings（OldTargetApi 1、GradleDependency 9、DataExtractionRules 1）。本地 lint 为 10 warnings，不能混写为 Linux 结果。
- [Signed Android release 47642634616](https://github.com/liuzifi/txt2kv/actions/runs/47642634616)：completed / success。下载日志确认 testDebugUnitTest、testReleaseUnitTest、lintDebug、lintRelease 均执行，BUILD SUCCESSFUL in 4m 15s；签名、版本递增和证书连续性门禁、发布后重新下载校验、签名材料清理均成功。该流程没有上传 release XML/lint 报告，精确 release 测试数量沿用下述本地报告，不冒充已独立统计远程 release XML。

[正式 Release](https://github.com/liuzifi/txt2kv/releases/tag/v1.0.1)（ID 471121621）非 draft、非 prerelease，重新读取 latest API 确认为 v1.0.1。已使用独立工具从公开 latest/download 下载全部三个资产，核对 SHA256SUMS 完整性、版本清单及 GitHub API 三个资产 digest：

| 资产 | 字节 | SHA-256 |
|---|---:|---|
| text2kv-v1.0.1.apk | 12511740 | 32e8ed2d40cfd405e73ed49cf6f32ba75b93790ef757cc07c9697b3706eda6a4 |
| version.json | 1844 | bfb60430d879a5c9a1163729c583cd01e330ce88837ed848f389554ff2827e8a |
| SHA256SUMS | 164 | 269c2a55c0cb96e69929dda440b841b407afb3d371195e9b3723f701ffe9b156 |

下载 APK 经独立 apksigner 校验：v2 签名、单签名者 RSA 3072，证书 SHA-256 bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf；aapt 确认 app.text2kv、1.0.1 / code 2、minSdk 26、targetSdk 35、非 debuggable。与 v1.0.0 同证书，满足同证书兼容覆盖条件；未进行设备安装覆盖。Linux APK 哈希与下述本地构建不同，本记录分别保留，不声称逐字节可复现。证据保存在被忽略的 dist/remote-v1.0.1，包含下载资产、verification.json、CI/release 日志和普通 CI 报告归档。

README latest 入口保留；发布前版本/tag 门禁、53 项独立纯测试、暂存 diff 检查与 143 个历史 Git blob 敏感扫描通过。未提交签名材料或凭据。编辑器抖动、输入法、WorkManager 实际调度、升级安装及多设备行为仍待真机验收，自动测试不能证明这些设备问题已消除。

修复根因与请求行为：

- v1.0.0 已有 WorkManager 30 秒起始指数退避，并非完全无退避；旧实现每次本地修改追加一次网络任务，启动也触发全量同步；现改为本地保存零网络排队，远端默认 30 分钟，可选 15/30/60/120/360 分钟或仅手动。配置变化取消旧配置任务再重调度，启动保持已有周期任务。自动触发统一检查持久 lastAttempt、nextAt、退避和认证状态；401/403 后暂停至重新登录。手动唯一任务 KEEP 去重，短时间连续完成也有 5 秒门控；非计费网络约束包含手动同步。后台不能承诺准点。
- 旧实现每个文档各自获取完整目录并无条件写标签/文件夹；现每轮获取并复用一份文档目录、一份文件夹目录（常规目录请求固定 2 次），每个待上传正文仍需定点读取版本，正文改变才条件写入，分类仅与独立基线差异时写入。分类未改变时保留远端独立变化；同字段并发更改进入冲突。新建、重命名、删除及未知结果核验会增加必要请求，不承诺所有操作固定请求数。
- 旧 no-op 比较发生在 revision 自增之后；现先比较变更再增 revision/建历史/排队。上传只确认匹配的快照修订，后续编辑继续待处理；冲突标记事务读取最新正文，不用请求前文档覆盖新修订。刚写后 120 秒内的较旧版本或短期 404 延后核验，超过窗口仍检查真实冲突；不宣称消除 KV 全部竞态。
- 编辑选区与 composition 状态变化不提交正文，状态行固定单行触控高度；草稿 writer 顺序落盘、合并排队值，离页关闭 channel 排空后结束 owned job。编辑期间不将远端正文灌入 Room/输入框；干净态回读仅更新有效选区。进程被强杀仍不能保证最后一瞬间未完成的磁盘写入。
- 同步中心提供全屏待处理/错误/冲突/恢复入口、立即同步及仅上传；仅上传仍做目录和目标版本检查。首页、编辑器图标和状态行、设置均有入口。分享搜索为本地名称/url/key 匹配，不联网；显式刷新 busy 防重入。有效期格式未可靠解析，按原值展示，不虚构有效状态筛选。

已执行独立纯 Kotlin/JUnit 测试 53 项通过（原有 35 + 同步策略 18）；覆盖间隔边界、仅手动、认证阻断、退避上限、短期旧读/新版本/窗口到期、相同正文不保存与后续修订不确认。Gradle debug/release 各 53 项，报告均为 0 failure/error/skip。静态项目检查（tag 门禁 v1.0.1）和 git diff --check 通过。曾在中间构建发现时间显示语法错误及独立测试脚本类参数拼接错误，已修复后重跑，不将失败轮次记为通过。

最终签名构建（tools/local_signing.py build --source backup，执行 testDebugUnitTest、testReleaseUnitTest、lintDebug、lintRelease、assembleDebug、assembleRelease）：BUILD SUCCESSFUL in 3m 1s，116 actionable tasks；debug/release lint 均 0 errors、10 warnings（依赖更新与备份规则提示，与 v1.0.0 相同构成）。apksigner 验证通过，APK Signature Scheme v2、单签名者 RSA 3072；证书 SHA-256 bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf，与两份正式密钥库及 v1.0.0 发布证书一致。aapt：app.text2kv、versionName 1.0.1、versionCode 2、minSdk 26、targetSdk 35、非 debuggable。产物 [text2kv-v1.0.1.apk](../dist/text2kv-v1.0.1.apk) 12,511,740 字节，SHA-256 5e41b2def19037425ff07df0353c17f4f8d79501bb80c5272e2f21d59017ecf5；dist 同步生成 version.json 与 SHA256SUMS。构建前两份签名材料 DPAPI 恢复、keytool 打开、私钥 CSR、受限 ACL 全部复验通过；构建与 Gradle daemon 共 30 份日志按实际密码内存匹配扫描，未发现明文。

限制：没有设备或模拟器验证 WorkManager 实际触发、Room 并发集成、IME、旋转、小屏、TalkBack、大字体、升级安装与网络故障恢复。JVM 策略测试不是这些行为的集成证明；旧版缓存缺失的元数据历史基线无法重建，首次兼容采用保守本地基线。KV 仍无原子 CAS、mutationId 或增量 cursor。Context7 已查询 AndroidX WorkManager 文档但服务未返回匹配结果；本轮未升级依赖或 CI action 版本，API 兼容性由固定 2.9.1 实际编译核验。

## GitHub v1.0.0 发布实测

- 公开仓库：https://github.com/liuzifi/txt2kv ，默认分支 main。原工程逐文件 Git blob 比对一致后移至 legacy-web，原始提交 80917b2c1cba9574657894a414115b8bed09b1ed 仍为当前提交祖先；未强推或重写历史。
- 源码导入提交：5e4371dbf4f7f0f757468d94e655eac20fc9abba。正式 tag v1.0.0 对应提交：eea305c665b3c8e54ebd0e6f07ebb403125f6364；版本配置为 versionName 1.0.0、versionCode 1。
- [Linux CI 47634980694](https://github.com/liuzifi/txt2kv/actions/runs/47634980694)：success，标准基础 Android 35 / Build Tools 35.0.0，testDebugUnitTest、lintDebug、assembleDebug 与 debug APK 验签成功；Gradle BUILD SUCCESSFUL in 3m 39s。先前导入提交的 CI 因文档提交被并发规则取消，没有失败构建。
- [正式发布 47635383529](https://github.com/liuzifi/txt2kv/actions/runs/47635383529)：success；tag/HEAD 门禁、SDK 安装、正式签名配置、testDebugUnitTest、testReleaseUnitTest、lintDebug、lintRelease、assembleRelease、证书/包名/版本校验、发布后下载哈希与签名材料清理步骤全部成功；Gradle BUILD SUCCESSFUL in 3m 56s。
- production 五项签名 Secrets 以 GitHub 公钥 sealed box 加密配置，写后重读名称确认；扫描远程日志未发现实际签名密码、原始密钥库 Base64 或凭据明文。签名及 DPAPI 文件未进入仓库。
- [Release v1.0.0](https://github.com/liuzifi/txt2kv/releases/tag/v1.0.0)：非 draft、非 prerelease，作为 latest 发布；Release ID 471071216。包含版本化 APK、version.json 和 SHA256SUMS，三项资产均已公开实际下载。
- 通过 [独立验证工具](../tools/verify_remote_release.py) 从公开 latest 入口下载到本地 dist/remote-v1.0.0；三项资产 12,478,968 / 808 / 164 字节。SHA256SUMS、manifest、Android apksigner、aapt 均验证通过。包名 app.text2kv，versionName 1.0.0，versionCode 1，min SDK 26，target SDK 35，非 debuggable，单签名 RSA 3072 / APK v2。
- 远程 APK SHA-256：c611c2b4a4a03e0680224fc00580ad594f4908b511c3a34936b9d68e2e32755e。
- 正式证书 SHA-256：bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf；与两份既有本地正式签名完全一致。
- 本机早期 APK 的哈希与远程不同；远程采用标准 SDK 且包含默认更新源配置，未声明可重复构建字节一致。Android 更新源默认为 liuzifi/txt2kv，README 顶部固定 latest 入口。
- 下载直链：https://github.com/liuzifi/txt2kv/releases/download/v1.0.0/text2kv-v1.0.0.apk 。设备安装、跨版本更新及交互集成尚未实测，详见本文末尾边界。

## 实际执行结果

| 检查 | 结果 |
|---|---|
| Gradle 工程任务枚举 | 成功 |
| Kotlin debug 编译（含 Room KSP） | 成功 |
| debug APK 构建、debug 单元测试、debug lint 联合执行 | 本轮最终 BUILD SUCCESSFUL，1 分 53 秒；55 项任务，18 执行、37 最新 |
| JUnit | 35 项通过，0 失败、0 错误、0 跳过；格式化 10 项、Markdown 3 项、三方合并 4 项、本轮缺口回归 18 项；另独立纯 Kotlin 脚本 35 项通过 |
| lint | 0 errors、10 warnings；9 项依赖更新提示、1 项 Android 12 备份规则提示 |
| APK 签名校验 | Android Build Tools apksigner 校验退出码 0 |
| APK 元数据 | app.text2kv，versionName 1.0.0，versionCode 1，min SDK 26，target SDK 35，debuggable |
| 缺签名正式构建 | 前轮实际执行失败，任务图就绪后、任务开始前拒绝执行，符合预期；本轮未重复正式构建 |
| 工程静态检查 | Wrapper 哈希、版本、Android XML、空白与凭据模式检查通过 |

最终 debug 产物：[app-debug.apk](../app/build/outputs/apk/debug/app-debug.apk)，19,007,936 字节。

SHA-256：84249fb03a2ed69c6b95fc3dd0df6c7e7c738f973e5d425ca17cdacb7fc5746b。

报告：[单元测试](../app/build/reports/tests/testDebugUnitTest/index.html)、[lint](../app/build/reports/lint-results-debug.html)。报告、APK 和本地工具链不提交远程仓库。

## 正式签名与备份验证（2026-12-06）

- 独立 RSA 3072 / SHA256withRSA 正式 JKS，有效期 10000 天；未使用 debug 签名。密码由安全随机源生成，每个 48 字节随机输入，经 Windows DPAPI CurrentUser 加密后保存，无明文密码文件。
- 项目外目录：txt2kv-signing-private、txt2kv-signing-backup。两目录关闭 ACL 继承，仅当前用户与 SYSTEM；重新检查目录及所有材料文件权限通过。
- 主副本与备份分别通过 DPAPI 解密、keytool 打开密钥库、使用私钥生成内存 CSR、公开证书导出及指纹比对；两份密钥库字节相同。重复 generate 拒绝覆盖已存在目录，符合预期。
- 实际使用备份目录材料执行 testDebugUnitTest、testReleaseUnitTest、lintRelease、assembleRelease，BUILD SUCCESSFUL，3 分 33 秒；88 项任务，40 执行、48 最新。debug/release 各 35 项测试，均 0 失败、0 错误、0 跳过。
- release lint：0 errors、10 warnings。报告：[release 单测](../app/build/reports/tests/testReleaseUnitTest/index.html)、[release lint](../app/build/reports/lint-results-release.html)。
- apksigner 验证成功，APK Signature Scheme v2；包名 app.text2kv，versionName 1.0.0，versionCode 1，min SDK 26，target SDK 35，非 debuggable。APK 证书与两份密钥的预期指纹一致。
- 公开证书 SHA-256：bed0c403e1c2c57f2e930e754c203cfa43cda5b3da899e4026664df48d2fadaf。
- 正式发布产物：[text2kv-v1.0.0.apk](../dist/text2kv-v1.0.0.apk)，12,478,968 字节；SHA-256：028062c0274d6d8e9ab57ef107a6bb51ffc6911205153c12f5c0cd4d7543f282。
- 附带 [version.json](../dist/version.json) 和 [SHA256SUMS](../dist/SHA256SUMS)；原始产物为 [app-release.apk](../app/build/outputs/apk/release/app-release.apk)。构建产物、DPAPI 文件增加忽略规则。
- 对构建日志及 Gradle daemon 日志按实际密码进行内存匹配扫描，只输出通过/失败；23 份日志未发现密码明文。没有向对话输出密码或私钥。
- 没有初始化 Git、创建远程仓库、上传或运行远程发布。现有文件未提供 Git 元数据，因此不能运行 git diff --check；由工程脚本检查源码空白、版本、Wrapper 哈希、XML 与凭据模式。

**恢复范围限制：两份均位于同一机器，不是异地备份。** DPAPI 恢复依赖原 Windows 用户配置及主密钥，尚无跨机器便携密码托管；系统重装、账户配置丢失或机器损坏可能使两份同时不可用。本次实际恢复证明仅覆盖当前用户同机恢复和使用备份构建，不能替代灾难恢复演练。发布操作及后续保管要求见 [RELEASE.md](RELEASE.md)。

## 工具链与 SDK 限制

本机 Windows 7，隔离 JDK 17.0.9、Gradle 8.9、AGP 8.7.3、Kotlin/Compose plugin 2.0.21、KSP 2.0.21-1.0.28、Build Tools 35.0.0。

Gradle Wrapper JAR SHA-256：498495120a03b9a6ab5d155f5de3c8f0d986a449153702fb80fc80e134484f17。

本机下载的 Android 35 平台实际来自 ext15 扩展包。基础平台包多次受网络截断或停滞影响未成功获取；为完成本地编译，将隔离 SDK 的平台元数据调整为基础 API 35，删除不兼容的包 XML 后使用旧式属性发现。编译使用 ext15 的平台类库，因此这次本地成功不能替代标准基础 SDK 的干净构建验证。APK 元数据也包含平台版本名称 15，不能据此认定标准 SDK 产物完全一致。

CI 使用官方 SDK 管理器安装基础 Android 35，不调用本地 SDK 修正工具；本次远程 Linux 普通与正式构建均已成功，解除标准 SDK 干净构建未验证的限制。本地首次 lint 曾因 TLS 依赖下载失败，重试后成功。

## 本次修复

- 编辑器格式面板缺失闭合括号、图片标题字符串语法。
- 更新安装器兼容可空签名数组；无有效已安装签名时拒绝升级。
- 首字母搜索统一改为 API 24 起可用的 ICU 中文拼音 Collator，与参考网页使用相同 23 个汉字边界；Android 8/9 可用，拉丁字母与数字逐字符保留。展示时重新计算标题与摘要索引兼容旧缓存。它是排序近似，不承诺多音字或不同系统 ICU 版本完全相同；单测验证的是 JDK 中文 Collator，Android 8/9 真机排序仍待验收。
- 搜索结果的标题、摘要、标签与缓存正文命中片段支持词面高亮；首字母查询不做汉字位置映射高亮。
- Markdown 任务项渲染为禁用的只读复选框，保留勾选状态、嵌套结构与代码字面量；编辑任务状态需切回编辑器。
- 预览新增原生代码块列表，按 CommonMark 语法树提取围栏、缩进、嵌套代码块，逐段复制完整内容（包括解析器保留的结尾换行）；仅面板预览截断为 2000 字符。WebView 仍禁 JS，无脚本桥。
- 对照参考网页 3042–3321 行补齐行内包裹：ASCII 光标词选取、外部空白、粗斜体边界、逐行保留引用/列表/任务前缀、全选已包裹取消、颜色替换/取消、含反引号的代码包裹。补齐嵌套行内格式回车续行、代码优先、任务重置与大整数编号递增；成对格式内按参考在整行后追加空格式，普通列表仍在 Android 光标处拆分，引用续行不追加 >。
- 设置新增当前账户清除入口，展示本地与待同步数量，需完整确认文字且待同步/冲突内容另勾选放弃；同步锁内核对账户和实时待同步状态，事务移除该账户正文、文件夹、队列、冲突、历史、分享与同步状态，断开连接并清认证。其他账户数据保留，公共无认证图片缓存不属于账户隔离数据。
- 1000dp 起文档列表与正文双栏，左侧 360dp；文档组件按标识隔离，切换入口退出当前文档；正文内的编辑预览分屏继续按可用宽度判断。
- 新增 18 项纯函数回归，覆盖多行/颜色/续行选区、任务 HTML、准确代码提取、搜索字面范围与首字母边界；修正首轮新增测试的越界终点后重新运行通过。独立纯测试脚本包含新增源码与测试类。
- 正式签名门禁前移到任务图检查，覆盖完整、限定与缩写 release 任务选择，避免执行大量依赖后才失败。

## 尚未验证与功能边界

没有真机或模拟器验收：Keystore 重启持久化、Room 进程重建、WorkManager 调度、断网恢复、多设备冲突、上传成功后客户端超时、分享与历史接口、系统文件选择器与更新安装仍需授权测试环境验证。当前单元测试不覆盖这些集成行为。

已生成独立正式密钥，实测本机备份恢复、GitHub 正式发布、公开资产下载及证书连续性检查；尚未执行设备更新安装。README 顶部 latest 链接已有正式可下载资产。

界面尚未完成小屏、横屏、平板、200% 字号、TalkBack、深色对比度和键盘实测；不声称已通过视觉或无障碍验收。

本轮新增搜索高亮、只读任务框、原生逐代码块复制、双栏布局均只完成源码、构建与纯函数自动验证；未做触屏、剪贴板、WebView、Android 8/9 ICU、账户清除的 Room/Keystore 集成及旋转切换验收，不能以 JVM 单测替代。账户清除不是安全擦除：不承诺 SQLite 物理页中旧数据不可恢复；中途进程终止的跨 Room/DataStore/Keystore 一致性也仍需设备验证。实现边界及服务端限制见[功能对照](FEATURE_MATRIX.md)。KV 最终一致性不能提供跨实例原子 CAS，客户端冲突保留不能消除全部服务端竞态。
