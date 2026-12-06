#!/usr/bin/env node
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const backendOnly = args.includes('--backend-only');
const frontendOnly = args.includes('--frontend-only');

// 构建后端 Worker
async function buildBackend() {
  console.log('📦 Building backend...');
  
  try {
    await build({
      entryPoints: ['src/backend/entry.js'],
      bundle: true,
      format: 'esm',
      target: 'es2022',
      platform: 'browser',
      outfile: 'dist/worker.js',
      minify: true,
      sourcemap: false,
      external: [],
      define: {
        'process.env.NODE_ENV': '"production"'
      },
      logLevel: 'info'
    });
    
    console.log('✅ Backend built successfully → dist/worker.js');
  } catch (err) {
    console.error('❌ Backend build failed:', err);
    process.exit(1);
  }
}

// 构建前端资源
async function buildFrontend() {
  console.log('📦 Building frontend...');
  
  try {
    // 构建前端 JS
    await build({
      entryPoints: ['src/frontend/admin.js'],
      bundle: true,
      format: 'esm',
      target: 'es2020',
      platform: 'browser',
      outfile: 'dist/admin.js',
      minify: true,
      sourcemap: false,
      logLevel: 'info'
    });
    
    console.log('✅ Frontend JS built → dist/admin.js');
    
    // 复制并压缩 CSS
    const css = readFileSync('src/frontend/admin.css', 'utf8');
    const minifiedCSS = css
      .replace(/\/\*[\s\S]*?\*\//g, '')  // 移除注释
      .replace(/\s+/g, ' ')               // 压缩空白
      .replace(/\s*([{}:;,])\s*/g, '$1') // 移除符号周围空白
      .trim();
    
    writeFileSync('dist/admin.css', minifiedCSS);
    console.log('✅ Frontend CSS built → dist/admin.css');
    
    // 复制 HTML (使用压缩版本)
    const html = readFileSync('src/frontend/admin.html', 'utf8');
    const minifiedHTML = html
      .replace(/<!--[\s\S]*?-->/g, '')    // 移除注释
      .replace(/\s+/g, ' ')                // 压缩空白
      .replace(/>\s+</g, '><')             // 移除标签间空白
      .trim();
    
    writeFileSync('dist/admin.html', minifiedHTML);
    console.log('✅ Frontend HTML built → dist/admin.html');
    
  } catch (err) {
    console.error('❌ Frontend build failed:', err);
    process.exit(1);
  }
}

// 主构建流程
async function main() {
  console.log('🚀 TEXT2KV Pro Build Tool\n');
  
  if (frontendOnly) {
    await buildFrontend();
  } else if (backendOnly) {
    await buildBackend();
  } else {
    await buildBackend();
    await buildFrontend();
  }
  
  console.log('\n✨ Build complete!');
  console.log('\nNext steps:');
  console.log('  1. Upload frontend assets to KV: npm run upload-assets');
  console.log('  2. Deploy to Cloudflare: npm run deploy');
  console.log('  3. Or run locally: npm run dev');
}

main().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
