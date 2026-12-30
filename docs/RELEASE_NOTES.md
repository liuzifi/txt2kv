# v1.0.7

- 新增 shadcn 风格语义色令牌主题（`Theme.kt`）：亮/暗两套语义色、形状与排版令牌，应用根主题切换至 `Text2KvTheme`。
- Markdown 渲染预编译正则并合并为单次解析（同时产出 HTML 与代码块）；编辑器预览改为 `LaunchedEffect` 异步渲染，60ms 防抖并在 `Dispatchers.Default` 执行，避免输入阻塞主线程。
- 修复 Markdown 快速路径安全回归：包含链接或图片的输入一律经过 Jsoup 白名单清洗，阻断 `data:` 链接与 `http:` 图片。
- 修复格式化命令切换吞掉正文行首空格的问题：标题/列表/任务/引用命令只移除标记自身的单个分隔符，未标记文本二次切换可还原。
- 仓库与队列按 id 查询分类与待同步操作，替代账户级全量列表扫描；搜索词空白拆分正则预编译。
- 新增 15 项确定性属性/小域穷举/反例单元测试（`InvariantPropertyTest`）与不变量说明文档 `docs/INVARIANTS.md`。

版本 1.0.7 / versionCode 8，沿用既有正式签名。实际构建、CI 与公开下载验证见 VERIFICATION.md。未新增真机或模拟器验收；键盘、触屏、返回、TalkBack、旋转及升级安装仍需设备验证。未修改生产 Worker 与服务端接口。
