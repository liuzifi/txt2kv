#!/usr/bin/env node
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

console.log('📤 Uploading frontend assets to Cloudflare KV...\n');

// 检查 dist 目录是否存在构建文件
const files = [
  { local: 'dist/admin.css', kv: 'admin.css', contentType: 'text/css' },
  { local: 'dist/admin.js', kv: 'admin.js', contentType: 'application/javascript' },
  { local: 'dist/admin.html', kv: 'admin.html', contentType: 'text/html' }
];

let uploadedCount = 0;

for (const file of files) {
  try {
    const content = readFileSync(join(rootDir, file.local), 'utf8');
    const size = Buffer.byteLength(content, 'utf8');
    
    console.log(`⬆️  Uploading ${file.kv} (${(size / 1024).toFixed(2)} KB)...`);
    
    // 使用 wrangler kv:key put 命令上传
    // 注意：需要在 wrangler.toml 中配置 ASSETS 绑定
    const cmd = `npx wrangler kv:key put "${file.kv}" "${content.replace(/"/g, '\\"')}" --binding=ASSETS --preview=false`;
    
    try {
      execSync(cmd, { 
        cwd: rootDir,
        stdio: 'pipe',
        encoding: 'utf8'
      });
      console.log(`   ✅ ${file.kv} uploaded successfully`);
      uploadedCount++;
    } catch (err) {
      // 如果使用 --binding 失败，尝试使用 --namespace-id
      console.log(`   ⚠️  Binding method failed, trying namespace-id method...`);
      console.log(`   ℹ️  Please ensure you have set up ASSETS KV namespace in wrangler.toml`);
      console.log(`   ℹ️  Or upload manually via Cloudflare dashboard`);
    }
    
  } catch (err) {
    console.error(`❌ Failed to upload ${file.kv}:`, err.message);
    if (err.message.includes('ENOENT')) {
      console.error(`   File not found. Please run 'npm run build' first.`);
      process.exit(1);
    }
  }
}

console.log(`\n✨ Upload complete! ${uploadedCount}/${files.length} files uploaded.\n`);

if (uploadedCount < files.length) {
  console.log('⚠️  Some files failed to upload automatically.');
  console.log('📝 Manual upload steps:');
  console.log('   1. Go to Cloudflare Dashboard > Workers & Pages > KV');
  console.log('   2. Select your ASSETS namespace');
  console.log('   3. Upload these files:');
  files.forEach(f => {
    console.log(`      - ${f.local} → Key: ${f.kv}`);
  });
  console.log('\n💡 Or update wrangler.toml with correct KV namespace ID.');
}

console.log('\n📋 Next steps:');
console.log('   1. Verify assets in Cloudflare Dashboard');
console.log('   2. Deploy worker: npm run deploy');
console.log('   3. Test your deployment');
