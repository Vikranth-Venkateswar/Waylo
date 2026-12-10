# Waylo cost estimate

**Every figure here is an estimate written on 9 December 2026 from published list prices as
remembered, not a quote.** Prices change, differ by region and exclude tax (Indian billing
addresses pay 18% GST on AWS). Nothing has been purchased or deployed. Before approving any
spend, confirm with the official calculators:

- AWS: https://calculator.aws (region: Asia Pacific (Mumbai), `ap-south-1`)
- Google Maps Platform: https://mapsplatform.google.com/pricing/
- Expo EAS: https://expo.dev/pricing

Amounts are in US dollars per month unless stated. A month is taken as 730 hours.

## 1. Summary

| Item | Estimate | When it starts |
| --- | --- | --- |
| AWS staging (as written in `infra/terraform/envs/staging`) | about $70–85 / month | `terraform apply` |
| AWS small production (as written in `envs/production`) | about $180–240 / month | `terraform apply` |
| Cheaper first beta (one small server, section 4) | about $10–30 / month | when you create it |
| Google Maps Platform | $0 at beta volume if caps are set; usage-based after free allowances | when billing is enabled on the Google project |
| Apple Developer Program | $99 / year | required before any installable iOS build or TestFlight |
| Google Play Console | $25 one-time | required before Play internal testing |
| Domain name | about $10–20 / year (`.com`); other endings vary | at registration |
| Email sending (Amazon SES) | about $0.10 per 1,000 emails | on use |
| SMS OTP (optional, Twilio) | per message, India is comparatively expensive; see section 6 | on use |
| Push notifications (FCM, APNs) | free | – |
| Expo EAS builds | free tier with a monthly build allowance; paid plans for more | on use |

Running staging and production together is roughly $250–325 / month before tax.
**Recommendation:** for the first private beta, do not run both. Either use the cheap option
in section 4, or run only the staging stack and treat it as the beta environment.

## 2. AWS staging: line items

Assumptions: one API task (0.25 vCPU, 0.5 GB) always on; `db.t4g.micro` single-AZ with 20 GB;
one `cache.t4g.micro` Valkey node; no NAT gateway; a few GB of media; under 100 GB of traffic.

| Resource | Basis | Estimate |
| --- | --- | --- |
| ECS Fargate, 1 task | 0.25 vCPU + 0.5 GB, 730 h | $9–10 |
| Application Load Balancer | hourly charge + light usage | $18–22 |
| Public IPv4 addresses | 2 for the ALB + 1 per task, about $3.65 each | $11 |
| RDS PostgreSQL `db.t4g.micro`, single-AZ | instance + 20 GB gp3 + backups within free allowance | $15–18 |
| ElastiCache Valkey `cache.t4g.micro` | 1 node | $9–12 |
| Secrets Manager | 14 secrets at $0.40 | $5.60 |
| CloudWatch | logs (14-day retention), 8 alarms | $1–4 |
| S3 + CloudFront | a few GB stored; CloudFront has a free monthly allowance | $0–2 |
| ECR | image storage (the API image is about 1.7 GB uncompressed) | $1–2 |
| Route 53 hosted zone | one zone, shared with production | $0.50 |
| Terraform state (S3 + DynamoDB on-demand) | tiny | under $0.10 |
| AWS Budgets | first two budgets are free | $0 |
| **Total** | | **about $70–85** |

## 3. AWS small production: line items

Assumptions: two API tasks (0.5 vCPU, 1 GB each) always on, autoscaling up to six;
`db.t4g.small` Multi-AZ with 20 GB growing automatically; Valkey primary + one replica;
no NAT gateway; a few thousand active users; tens of GB of media.

| Resource | Basis | Estimate |
| --- | --- | --- |
| ECS Fargate, 2 tasks | 0.5 vCPU + 1 GB each, 730 h | $36–40 (each extra task about $19) |
| Application Load Balancer | hourly charge + moderate usage | $20–28 |
| Public IPv4 addresses | 2 for the ALB + 1 per task | $15 |
| RDS PostgreSQL `db.t4g.small`, Multi-AZ | instance (twice single-AZ) + storage + 14-day backups | $55–70 |
| ElastiCache Valkey, 2 × `cache.t4g.micro` | primary + replica | $19–24 |
| Secrets Manager | 14 secrets | $5.60 |
| CloudWatch | logs (30-day retention), alarms | $5–15 |
| S3 media storage | about $0.025 per GB-month | $1–5 |
| CloudFront | free allowance first, then about $0.11 per GB delivered in India | $0–20 |
| Data transfer out (API responses) | first 100 GB per month free across AWS | $0–10 |
| ECR | image storage | $1–3 |
| Route 53 | zone + queries | $0.50–1 |
| **Total** | | **about $180–240** |

Optional extras, off by default:

| Option | Why | Extra |
| --- | --- | --- |
| NAT gateway (`enable_nat_gateway = true`) | API tasks in private subnets | about $40 + $0.05–0.06 per GB |
| AWS WAF on the load balancer | bot / abuse filtering | about $10+ |
| Larger database (`db.t4g.medium` Multi-AZ) | when CPU or memory alarms fire | about +$50–60 |
| NestJS Observe paid plan | error tracking / tracing beyond the free tier | see observe.nestjs.com |

What grows with users: video storage and delivery (S3 + CloudFront) first, then database
size, then the number of API tasks. Video is the main cost risk; the API already limits
uploads to 250 MB per video and 15 MB per image.

## 4. Cheaper options for a first beta (under about 100 testers)

