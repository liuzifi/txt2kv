# 不变量、属性测试与反例记录

本文记录 `InvariantPropertyTest` 覆盖的确定性属性、小域穷举与已记录反例，以及它们**没有**证明的边界。所有测试使用固定随机种子，不依赖网络或 Android 设备，在 `testDebugUnitTest` 中运行。

> 范围声明：这些检查验证纯逻辑（编辑器、Markdown 安全清洗、备份、URL、名称校验等）的性质，不是整个应用的端到端形式化证明，也不代表性能“提升 100 倍”或可删除一半代码。涉及 Room、Android Keystore、WebView、IME、真实服务端同步与设备性能的边界见文末。

## 测试映射

| 测试 | 方法 | 覆盖的输入规模与不变量 |
|---|---|---|
| `wrapIsAnInvolutionAndAlwaysReturnsValidOffsets` | 3000 组随机文本/选区 × 4 种定界符（`**`、`==`、`~~`、`` ` ``） | 单层包裹后再次包裹还原原文；返回的 `start`/`end` 始终合法有序 |
| `listAndHeadingCommandsToggleWithoutChangingUnmarkedText` | 800 组随机多行文本 × 7 个命令（无序/有序/任务/引用/H1/H2/H6） | 命令二次执行还原原文，不吞掉正文行首空格 |
| `colorCommandTogglesBackForUnmarkedText` | 1000 组随机文本与选区 | 颜色命令二次执行还原原文 |
| `findReplaceRangesAreSortedBoundedAndHonorOptions` | 1500 组随机文本 × 7 种查询 × 8 种选项组合 | 匹配区间有序、非空、有界；大小写/整词选项语义；替换结果与逐区间替换一致；空查询不改动文本；正则零长度匹配被跳过 |
| `threeWayMergeExhaustiveSmallDomainMatchesSpecification` | 字母表 {a,b} 上长度 0–3 的全部字符串（15 个）两两组合的三方合并穷举 | 对称性；单边未改时取另一边；不相交改动合并为两侧替换结果；重叠改动返回冲突（`null`）；有效合并用例 > 100 |
| `searchRangesAndExcerptObeyBoundsAndMatchTerms` | 1200 组随机文本与多词查询 | 命中区间有序有界且等于查询词（忽略大小写）；摘要不含换行、包含首个命中且长度 ≤ 182；空查询无区间、摘要为空 |
| `initialsPropertyForAsciiAndBoundaryCharacters` | 1000 组随机文本 + 汉字拼音边界字符 | 首字母只含小写字母/数字且长度不超过文本；纯 ASCII 结果等于过滤后的小写字母数字；边界汉字映射稳定 |
| `markdownOutputNeverContainsActiveContent` | 15 个恶意载荷 + 80 个随机组合载荷，随机暗色/字号 | 输出含 CSP（`default-src 'none'`、`script-src 'none'`、`img-src https:`）；无 `script/iframe/object/embed/style/form/svg/math/link/meta/base`；无事件属性、`style`、`srcdoc`；`href` 仅 http/https/mailto，`src` 仅 https |
| `markdownTaskCheckboxesStayReadOnlyAndCodeStaysLiteral` | 120 组随机任务项与代码块 | 任务复选框恰好一个、`disabled`、勾选状态与标记一致；`pre code` 原文逐字保留；`codeBlocks` 仅返回围栏代码块 |
| `backupRoundTripPreservesLoadedDocuments` | 80 组随机文档与分类 | 导出再解析保留名称、正文、标签、置顶与分类名；兼容旧版扁平 JSON；拒绝保留名称、错误版本、重复名称与非字符串标签 |
| `repositoryNameValidationRejectsReservedAndMalformedNames` | 合法样例 + 10 类非法样例 | 拒绝空/空白、`share_`/`folder_`/`fdoc_`/`hist_`/`__t2kv_settings` 保留前缀、NUL、斜杠、超过 512 字符 |
| `readLimitedReturnsExactBytesAndRejectsOversize` | 长度 0..65 全部字节数 | 不超过上限时逐字节一致，超过上限抛出 `IllegalArgumentException` |
| `apiNormalizeIsIdempotentAndRejectsUnsafeRoots` | 合法与非法根地址 | 规范化幂等、只允许无路径/查询/片段/用户信息的 HTTPS 根地址 |
| `apiSegmentRoundTripsAndRemovesDelimiters` | 1000 组含分隔符、中文与 emoji 的码点文本 | URL 编码不含 `+`、空格、`/`、`?`、`#`，解码后与原文一致 |
| `documentedCounterexampleToUnconditionalWrapInvolution` | 显式反例 | 记录嵌套定界符下 `wrap` 并非无条件对合（见下） |

