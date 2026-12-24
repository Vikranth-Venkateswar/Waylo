import { existsSync } from 'node:fs';
import { z } from 'zod';

/**
 * Every environment variable the API reads, validated once at startup.
 * A missing required value stops the process immediately with a readable error.
 * ENVIRONMENT_VARIABLES.md (repo root) documents each one for the owner.
 */
const bool = z.stringbool();
const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : undefined));

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  /** Public base URL of this API, used in emailed links. */
  APP_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
  /** Contact address shown on the public privacy, terms and account-deletion pages. */
  SUPPORT_EMAIL: optionalString,
  /** Comma-separated browser origins allowed by CORS (the admin dashboard). */
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  /** Number of proxy hops in front of the API (1 behind an AWS load balancer). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1).default('redis://localhost:6379'),

  // ── Auth ──
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters (openssl rand -base64 48)'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL: z.string().default('30d'),
  REFRESH_TOKEN_ABSOLUTE_TTL: z.string().default('180d'),
  /** When true, sign-in is refused until the email address is verified. */
  REQUIRE_VERIFIED_EMAIL: bool.default(false),
  /** Email address that is promoted to ADMIN the first time it registers / at seed time. */
  ADMIN_BOOTSTRAP_EMAIL: optionalString,

  // ── Email ──
  MAIL_PROVIDER: z.enum(['console', 'smtp']).default('console'),
  MAIL_FROM: z.string().default('Waylo <no-reply@waylo.local>'),
  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: bool.default(false),
  SMTP_USER: optionalString,
  SMTP_PASS: optionalString,

  // ── SMS / OTP (optional) ──
  SMS_PROVIDER: z.enum(['none', 'console', 'twilio']).default('none'),
  TWILIO_ACCOUNT_SID: optionalString,
  TWILIO_AUTH_TOKEN: optionalString,
  TWILIO_FROM_NUMBER: optionalString,

  // ── Media storage (Amazon S3 or any S3-compatible service) ──
  S3_BUCKET: z.string().default('waylo-media'),
  S3_REGION: z.string().default('ap-south-1'),
  /** Leave empty for real AWS S3. Set for local / S3-compatible storage. */
  S3_ENDPOINT: optionalString,
  S3_FORCE_PATH_STYLE: bool.default(false),
  /** Leave both empty on AWS to use the task / instance role. */
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  /** CloudFront (or other CDN) base URL that serves the bucket. Falls back to presigned GET URLs. */
  MEDIA_CDN_URL: optionalString,
  MEDIA_MAX_IMAGE_BYTES: z.coerce.number().int().positive().default(15 * 1024 * 1024),
  MEDIA_MAX_VIDEO_BYTES: z.coerce.number().int().positive().default(250 * 1024 * 1024),
  /** Longest video accepted, in seconds. Longer uploads fail processing (protects small servers from long transcodes). */
  MEDIA_MAX_VIDEO_SECONDS: z.coerce.number().int().positive().default(60),

  // ── Bunny Stream (optional video hosting; all three set = on) ──
  /** Video library id (Bunny dashboard → Stream → library → API). */
  BUNNY_STREAM_LIBRARY_ID: optionalString,
  /** The library's API key (not the account key). Never sent to the apps. */
  BUNNY_STREAM_API_KEY: optionalString,
  /** The library's CDN hostname, e.g. vz-1234abcd-567.b-cdn.net (no https://). */
  BUNNY_STREAM_CDN_HOST: optionalString,
  /** Optional read-only scoped account key (Billing.Read + VideoLibrary.Read) for the admin Costs page. */
  BUNNY_BILLING_API_KEY: optionalString,

  // ── Cost monitoring (admin Costs page + alerts) ──
  /** Monthly budget for media hosting (R2 + Bunny), in US dollars. Admins are alerted at 50/75/90/100 %. 0 turns alerts off. */
  COSTS_MONTHLY_BUDGET_USD: z.coerce.number().min(0).default(5),

  // ── Google Maps Platform (server-side key: Geocoding, Directions, Roads, Elevation) ──
  GOOGLE_MAPS_SERVER_KEY: optionalString,
  /** Hard daily ceiling on billable Google requests made by this API (all instances). */
  GOOGLE_MAPS_DAILY_REQUEST_CAP: z.coerce.number().int().min(0).default(2000),

  // ── Push notifications ──
  /** Base64 of the Firebase service-account JSON (Android + optional iOS via FCM). */
  FCM_SERVICE_ACCOUNT_BASE64: optionalString,
  APNS_KEY_ID: optionalString,
  APNS_TEAM_ID: optionalString,
  /** Base64 of the .p8 APNs auth key. */
  APNS_KEY_BASE64: optionalString,
  APNS_BUNDLE_ID: optionalString,
  APNS_PRODUCTION: bool.default(false),
  /** Optional: lets Expo Go / Expo push tokens be used during development. */
  EXPO_ACCESS_TOKEN: optionalString,

  // ── Payments (creator monetisation) ──
  /**
   * `none`: paid features answer 503. `mock`: development / tests only, no money moves
   * (refused in production). `razorpay`: Razorpay orders, subscriptions and webhooks.
   */
  PAYMENTS_PROVIDER: z.enum(['none', 'mock', 'razorpay']).default('none'),
  /** Signs the mock provider's webhooks. Only used when PAYMENTS_PROVIDER=mock. */
  PAYMENTS_MOCK_WEBHOOK_SECRET: z.string().min(16).default('mock-webhook-secret-development-only'),
  RAZORPAY_KEY_ID: optionalString,
  RAZORPAY_KEY_SECRET: optionalString,
  RAZORPAY_WEBHOOK_SECRET: optionalString,
  /** `none`: payouts can be requested and reviewed but not sent. `mock`: development / tests. `razorpayx`: RazorpayX payouts. */
  PAYOUT_PROVIDER: z.enum(['none', 'mock', 'razorpayx']).default('none'),
  /** RazorpayX current-account number that payouts are debited from. */
  RAZORPAYX_ACCOUNT_NUMBER: optionalString,
  /** 32-byte key, base64. Encrypts PAN and bank account numbers at rest. Required in production before KYC can be submitted. */
  PII_ENCRYPTION_KEY: optionalString,

  // ── Live streaming ──
  /** `none`: live sessions work without video (chat, viewers, reactions). `livekit`: LiveKit Cloud or self-hosted. */
  STREAMING_PROVIDER: z.enum(['none', 'livekit']).default('none'),
  /** wss:// URL of the LiveKit server. */
  LIVEKIT_URL: optionalString,
  LIVEKIT_API_KEY: optionalString,
  LIVEKIT_API_SECRET: optionalString,

  // ── Rate limiting ──
  THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60_000),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(300),
  AUTH_THROTTLE_LIMIT: z.coerce.number().int().positive().default(10),

  // ── Observability (optional) ──
  OBSERVE_APP_KEY: optionalString,
  OBSERVE_APP_SECRET: optionalString,
});

