#!/usr/bin/env node
// 简化构建脚本 - 不依赖 esbuild，正确处理 ES 模块合并
// 将前端 CSS/JS/HTML 嵌入到 worker.js 中，实现单文件部署
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

console.log('🚀 TEXT2KV Pro Build Tool\n');

// 创建 dist 目录
if (!existsSync('dist')) {
  mkdirSync('dist');
}

// ==========================================
// 处理 ES 模块：移除 import，保留 export default，移除其他 export
// ==========================================
function processModule(filePath, keepExportDefault = false) {
  let code = readFileSync(filePath, 'utf8');
  const lines = code.split('\n');
  const outputLines = [];
  let inImport = false; // 跟踪多行 import 语句
  let inExportBlock = false; // 跟踪多行 export { ... } 块
  
  for (let line of lines) {
    const trimmed = line.trim();
    
    // 处理多行 import 语句的续行
    if (inImport) {
      // 检查 import 是否结束（包含 from '...' 或 } from '...'）
      if (/}\s*from\s+['"]/.test(trimmed) || /^from\s+['"]/.test(trimmed) || /;\s*$/.test(trimmed)) {
        inImport = false;
      }
      // 即使 import 结束也跳过此行
      continue;
    }
    
    // 处理多行 export { ... } 块的续行
    if (inExportBlock) {
      // 检查 export 块是否结束（包含 }; 或 }）
      if (/^}\s*;?\s*$/.test(trimmed)) {
        inExportBlock = false;
      }
      continue;
    }
    
    // 跳过所有 import 语句（单行和多行）
    if (/^import\s+/.test(trimmed)) {
      // 检查是否是多行 import（未以分号结束）
      if (!/;\s*$/.test(trimmed) && !/from\s+['"][^'"]+['"]\s*;?\s*$/.test(trimmed)) {
        inImport = true;
      }
      continue;
    }
    
    // 跳过独立的 } from '...' 行（多行 import 的结束行）
    if (/^\}\s*from\s+['"]/.test(trimmed)) {
      continue;
    }
    
    // 处理 export default
    if (/^export\s+default\s+/.test(trimmed)) {
      if (keepExportDefault) {
        outputLines.push(line);
      } else {
        line = line.replace(/^export\s+default\s+/, '');
        outputLines.push(line);
      }
      continue;
    }
    
    // 处理 export function / export async function
    if (/^export\s+(async\s+)?function\s+/.test(trimmed)) {
      line = line.replace(/^export\s+/, '');
      outputLines.push(line);
      continue;
    }
    
    // 处理 export const / export let / export var
    if (/^export\s+(const|let|var)\s+/.test(trimmed)) {
      line = line.replace(/^export\s+/, '');
      outputLines.push(line);
      continue;
    }
    
    // 处理 export class
    if (/^export\s+class\s+/.test(trimmed)) {
      line = line.replace(/^export\s+/, '');
      outputLines.push(line);
      continue;
    }
    
    // 跳过 export { ... } 重新导出（单行和多行）
    if (/^export\s*\{/.test(trimmed)) {
      // 单行 export { ... }; — 直接跳过
      if (/}\s*;?\s*$/.test(trimmed)) {
        continue;
      }
      // 多行 export { ... } — 进入 export block 模式
      inExportBlock = true;
      continue;
    }
    
    // 跳过 export * from '...'
    if (/^export\s+\*\s+from\s+/.test(trimmed)) {
      continue;
    }
    
    outputLines.push(line);
  }
  
  return outputLines.join('\n');
}

// ==========================================
// 1. 构建前端资源（先构建，因为需要嵌入到后端）
// ==========================================
console.log('📦 构建前端资源...');

// 前端模块按依赖顺序排列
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

// 前端代码用 IIFE 包裹
let frontendJS = '(function() {\n"use strict";\n\n';
for (const modulePath of frontendModules) {
  const moduleCode = processModule(modulePath, false);
  frontendJS += `\n// ===== ${modulePath} =====\n${moduleCode}\n`;
}
frontendJS += '\n})();\n';
writeFileSync('dist/admin.js', frontendJS);
console.log('✅ Frontend JS built → dist/admin.js');

// 读取 CSS
const css = readFileSync('src/frontend/admin.css', 'utf8');
writeFileSync('dist/admin.css', css);
console.log('✅ Frontend CSS copied → dist/admin.css');

// 读取 HTML
const html = readFileSync('src/frontend/admin.html', 'utf8');
writeFileSync('dist/admin.html', html);
console.log('✅ Frontend HTML copied → dist/admin.html');

// ==========================================
// 2. 构建后端 Worker（嵌入前端资源）
// ==========================================
console.log('\n📦 构建后端 Worker...');

// 后端模块按依赖顺序排列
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

let backendCode = '// TEXT2KV Pro - Backend Worker (Built)\n\n';

for (const modulePath of backendModules) {
  const isEntry = modulePath === 'src/backend/entry.js';
  const moduleCode = processModule(modulePath, isEntry);
  backendCode += `\n// ===== ${modulePath} =====\n${moduleCode}\n`;
}

// ==========================================
// 3. 嵌入前端资源到 worker.js
// ==========================================
console.log('\n📦 嵌入前端资源到 Worker...');

// 将 CSS/JS/HTML 转义为安全的 JS 字符串
function escapeForJS(str) {
  return str
    .replace(/\\/g, '\\\\')    // 转义反斜杠
    .replace(/`/g, '\\`')     // 转义反引号
    .replace(/\$/g, '\\$')    // 转义 $ 符号（模板字面量）
    .replace(/<\/script/gi, '<\\/script'); // 防止 </script> 提前关闭
}

const embeddedCSS = escapeForJS(css);
const embeddedJS = escapeForJS(frontendJS);
const embeddedHTML = escapeForJS(html);

// 在 worker.js 末尾添加初始化调用
backendCode += `
// ===== 嵌入的前端资源 =====
initEmbeddedAssets(
  \`${embeddedCSS}\`,
  \`${embeddedJS}\`,
  \`${embeddedHTML}\`
);
`;

writeFileSync('dist/worker.js', backendCode);
console.log('✅ Backend built → dist/worker.js (with embedded assets)');

// 输出文件大小统计
const workerSize = Buffer.byteLength(backendCode, 'utf8');
const jsSize = Buffer.byteLength(frontendJS, 'utf8');
const cssSize = Buffer.byteLength(css, 'utf8');
const htmlSize = Buffer.byteLength(html, 'utf8');

console.log('\n📊 文件大小统计:');
console.log(`   worker.js: ${(workerSize / 1024).toFixed(1)} KB (含嵌入资源)`);
console.log(`   admin.js:  ${(jsSize / 1024).toFixed(1)} KB`);
console.log(`   admin.css: ${(cssSize / 1024).toFixed(1)} KB`);
console.log(`   admin.html: ${(htmlSize / 1024).toFixed(1)} KB`);

console.log('\n✨ 构建完成！');
console.log('\n📋 部署说明:');
console.log('   - worker.js 已包含所有前端资源，无需额外上传');
console.log('   - 如需 CDN 缓存优化，可将 admin.css/js 上传到 ASSETS KV');
console.log('   - 推送到 GitHub 后 Cloudflare 会自动部署');