| Option | Monthly | Trade-offs |
| --- | --- | --- |
| **A. One small virtual server** (for example AWS Lightsail 2 GB, or a comparable VPS) running `infra/docker-compose.staging-like.yml` with a real S3 bucket and Caddy for HTTPS | about $10–20 + pennies for S3 | No automatic failover; you take the backups (nightly `pg_dump` to S3); you patch the server. Not written as Terraform here. |
| **B. Staging stack only**, used as the beta | about $70–85 | Managed backups, alarms and deploy workflow are all as in production. Single-AZ: a short outage is possible during AWS maintenance. |
| **C. Staging stack, scaled to zero when idle** (set the ECS service count to 0, stop the RDS instance for up to 7 days at a time) | about $35–50 | Manual; the ALB, cache and IPv4 charges continue. |
| **D. AWS Free Tier / credits** | varies | New AWS accounts get time-limited credits or free allowances. The terms have changed over time; check what your account actually shows before relying on it. |

Option B is the least work with what is in this repository. Option A is the cheapest.

## 5. Google Maps Platform

Not tested: no Google key has been provided, so no live Google call has been made by this
project and the figures below are from the public price list as remembered.

Google bills per request, per product ("SKU"). Since March 2025 each SKU has its own free
monthly allowance (roughly 10,000 calls for "Essentials" SKUs, fewer for "Pro" and
"Enterprise") instead of the old $200 monthly credit. Confirm current allowances and prices
on the pricing page.

| Where | API | Cost driver | How Waylo limits it |
| --- | --- | --- | --- |
| Mobile app | Maps SDK for Android / iOS | Map loads on mobile SDKs have been free of charge | Keys restricted to the app's package name + signing fingerprint / bundle ID |
| Server | Geocoding (address lookup, reverse geocode) | per request, about $5 per 1,000 after the free allowance | Redis cache; daily cap |
| Server | Routes (route planning) | per request, about $5–15 per 1,000 depending on features requested | Only on explicit user action; cache; daily cap |
| Server | Roads (snap GPS track to roads) | per request (up to 100 points each), about $10 per 1,000 | Run once per finished activity, not live |
| Server | Elevation | per request, about $5 per 1,000 | Batched points; cached |
| Optional | Places (search / autocomplete) | per session or request; the most expensive family | Not enabled by default |

Controls to set before enabling billing (all in Google Cloud Console):

1. **`GOOGLE_MAPS_DAILY_REQUEST_CAP`** in the API (default 2,000 billable server requests per
   day across all instances). At roughly $5–10 per 1,000 that bounds server spend to about
   $10–20 on the worst day, and far less on a normal one.
2. **Per-API quotas**: APIs & Services > each API > Quotas: set "requests per day" to a low
   number (for example 1,000) and "per minute per user" limits.
3. **Budget alert**: Billing > Budgets & alerts: a budget of, say, $20 with alerts at 50%,
   90% and 100%. A Google budget alerts; it does not stop spending. Quotas do.
4. **Key restrictions**: the server key is restricted to the four APIs above and never ships
   in the app; the two mobile keys are restricted to the Maps SDK and to the app identity.

Expected at beta volume (under 100 testers): inside the free allowances, so $0, provided the
caps are in place.

## 6. Other services

| Service | Cost | Notes |
| --- | --- | --- |
| Apple Developer Program | $99 / year | Required to sign any build for a real iPhone beyond Expo Go, for TestFlight and for the App Store. |
| Google Play Console | $25 once | New personal accounts must run a closed test with at least 12 testers for 14 days before production access. |
| Domain | about $10–20 / year | Needed for HTTPS on the API and CDN. Route 53 can register it, or use any registrar. |
| Email: Amazon SES | about $0.10 per 1,000 | New accounts start in a sandbox (verified recipients only); request production access. Requires DNS records (SPF, DKIM, DMARC). |
| SMS OTP: Twilio (optional, off by default) | per message | SMS to India is among the more expensive routes (several US cents each) and needs DLT sender registration. Email verification costs almost nothing; keep `SMS_PROVIDER=none` unless phone sign-in is a must. |
| Push: Firebase Cloud Messaging, Apple Push Notification service | free | APNs needs the Apple Developer Program. |
| Expo EAS Build | free tier, then paid | Needed for iOS builds from a Windows PC (no Mac). The free tier has a limited number of builds per month with slower queues. |
| GitHub Actions | free allowance for private repositories, unlimited for public | CI in this repository uses Linux runners only. |
| NestJS Observe (optional) | free tier available | Error tracking and traces. Not linked yet. |

## 7. Guard rails already written into the configuration

- An AWS Budget per environment (staging $90, production $250 by default; change
  `monthly_budget_usd`) that emails `alarm_email` at 80% of actual and 100% of forecast spend.
  A budget only alerts; it does not stop resources.
- CloudWatch alarms for load-balancer errors, CPU, memory, database storage and connections.
- ECS autoscaling capped (`api_max_count`: 2 for staging, 6 for production).
- RDS storage autoscaling capped at 100 GB.
- ECR keeps only the 30 most recent images.
- No NAT gateway unless explicitly switched on.

## 8. What needs your approval before anything is created

Nothing below exists today. Each line is a decision to spend.

1. AWS account with a payment method, and every resource in sections 2 and 3
   (load balancer, Fargate, RDS, ElastiCache, public IPv4, Secrets Manager, CloudWatch,
   S3, CloudFront, ECR, Route 53 zone, Terraform state bucket and lock table).
2. Domain registration.
3. Google Cloud project with billing enabled (for Maps).
4. Apple Developer Program membership.
5. Google Play Console registration.
6. Optional: Twilio, a paid EAS plan, a paid NestJS Observe plan, NAT gateway, WAF.
