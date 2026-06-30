// TEXT2KV Pro v17.0 — Login page HTML (minimal, served by Worker)

export function loginHTML(hasError) {
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TEXT2KV</title>'
    + '<style>body{font-family:sans-serif;background:#f5f5f7;display:flex;height:100vh;align-items:center;justify-content:center;margin:0}'
    + '.card{background:#fff;padding:2.5rem;border-radius:16px;box-shadow:0 10px 30px rgba(0,0,0,.08);width:100%;max-width:320px;text-align:center}'
    + 'input{width:100%;box-sizing:border-box;padding:14px;margin:1.5rem 0;border:1px solid #ddd;border-radius:10px;font-size:16px;outline:none;transition:.2s}'
    + 'input:focus{border-color:#007aff}button{width:100%;padding:14px;background:#007aff;color:#fff;border:none;border-radius:10px;cursor:pointer;font-weight:600;font-size:16px}'
    + '.err{color:#ff3b30;font-size:13px;margin-top:12px}</style></head>'
    + '<body><div class="card"><h2>TEXT2KV</h2>'
    + '<form id="f"><input id="t" type="password" placeholder="AccessToken" autofocus>'
    + '<button type="submit">登入管理后台</button></form>'
    + (hasError ? '<p class="err">Token 校验失败</p>' : '')
    + '<script>document.getElementById("f").onsubmit=async e=>{e.preventDefault();'
    + 'const r=await fetch("/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:document.getElementById("t").value})});'
    + 'location.href=r.ok?"/":"/?error=1"}</script>'
    + '</div></body></html>';
}
