import { Controller, Get, Header, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { publicPage } from '../../common/http/public-page.js';

/**
 * Minimal web pages behind the links we email. They never act on a GET
 * (mail scanners follow links): the page POSTs the token back to the API.
 * A branded website can replace these later by pointing the links elsewhere.
 */
const page = (title: string, body: string, script: string) => publicPage({ title, body, script });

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
      '<p>Tap the button to confirm this email address for your account.</p><button id="go">Confirm email</button>',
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