export type Env = z.infer<typeof envSchema>;

function load(): Env {
  // Local convenience only: containers and CI inject real environment variables.
  if (process.env.NODE_ENV !== 'production' && !process.env.WAYLO_SKIP_ENV_FILE && existsSync('.env')) {
    try {
      process.loadEnvFile('.env'); // does not override variables that are already set
    } catch {
      /* ignore a malformed .env; validation below reports what is missing */
    }
  }
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  const e = parsed.data;
  const problems: string[] = [];
  if (e.NODE_ENV === 'production' && (e.PAYMENTS_PROVIDER === 'mock' || e.PAYOUT_PROVIDER === 'mock')) problems.push('the mock payment / payout provider cannot be used in production');
  if (e.PAYMENTS_PROVIDER === 'razorpay' && !(e.RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET && e.RAZORPAY_WEBHOOK_SECRET)) problems.push('PAYMENTS_PROVIDER=razorpay needs RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET');
  if (e.PAYOUT_PROVIDER === 'razorpayx' && !(e.RAZORPAY_KEY_ID && e.RAZORPAY_KEY_SECRET && e.RAZORPAY_WEBHOOK_SECRET && e.RAZORPAYX_ACCOUNT_NUMBER)) problems.push('PAYOUT_PROVIDER=razorpayx needs the Razorpay keys and RAZORPAYX_ACCOUNT_NUMBER');
  if (e.STREAMING_PROVIDER === 'livekit' && !(e.LIVEKIT_URL && e.LIVEKIT_API_KEY && e.LIVEKIT_API_SECRET)) problems.push('STREAMING_PROVIDER=livekit needs LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET');
  if (e.PII_ENCRYPTION_KEY && Buffer.from(e.PII_ENCRYPTION_KEY, 'base64').length !== 32) problems.push('PII_ENCRYPTION_KEY must be 32 bytes, base64 encoded (openssl rand -base64 32)');
  if (problems.length) throw new Error(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  return e;
}

export const env: Env = load();
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
