// TEXT2KV Pro v17.0 — Static asset serving module
// Serves frontend files from KV namespace (ASSETS) or embedded fallback

// Content-Type map for static assets
const CT_MAP = {
  css: 'text/css; charset=utf-8',
  js: 'application/javascript; charset=utf-8',
  html: 'text/html; charset=utf-8',
  json: 'application/json; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
};

// Embedded fallback assets (will be populated by build script)
let EMBEDDED_CSS = '';
let EMBEDDED_JS = '';
let EMBEDDED_HTML = '';

/**
 * Initialize embedded assets from build output.
 * Called once at Worker startup.
 */
export function initEmbeddedAssets(css, js, html) {
  EMBEDDED_CSS = css;
  EMBEDDED_JS = js;
  EMBEDDED_HTML = html;
}

/**
 * Get the admin HTML page.
 * Uses embedded HTML with references to /static/ assets.
 */
export function getAdminHTML() {
  return EMBEDDED_HTML || ADMIN_HTML_FALLBACK;
}

/**
 * Serve a static asset.
 * First tries ASSETS KV namespace, then falls back to embedded content.
 */
export async function serveStatic(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/static\/+/, ''); // strip /static/ prefix
  const ext = path.split('.').pop().toLowerCase();
  const ct = CT_MAP[ext] || 'application/octet-stream';

  // Try ASSETS KV namespace first
  if (env.ASSETS) {
    const content = await env.ASSETS.get(path, { type: 'arrayBuffer' });
    if (content) {
      return new Response(content, {
        headers: {
          'Content-Type': ct,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
  }

  // Fallback: serve embedded assets
  if (path === 'admin.css' && EMBEDDED_CSS) {
    return new Response(EMBEDDED_CSS, {
      headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  }
  if (path === 'admin.js' && EMBEDDED_JS) {
    return new Response(EMBEDDED_JS, {
      headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' },
    });
  }
  if ((path === 'admin.html' || path === '') && EMBEDDED_HTML) {
    return new Response(EMBEDDED_HTML, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  return new Response('Not Found', { status: 404 });
}

// Fallback HTML — minimal version without embedded assets
const ADMIN_HTML_FALLBACK = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <title>TEXT2KV</title>
  <link rel="icon" href="https://tg.122238.xyz/1774094124136.png">
  <link rel="stylesheet" href="/static/admin.css">
  <script src="https://cdn.jsdelivr.net/npm/linkifyjs@4/dist/linkify.min.js"><\/script>
  <script src="https://cdn.jsdelivr.net/npm/linkify-html@4/dist/linkify-html.min.js"><\/script>
</head>
<body>
  <aside id="aside">
    <div class="tools">
      <div class="tool-row">
        <button class="btn bp" id="btnNew" title="新建文档" style="flex:1;gap:6px">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>新建</button>
        <button class="btn bs ibt" id="btnNewFolder" title="新建文件夹">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg></button>
        <button class="btn bs ibt" id="btnShares" title="分享管理">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg></button>
        <button class="btn bs ibt" id="btnSettings" title="设置">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
      </div>
      <div id="sPanel"></div>
      <div style="position:relative">
        <div class="search-box">
          <input type="text" id="si" class="si" placeholder="搜索文档名/摘要/拼音..." autocomplete="off">
          <button type="button" id="sc" class="sc">\u00d7</button>
        </div>
        <div class="rdrop" id="rdrop"></div>
      </div>
      <div id="searchStatus"></div>
    </div>
    <div id="list"></div>
  </aside>
  <main id="main">
    <header>
      <div style="display:flex;align-items:center;gap:12px">
        <button id="mbtn" class="btn bs">\u2630</button>
        <b id="curTitle">TEXT2KV</b>
      </div>
      <div id="controls" style="display:none;gap:8px">
        <button class="btn bs" id="findOpenBtn" title="查找替换">\ud83d\udd0e 查找</button>
        <button class="btn bs" id="pvBtn">\ud83d\udd17 预览链接</button>
        <button class="btn bp" id="btnSave">保存</button>
        <button class="btn bs" id="btnRename">重命名</button>
      </div>
    </header>
    <div class="welcome" id="welcome"><h3>欢迎使用 TEXT2KV</h3><p>点击左侧文档或新建一个</p></div>
    <div class="ew" id="ew">
      <div id="findBar"><div>
        <input type="text" id="findInput" placeholder="查找\u2026" style="flex:1;min-width:80px;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;font-size:13px;outline:none" autocomplete="off">
        <input type="text" id="replaceInput" placeholder="替换为\u2026" style="width:100px;padding:5px 8px;border:1px solid var(--bd);border-radius:6px;font-size:13px;outline:none" autocomplete="off">
        <button class="btn bs ibt" id="findPrev" title="上一个">\u25b2</button>
        <button class="btn bs ibt" id="findNext" title="下一个">\u25bc</button>
        <button class="btn bs ibt" id="findReplace" title="替换">替换</button>
        <button class="btn bs ibt" id="findReplaceAll" title="全部替换">全部</button>
        <span id="findStatus" style="font-size:12px;color:#888;min-width:60px"></span>
        <button class="btn bs ibt" id="findClose" title="关闭 (Esc)" style="margin-left:auto">\u00d7</button>
      </div></div>
      <div class="editor-shell" id="editorShell"><div class="line-nums" id="lineNums">1</div><textarea id="editor" placeholder="在这里输入内容..."></textarea></div>
      <div id="preview"></div>
    </div>
  </main>
  <div class="menu" id="docMenu">
    <div class="mi" data-action="view">查看原文</div>
    <div class="mi" data-action="viewShare">查看分享</div>
    <div class="msep"></div>
    <div class="mi" data-action="pin">置顶 / 取消置顶</div>
    <div class="mi" data-action="copy">获取分享链接</div>
    <div class="mi" data-action="shareCustom">自定义分享（新建）</div>
    <div class="msep"></div>
    <div class="mi" data-action="editTags">\ud83c\udff7\ufe0f 编辑标签</div>
    <div class="mi" data-action="moveToFolder">移入文件夹</div>
    <div class="mi" data-action="removeFromFolder">移出文件夹</div>
    <div class="msep"></div>
    <div class="mi" data-action="rename">重命名</div>
    <div class="mi" data-action="history">\ud83d\udd50 历史版本</div>
    <div class="mi" data-action="download">下载文件</div>
    <div class="mi red" data-action="delete">彻底删除</div>
  </div>
  <div class="menu" id="shareMenu">
    <div class="mi" data-saction="openShare">打开分享链接</div>
    <div class="mi" data-saction="openDoc">打开原文</div>
    <div class="msep"></div>
    <div class="mi" data-saction="copy">复制分享链接</div>
    <div class="mi" data-saction="copyDirect">复制原文直链</div>
    <div class="mi" data-saction="qr">二维码</div>
    <div class="mi red" data-saction="delete">注销分享</div>
  </div>
  <div id="toast"></div>
  <div class="modal" id="sharesModal"><div class="mc"><div class="mh"><span>\ud83d\udd17 分享管理</span><span class="mclose" data-close="sharesModal">\u00d7</span></div><div class="mb" id="sharesList"></div><div class="share-pager" id="sharesPager"></div></div></div>
  <div class="modal" id="qrModal" style="z-index:6000"><div class="mc" style="max-width:320px"><div class="mh"><span>\ud83d\udcf1 二维码</span><span class="mclose" data-close="qrModal">\u00d7</span></div><div class="qrc" id="qrc"></div></div></div>
  <div class="modal" id="mvModal"><div class="mc"><div class="mh"><span>\ud83d\udcc1 移入文件夹</span><span class="mclose" data-close="mvModal">\u00d7</span></div><div class="mb" id="mvList"></div></div></div>
  <div class="modal" id="dsModal"><div class="mc" style="max-width:620px"><div class="mh"><span id="dsTitle">分享信息</span><span class="mclose" data-close="dsModal">\u00d7</span></div><div class="mb" id="dsBody"></div></div></div>
  <div class="modal" id="tagsModal"><div class="mc" style="max-width:440px"><div class="mh"><span>\ud83c\udff7\ufe0f 编辑标签</span><span class="mclose" data-close="tagsModal">\u00d7</span></div><div class="mb" style="padding:20px"><div id="tagsExisting" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px"></div><div style="display:flex;gap:8px;margin-bottom:12px"><input id="tagsInput" type="text" placeholder="输入新标签，回车添加" style="flex:1;padding:8px 10px;border:1px solid var(--bd);border-radius:8px;font-size:13px;outline:none"><button id="tagsAddBtn" class="btn bp" style="flex-shrink:0">添加</button></div><div id="tagsCurrent" style="display:flex;flex-wrap:wrap;gap:6px;min-height:32px;margin-bottom:16px;padding:8px;background:#f8f9fa;border-radius:8px;border:1px solid var(--bd)"></div><div style="display:flex;justify-content:flex-end;gap:8px"><button id="tagsCancelBtn" class="btn bs">取消</button><button id="tagsSaveBtn" class="btn bp">保存</button></div></div></div></div>
  <div class="modal" id="tagMgrModal"><div class="mc"><div class="mh"><span>\ud83c\udff7\ufe0f 标签管理</span><span class="mclose" data-close="tagMgrModal">\u00d7</span></div><div class="tm-toolbar"><div class="tm-info" id="tagMgrInfo"></div><button class="tm-btn" id="tagMgrRefresh">刷新</button></div><div class="mb" id="tagMgrBody"></div></div></div>
  <div class="modal" id="histModal"><div class="mc" id="histMc"><div class="mh"><span id="histTitle">\ud83d\udd50 历史版本</span><span class="mclose" data-close="histModal">\u00d7</span></div><div class="mb" id="histBody"></div></div></div>
  <script src="/static/admin.js"><\/script>
</body>
</html>`;