## 已发现的真实缺陷与修复

1. **格式化命令吞掉正文行首空格**
   - 旧实现用 `Regex("^#{1,6}\\s+")`、`Regex("^...\\s+")` 清理标记，会把标记后正文的前导空白一并删除，导致“加标题/列表再取消”不能还原原文。
   - 修复：只移除标记自身的单个分隔符（`[ \t]`）；取消标题时精确 `drop(prefix.length)`。由 `listAndHeadingCommandsToggleWithoutChangingUnmarkedText` 固定。
2. **Markdown 快速路径绕过协议清洗**
   - 旧快速路径只检查自定义标记（`==`、`+++ `、颜色等），对普通文本直接跳过 Jsoup。但 commonmark `sanitizeUrls(true)` 仍会保留 `data:` 链接和 `http:` 图片，快速路径因此输出不安全内容。
   - 修复：只要渲染结果含 `<a` 或 `<img`，强制经过 Jsoup 白名单清洗；其余安全输入才走快速路径。由 `markdownOutputNeverContainsActiveContent` 固定。
3. **待同步操作与分类查询扫描整个账户**
   - `Repository` 多处用 `store.operations(account).find { ... }` / `store.folders(account).find { ... }` 在循环或事务内取单条记录；新增 `Database.operation(id)` 与 `folder(id)` 按主键查询（`RepositorySyncTest` 覆盖队列与冲突行为）。

## 已记录反例与适用边界

- **`Formatting.wrap` 不是无条件对合**：对嵌套外层定界符 `"****a****"`（选中内容 `**a**`）包裹 `**` 一次得到 `"**a**"`，再包裹一次得到 `"a"`，不能还原。单层包裹（随机测试覆盖的情形）是对合；嵌套层每次剥一层。该反例由 `documentedCounterexampleToUnconditionalWrapInvolution` 显式记录。
- **URL 编码对孤立 UTF-16 代理项有损**：`URLEncoder`/`URLDecoder` 会把孤立代理项替换为 `?`。属性测试改为按 Unicode 码点生成合法文本；合法的中文、emoji 等往返无损，孤立代理项属于输入侧约束而非实现缺陷。
- **`Repository.mutate` 的 no-op 不再触发入队**：当前实现用 `changed` 标志确保转换结果与原文档相同时不写入历史、不更新待同步操作、不调用 `enqueue()`。
- **Markdown 清洗只约束输出 DOM 与协议**：CSP 与 Jsoup 白名单阻止脚本、内联事件与不安全协议；WebView 仍禁用 JavaScript 并只加载本地 HTML，HTTPS 图片加载由应用白名单控制。

## 性能测量的诚实边界

曾用临时 JVM 基准（20 次平均，临时测试已删除）对比优化前后的纯逻辑开销，量级如下：

| 基准 | 优化前 | 优化后 |
|---|---|---|
| 普通 Markdown 渲染 | 68.9 ms | 37.3 ms |
| 富文本 Markdown 渲染 | 119.5 ms | 82.8 ms |
| 有序列表切换 | 20.1 ms | 1.9 ms |
| 三方合并 | 8.6 ms | 8.1 ms |
| 代码块提取 | 8.0 ms | 8.3 ms |
| 搜索命中区间 | 19.8 ms | 23.2 ms |

这些数字只用于说明去除了重复解析与正则重复编译的量级，测试环境为桌面 JVM，波动明显（搜索区间与代码块提取在噪声范围内，未宣称提升）。不把“端到端 100 倍”或“删除一半代码”作为目标或结论。编辑器预览卡顿的真正改善来自 `LaunchedEffect` 异步渲染、60ms 防抖与 `Dispatchers.Default`，需在真机上观察。

## JVM 单元测试无法覆盖的边界

- Room 数据库迁移（尤其是讲稿版本到当前 schema）、真实磁盘 I/O 与事务隔离由 Robolectric/内存数据库测试部分覆盖，尚未在设备上验证升级安装。
- Android Keystore 凭据存取、BiometricPrompt/口令输入、KeyStore 在锁屏与备份恢复后的行为。
- WebView 实际渲染、图片加载白名单、链接跳转拦截与 `loadDataWithBaseURL` 行为。
- IME 组合输入、外部键盘快捷键、触控选区、TalkBack、旋转与窗口尺寸变化、手势导航避让。
- 真实服务端登录、上传/下载、冲突合并、分享链接与“删除本地草稿/放弃待同步”等确认流程。
- 启动耗时、帧率、内存占用与长文档滚动性能。
