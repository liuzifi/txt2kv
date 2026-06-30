#!/usr/bin/env node
// 简化构建脚本 - 不依赖 esbuild，直接合并文件
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

console.log('🚀 TEXT2KV Pro 简化构建工具\n');

// 创建 dist 目录
if (!existsSync('dist')) {
  mkdirSync('dist');
}

// 后端模块顺序
const backendModules = [
  'src/backend/constants.js',
  'src/backend/utils.js',
  'src/backend/auth.js',
  'src/backend/doc-api.js',
  'src/backend/share-api.js',
  'src/backend/folder-api.js',
  'src/backend/xapi.js',
  'src/backend/api-router.js',
  'src/backend/raw-doc.js',
  'src/backend/login-html.js',
  'src/backend/static-assets.js',
  'src/backend/entry.js'
];

// 前端模块顺序
const frontendModules = [
  'src/frontend/state.js',
  'src/frontend/utils.js',
  'src/frontend/search.js',
  'src/frontend/list.js',
  'src/frontend/doc-actions.js',
  'src/frontend/editor.js',
  'src/frontend/settings.js',
  'src/frontend/tags.js',
  'src/frontend/shares-ui.js',
  'src/frontend/history-ui.js',
  'src/frontend/find-bar.js',
  'src/frontend/admin.js'
];

console.log('📦 构建后端 Worker...');

// 合并后端模块
let backendCode = '// TEXT2KV Pro - Backend Worker (Built)\n\n';

for (const modulePath of backendModules) {
  const code = readFileSync(modulePath, 'utf8');
  // 移除 import/export 语句，保留实际代码
  const cleaned = code
    .replace(/^import\s+.*?from\s+['"].*?['"];?\s*$/gm, '')
    .replace(/^export\s+/gm, '')
    .trim();
  
  backendCode += `\n// ===== ${modulePath} =====\n${cleaned}\n`;
}

writeFileSync('dist/worker.js', backendCode);
console.log('✅ Backend built → dist/worker.js');

console.log('\n📦 构建前端资源...');

// 合并前端 JS
let frontendCode = '// TEXT2KV Pro - Frontend (Built)\n\n';
frontendCode += '(function() {\n"use strict";\n\n';

for (const modulePath of frontendModules) {
  const code = readFileSync(modulePath, 'utf8');
  const cleaned = code
    .replace(/^import\s+.*?from\s+['"].*?['"];?\s*$/gm, '')
    .replace(/^export\s+/gm, '')
    .trim();
  
  frontendCode += `\n// ===== ${modulePath} =====\n${cleaned}\n`;
}

frontendCode += '\n})();\n';
writeFileSync('dist/admin.js', frontendCode);
console.log('✅ Frontend JS built → dist/admin.js');

// 复制 CSS
const css = readFileSync('src/frontend/admin.css', 'utf8');
writeFileSync('dist/admin.css', css);
console.log('✅ Frontend CSS copied → dist/admin.css');

// 复制 HTML
const html = readFileSync('src/frontend/admin.html', 'utf8');
writeFileSync('dist/admin.html', html);
console.log('✅ Frontend HTML copied → dist/admin.html');

console.log('\n✨ 构建完成！');
console.log('\n📋 下一步:');
console.log('  1. 检查 dist/ 目录');
console.log('  2. 根据实际情况调整 wrangler.toml');
console.log('  3. 使用 wrangler 部署');
console.log('\n⚠️  注意: 此为简化构建，未进行代码压缩和优化');
console.log('   生产环境建议使用完整的 esbuild 构建流程');
