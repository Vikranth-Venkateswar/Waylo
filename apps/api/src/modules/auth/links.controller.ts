import { Controller, Get, Header, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';

/**
 * Minimal web pages behind the links we email. They never act on a GET
 * (mail scanners follow links): the page POSTs the token back to the API.
 * A branded website can replace these later by pointing the links elsewhere.
 */
const page = (title: string, body: string, script: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${title} · Waylo</title>
<style>body{margin:0;background:#0A0C10;color:#F4F6FA;font-family:system-ui,-apple-system,sans-serif;display:grid;place-items:center;min-height:100vh}
main{width:min(420px,90vw);padding:28px;background:#14171D;border-radius:20px}h1{font-size:22px;margin:0 0 8px}p{color:#A4ACB9;line-height:1.5}
input{width:100%;box-sizing:border-box;padding:14px;border-radius:12px;border:1px solid #2A2F3A;background:#0A0C10;color:#fff;font-size:16px;margin:8px 0}
button{width:100%;padding:14px;border:0;border-radius:12px;background:#C6F432;color:#0A0C10;font-weight:700;font-size:16px;margin-top:8px;cursor:pointer}
.ok{color:#C6F432}.err{color:#FF6B6B}</style></head><body><main><h1>${title}</h1>${body}<p id="msg" role="status"></p></main>
<script>${script}</script></body></html>`;

const common = `const token=new URLSearchParams(location.search).get('token')||'';const msg=document.getElementById('msg');
function show(t,ok){msg.textContent=t;msg.className=ok?'ok':'err'}
async function post(path,body){const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return r.json().catch(()=>({}))}`;

@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller()
export class LinksController {
  @Get('verify-email')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'no-store')
  verifyEmail(@Query('token') _token?: string): string {
    return page(
      'Confirm your email',
      '<p>Tap the button to confirm this email address for your Waylo account.</p><button id="go">Confirm email</button>',
      `${common}document.getElementById('go').onclick=async()=>{const r=await post('/api/v1/auth/verify-email',{token});
show(r.verified?'Email confirmed. You can return to the app.':'This link is invalid or has expired. Ask for a new one in the app.',!!r.verified)}`,
    );
  }

  @Get('reset-password')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'no-store')
  resetPassword(@Query('token') _token?: string): string {
    return page(
      'Choose a new password',
      '<p>At least 8 characters, with a letter and a number.</p><input id="pw" type="password" autocomplete="new-password" placeholder="New password"><button id="go">Save password</button>',
      `${common}document.getElementById('go').onclick=async()=>{const password=document.getElementById('pw').value;
const r=await post('/api/v1/auth/reset-password',{token,password});
if(r.reset)show('Password changed. Sign in again in the app.',true);else show(Array.isArray(r.message)?r.message.join(' '):(r.message&&r.statusCode===400?'Password must be at least 8 characters with a letter and a number.':'This link is invalid or has expired.'),false)}`,
    );
  }
}
