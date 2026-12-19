/**
 * The shell of the few plain web pages the API serves outside /api/v1
 * (emailed links, privacy policy, terms, account deletion). Navy and electric
 * blue, readable on a phone, no external assets. A branded website can
 * replace them later by pointing the links elsewhere.
 */
export const APP_NAME = 'Waylo';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function publicPage(opts: { title: string; body: string; script?: string; wide?: boolean }): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${esc(opts.title)} · ${APP_NAME}</title>
<style>
:root{color-scheme:dark}
body{margin:0;background:#0B1530;color:#F4F6FB;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.6}
main{box-sizing:border-box;width:min(${opts.wide ? 760 : 440}px,100%);margin:0 auto;padding:32px 16px 56px}
.card{background:#111D3B;border-radius:20px;padding:24px}
.brand{color:#5C9BFF;font-weight:700;letter-spacing:.02em;margin:0 0 18px}
h1{font-size:26px;line-height:1.25;margin:0 0 8px}h2{font-size:18px;margin:28px 0 6px}
p,li{color:#C3CBDA}a{color:#5C9BFF}ul{padding-left:20px}.muted{color:#8B95AA;font-size:14px}
input{width:100%;box-sizing:border-box;padding:14px;border-radius:12px;border:1px solid #2A3756;background:#0B1530;color:#fff;font-size:16px;margin:6px 0}
button{width:100%;padding:14px;border:0;border-radius:12px;background:#2F7BFF;color:#fff;font-weight:700;font-size:16px;margin-top:10px;cursor:pointer}
button.danger{background:#E5484D}button:disabled{opacity:.6}
.ok{color:#4ADE80}.err{color:#FF6B6B}
</style></head><body><main><p class="brand">${APP_NAME}</p><div class="card"><h1>${esc(opts.title)}</h1>${opts.body}<p id="msg" role="status"></p></div></main>
${opts.script ? `<script>${opts.script}</script>` : ''}</body></html>`;
}

export { esc as escapeHtml };
