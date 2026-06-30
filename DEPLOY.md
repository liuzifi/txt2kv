# Cloudflare GitHub 集成部署指南

通过 Cloudflare Dashboard 连接 GitHub 仓库实现一键部署的完整教程。

## 📋 目录

- [准备工作](#准备工作)
- [步骤 1：推送代码到 GitHub](#步骤-1推送代码到-github)
- [步骤 2：创建 KV Namespace](#步骤-2创建-kv-namespace)
- [步骤 3：连接 GitHub 仓库](#步骤-3连接-github-仓库)
- [步骤 4：配置环境变量](#步骤-4配置环境变量)
- [步骤 5：手动触发部署](#步骤-5手动触发部署)
- [常见问题](#常见问题)

## 准备工作

### 需要准备的账号

1. **GitHub 账号** - 用于托管代码
2. **Cloudflare 账号** - 用于部署 Worker
   - 注册地址：https://dash.cloudflare.com/sign-up

### 需要的信息

- 访问令牌（TOKEN）- 用于登录系统，建议使用强密码
- KV Namespace ID - Cloudflare 会自动生成

## 步骤 1：推送代码到 GitHub

### 1.1 初始化 Git 仓库

```bash
# 在项目目录中初始化 Git
cd c:/Users/Administrator/Desktop/txt/mypad
git init

# 添加所有文件
git add .

# 创建首次提交
git commit -m "Initial commit: TEXT2KV Pro modular version"
```

### 1.2 创建 GitHub 仓库

1. 访问 https://github.com/new
2. 仓库名称：`text2kv-pro` (或您喜欢的名称)
3. 可见性：选择 **Private**（私有）或 **Public**（公开）
4. **不要**勾选 "Initialize with README"
5. 点击 "Create repository"

### 1.3 推送到 GitHub

```bash
# 添加远程仓库（替换为您的 GitHub 用户名）
git remote add origin https://github.com/YOUR_USERNAME/text2kv-pro.git

# 推送代码
git branch -M main
git push -u origin main
```

## 步骤 2：创建 KV Namespace

### 方法 A：通过 Cloudflare Dashboard（推荐）

1. 登录 Cloudflare Dashboard：https://dash.cloudflare.com
2. 左侧菜单选择 **Workers & Pages**
3. 点击 **KV** 标签页
4. 点击 **Create namespace** 按钮
5. Namespace 名称填写：`text2kv_kv`
6. 点击 **Add**
7. **复制生成的 Namespace ID**（类似：`abc123def456...`）

### 方法 B：通过 Wrangler CLI

如果您已安装 wrangler：

```bash
# 安装 wrangler（如果还没有）
npm install -g wrangler

# 登录 Cloudflare
wrangler login

# 创建 KV namespace
wrangler kv:namespace create "KV"

# 记录返回的 id
```

### 2.2 （可选）创建 ASSETS Namespace

如果需要将前端资源存储在独立的 KV namespace：

```bash
# 通过 Dashboard 创建，名称填：text2kv_assets
# 或通过 CLI：
wrangler kv:namespace create "ASSETS"
```

## 步骤 3：连接 GitHub 仓库

### 3.1 创建 Worker 并连接 Git

1. 在 Cloudflare Dashboard 中，进入 **Workers & Pages**
2. 点击 **Create application** 按钮
3. 选择 **Workers** 标签页
4. 选择 **Connect to Git**

### 3.2 授权 GitHub

1. 点击 **Connect GitHub** 按钮
2. Cloudflare 会跳转到 GitHub 授权页面
3. 选择要授权的仓库：
   - 选择 **Only select repositories**
   - 选择您刚才创建的 `text2kv-pro` 仓库
4. 点击 **Install & Authorize**

### 3.3 选择仓库和分支

1. 在仓库列表中选择 `text2kv-pro`
2. 点击 **Begin setup**
3. 配置构建设置：
   - **Project name**: `text2kv-pro`（或自定义名称）
   - **Production branch**: `main`
   - **Build command**: `node build-simple.mjs`
   - **Build output directory**: `dist`
   - **Root directory**: `/` (留空或填 `/`)

### 3.4 绑定 KV Namespace

1. 在同一页面向下滚动，找到 **KV namespace bindings** 部分
2. 点击 **Add binding**
3. 填写：
   - **Variable name**: `KV`
   - **KV namespace**: 选择之前创建的 `text2kv_kv`
4. （可选）如果创建了 ASSETS namespace：
   - 再次点击 **Add binding**
   - **Variable name**: `ASSETS`
   - **KV namespace**: 选择 `text2kv_assets`

### 3.5 保存并部署

1. 点击 **Save and Deploy** 按钮
2. Cloudflare 会自动：
   - 克隆您的 GitHub 仓库
   - 运行构建命令 `node build-simple.mjs`
   - 部署 `dist/worker.js` 到 Cloudflare Workers
3. 等待几秒钟，部署完成后会显示 Worker URL

## 步骤 4：配置环境变量

### 4.1 添加 TOKEN（必需）

1. 部署完成后，在 Worker 页面找到 **Settings** 标签
2. 点击 **Variables and Secrets** 部分
3. 点击 **Add variable** 按钮
4. 添加以下变量：
   - **Variable name**: `TOKEN`
   - **Type**: 选择 **Secret**（加密存储）
   - **Value**: 输入您的访问令牌（建议使用强密码）
5. 点击 **Save**

### 4.2 添加其他变量（可选）

可以添加以下可选变量：

| 变量名 | 类型 | 默认值 | 说明 |
|--------|------|--------|------|
| `MAX_AGE` | Text | `604800` | Cookie 有效期（秒），默认 7 天 |

## 步骤 5：手动触发部署

### 5.1 自动部署

每次您向 GitHub 仓库的 `main` 分支推送代码时，Cloudflare 会自动：
1. 检测到代码变更
2. 运行构建命令
3. 重新部署 Worker

### 5.2 手动触发部署

如果需要手动重新部署：

1. 进入 Worker 页面
2. 点击 **Deployments** 标签
3. 点击 **Create deployment** 按钮
4. 选择要部署的分支和 commit
5. 点击 **Deploy**

### 5.3 查看部署日志

1. 在 **Deployments** 标签页可以查看：
   - 构建日志
   - 部署历史
   - 构建失败原因
2. 点击具体的部署记录查看详细日志

## 步骤 6：访问和测试

### 6.1 获取 Worker URL

部署完成后，Cloudflare 会分配一个 URL，格式为：
```
https://text2kv-pro.YOUR_SUBDOMAIN.workers.dev
```

### 6.2 首次登录

1. 访问 Worker URL
2. 输入您在环境变量中设置的 TOKEN
3. 点击登录

### 6.3 测试功能

- ✅ 创建新文档
- ✅ 编辑保存文档
- ✅ 搜索功能（含拼音）
- ✅ 分享链接
- ✅ 历史版本
- ✅ 标签管理

## 常见问题

### Q1: 构建失败，提示找不到文件

**解决方案：**
1. 检查 [`wrangler.toml`](wrangler.toml:1) 中的 `main` 路径是否正确
2. 确认 `build-simple.mjs` 存在于仓库根目录
3. 查看构建日志中的具体错误信息

### Q2: 部署成功但无法访问

**可能原因：**
1. KV namespace 未正确绑定
2. TOKEN 环境变量未设置

**解决方案：**
1. 检查 Settings > Variables 确认 TOKEN 已设置
2. 检查 Settings > Bindings 确认 KV namespace 已绑定
3. 变量名必须是 `KV`（大写）

### Q3: 登录后显示 "KV Namespace not bound"

**解决方案：**
1. 确认已创建 KV namespace
2. 确认已在 Worker Settings > Bindings 中绑定
3. Variable name 必须填写 `KV`

### Q4: 如何更新 wrangler.toml 配置

更新步骤：
1. 在本地修改 [`wrangler.toml`](wrangler.toml:1)
2. 提交并推送到 GitHub：
   ```bash
   git add wrangler.toml
   git commit -m "Update wrangler.toml"
   git push
   ```
3. Cloudflare 会自动检测变更并重新部署

### Q5: 如何绑定自定义域名

1. 在 Cloudflare Dashboard 中，进入您的 Worker
2. 点击 **Triggers** 标签
3. 点击 **Add Custom Domain**
4. 输入您的域名（需要在 Cloudflare 管理 DNS）
5. 点击 **Add Custom Domain**

### Q6: 构建命令可以自定义吗？

可以。如果您想使用完整的 esbuild 构建：

1. 在 GitHub 仓库中添加 `.nvmrc` 文件：
   ```
   20
   ```

2. 修改 [`wrangler.toml`](wrangler.toml:1) 中的构建命令：
   ```toml
   [build]
   command = "npm install && npm run build"
   ```

3. 推送到 GitHub 触发重新部署

### Q7: 如何回滚到之前的版本

1. 进入 Worker 页面 > **Deployments** 标签
2. 找到要回滚的历史部署
3. 点击该部署右侧的 **...** 菜单
4. 选择 **Rollback to this deployment**

### Q8: GitHub 和 Cloudflare 断开连接了怎么办

重新连接步骤：
1. 删除当前 Worker（可选）
2. 重新执行"步骤 3：连接 GitHub 仓库"
3. 重新配置环境变量和 KV bindings

## 🎯 后续维护

### 代码更新流程

```bash
# 1. 修改代码
# 2. 测试构建
node build-simple.mjs

# 3. 提交更改
git add .
git commit -m "描述您的更改"

# 4. 推送到 GitHub
git push

# 5. Cloudflare 自动部署（约 1-2 分钟）
```

### 监控和日志

1. **实时日志**：Workers & Pages > 您的 Worker > Logs
2. **分析数据**：Workers & Pages > 您的 Worker > Analytics
3. **错误跟踪**：查看 Logs 中的 Exception 日志

## 📚 相关资源

- Cloudflare Workers 文档：https://developers.cloudflare.com/workers/
- Cloudflare KV 文档：https://developers.cloudflare.com/kv/
- Wrangler CLI 文档：https://developers.cloudflare.com/workers/wrangler/
- 项目 README：[`README.md`](README.md:1)
- 架构检查清单：[`CHECKLIST.md`](CHECKLIST.md:1)

## 🤝 获取帮助

如果遇到问题：
1. 查看构建日志找到具体错误信息
2. 检查 KV namespace 和环境变量配置
3. 参考本文档的"常见问题"部分
4. 查看 Cloudflare Workers 官方文档

---

**TEXT2KV Pro** - 通过 GitHub 一键部署到 Cloudflare Workers 🚀
