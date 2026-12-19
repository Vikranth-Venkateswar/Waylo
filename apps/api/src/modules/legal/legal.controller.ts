import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { APP_NAME, escapeHtml, publicPage } from '../../common/http/public-page.js';
import { env } from '../../config/env.js';
import { ACCOUNT_DELETION_GRACE_DAYS } from '../auth/auth.service.js';

/**
 * Public pages the app stores ask for: privacy policy, terms of use and a
 * web page for deleting an account without the app. Served outside /api/v1
 * at /privacy, /terms and /delete-account.
 *
 * The wording describes what this code base actually does (what is collected,
 * who sees it, how long it is kept). It is a draft for the beta and must be
 * reviewed by the owner and a lawyer before public launch.
 */
export const LEGAL_UPDATED = '19 December 2026';

const contact = () =>
  env.SUPPORT_EMAIL
    ? `email <a href="mailto:${escapeHtml(env.SUPPORT_EMAIL)}">${escapeHtml(env.SUPPORT_EMAIL)}</a> or use Settings → Help in the app`
    : 'use Settings → Help in the app';

const updated = `<p class="muted">Last updated ${LEGAL_UPDATED}. Beta version: this text will be reviewed before ${APP_NAME} opens to the public.</p>`;

@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller()
export class LegalController {
  @Get('privacy')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'public, max-age=300')
  privacy(): string {
    return publicPage({
      title: 'Privacy policy',
      wide: true,
      body: `${updated}
<p>${APP_NAME} records your rides, drives, runs, walks and hikes, lets you share them with people you choose, and helps groups ride together. This page explains what we collect, why, who can see it and how to remove it.</p>

<h2>What we collect</h2>
<ul>
<li><b>Account:</b> your name, username, email address, a securely hashed password and, if you add them, a phone number, profile photo, cover photo and bio.</li>
<li><b>Location while you record:</b> GPS position, time, speed, altitude and accuracy, collected only after you start a journey and until you finish or pause it. If you allow it, recording continues with the screen locked. We do not collect location when you are not recording or sharing.</li>
<li><b>Live location in group rides:</b> your position is shared with the other riders only while you turn sharing on for that ride, and it stops when you turn it off, leave or the ride ends.</li>
<li><b>Trips:</b> the start point you use, the destination you enter (you can change or remove it at any time) and the stops you mark.</li>
<li><b>What you post:</b> photos, videos, captions, comments, likes, follows, messages, stories, community posts and reports you send. Location data embedded in photos (EXIF) is removed when you upload them.</li>
<li><b>Device:</b> a notification token when you turn notifications on, and basic technical data (app version, errors) needed to keep the service working.</li>
<li><b>Payments:</b> if paid features are offered, payments are handled by a payment provider; we keep a record of the order and its status, never your full card details.</li>
</ul>

<h2>Who can see it</h2>
<ul>
<li>Each journey has its own visibility: public, followers or only you. Your default can be changed in Settings → Privacy.</li>
<li>People who are not you never see the first and last 500 m of a route, so your home or workplace is not revealed. You can also add privacy zones.</li>
<li>Your destination is visible only to you, and in a group ride to the riders of that ride.</li>
<li>Blocked people cannot see your profile or content, and you can make your account private.</li>
<li>Ads in the feed are labelled. They are not targeted using your location, and ads are never shown on tracking, map or safety screens.</li>
</ul>

<h2>Why we use it</h2>
<p>To record and show your activities and statistics, run group rides and their safety alerts, show your feed and messages, keep the service secure (for example stopping spam and abuse) and, if you buy something, process the payment. We do not sell your personal data.</p>

<h2>Service providers</h2>
<p>We use providers to run ${APP_NAME}: cloud hosting and databases, storage for photos and videos, map services (for place names and road routes), email delivery, push notifications (Apple and Google) and, when enabled, a payment provider. They process data only to provide their service to us.</p>

<h2>How long we keep it</h2>
<p>We keep your data while your account exists. When you delete your account it disappears immediately and everything (profile, posts, messages, journeys with their GPS points, photos and videos) is permanently erased after ${ACCOUNT_DELETION_GRACE_DAYS} days. Signing in again within those ${ACCOUNT_DELETION_GRACE_DAYS} days cancels the deletion. Records we must keep by law (for example payment records) are kept only as long as required.</p>

<h2>Your choices and rights</h2>
<ul>
<li>Edit your profile and the visibility of each journey at any time.</li>
<li>Turn location permission off in your phone's settings; recording then stops working, the rest of the app keeps working.</li>
<li>Delete any journey, post or message, or your whole account: in the app (Settings → Account → Delete account) or on the <a href="/delete-account">account deletion page</a>.</li>
<li>Ask for a copy of your data or a correction: ${contact()}.</li>
</ul>

<h2>Children</h2>
<p>${APP_NAME} is not meant for children under 13, and where the law sets a higher age, for people under that age.</p>

<h2>Contact</h2>
<p>Questions about privacy: ${contact()}. If this policy changes in an important way we will tell you in the app.</p>`,
    });
  }

  @Get('terms')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'public, max-age=300')
  terms(): string {
    return publicPage({
      title: 'Terms of use',
      wide: true,
      body: `${updated}
<p>By creating an account or using ${APP_NAME} you agree to these terms.</p>

<h2>Safety comes first</h2>
<ul>
<li>Never handle your phone while riding or driving. Start and stop recordings when you are safely stopped.</li>
<li>Follow traffic laws and local rules. ${APP_NAME} is not a navigation or emergency service: distances, routes, speeds and alerts can be inaccurate or delayed.</li>
<li>Group rides and events are organised by their members, not by ${APP_NAME}. You take part at your own risk and are responsible for your vehicle, equipment, licence and insurance.</li>
<li>Emergency alerts in group rides reach other riders but do not contact emergency services. In an emergency call your local emergency number.</li>
</ul>

<h2>Your account</h2>
<ul>
<li>Give accurate information and keep your password private. You are responsible for what happens under your account.</li>
<li>You must be at least 13 (or the minimum age where you live).</li>
<li>You can delete your account at any time (see the <a href="/privacy">privacy policy</a>).</li>
</ul>

<h2>Your content</h2>
<p>You own what you post. You give ${APP_NAME} permission to store, show and share it according to the visibility you choose, only to run the service. Do not post anything you do not have the right to share.</p>

<h2>Not allowed</h2>
<ul>
<li>Harassment, hate, threats, sexual content involving minors, or content that encourages dangerous or illegal driving (for example street racing).</li>
<li>Tracking or exposing other people's location without their consent.</li>
<li>Spam, fake accounts, scraping, or interfering with the service.</li>
</ul>
<p>We may remove content and suspend or close accounts that break these rules. You can report content and people from the app.</p>

<h2>Marketplace and listings</h2>
<p>Stays, gear and experiences in Explore are offered by third parties. Listings marked as samples are examples only and cannot be booked. When booking opens, the seller is responsible for what they offer.</p>

<h2>Paid features</h2>
<p>Recording, maps, journeys and the social features are free. If paid features are offered, their price and terms are shown before you pay.</p>

<h2>Liability</h2>
<p>${APP_NAME} is provided as it is, during a beta. To the extent the law allows, we are not liable for indirect losses or for injury or damage arising from rides, events or listings organised by others.</p>

<h2>Changes and contact</h2>
<p>We may update these terms and will tell you in the app about important changes. Questions: ${contact()}.</p>`,
    });
  }

  @Get('delete-account')
  @Header('content-type', 'text/html; charset=utf-8')
  @Header('cache-control', 'no-store')
  deleteAccount(): string {
    return publicPage({
      title: 'Delete your account',
      body: `<p>You can delete your ${APP_NAME} account in the app (Settings → Account → Delete account) or here.</p>
<ul>
<li>Your account is closed and hidden immediately, and you are signed out on every device.</li>
<li>After ${ACCOUNT_DELETION_GRACE_DAYS} days your profile, posts, comments, messages, journeys with their GPS points, photos and videos are permanently erased.</li>
<li>Signing in again within ${ACCOUNT_DELETION_GRACE_DAYS} days cancels the deletion.</li>
</ul>
<p>Confirm with the email and password of the account:</p>
<input id="email" type="email" autocomplete="email" placeholder="Email address" aria-label="Email address">
<input id="pw" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password">
<button id="go" class="danger">Delete my account</button>
<p class="muted">Forgot your password? Reset it from the sign-in screen in the app first. Other questions: ${contact()}.</p>`,
      script: `const msg=document.getElementById('msg');const go=document.getElementById('go');
function show(t,ok){msg.textContent=t;msg.className=ok?'ok':'err'}
async function call(method,path,body,token){const h={'content-type':'application/json'};if(token)h.authorization='Bearer '+token;
const r=await fetch(path,{method,headers:h,body:JSON.stringify(body)});let j={};try{j=await r.json()}catch(e){}return {status:r.status,body:j}}
go.onclick=async()=>{const email=document.getElementById('email').value.trim();const password=document.getElementById('pw').value;
if(!email||!password){show('Enter your email and password.',false);return}
if(!confirm('Delete this account? It is erased for good after ${ACCOUNT_DELETION_GRACE_DAYS} days.'))return;
go.disabled=true;show('Checking…',true);
try{const s=await call('POST','/api/v1/auth/login',{email,password});
if(s.status===429){show('Too many attempts. Wait a few minutes and try again.',false);return}
if(s.status!==200&&s.status!==201||!s.body.tokens){show('Email or password is incorrect.',false);return}
const d=await call('DELETE','/api/v1/auth/account',{password},s.body.tokens.accessToken);
if(d.status===200){const when=d.body.purgeAfter?new Date(d.body.purgeAfter).toLocaleDateString():'';
document.getElementById('pw').value='';show('Your account is deleted. Everything is erased'+(when?' on '+when:'')+'. Sign in before then to cancel.',true)}
else show('The account could not be deleted. Try again, or use the app.',false)}
catch(e){show('Could not reach the server. Check your connection.',false)}finally{go.disabled=false}};`,
    });
  }
}
