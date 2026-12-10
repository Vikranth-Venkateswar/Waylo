# Creator wallet, KYC, payouts and monetisation administration

All routes are under `/api/v1`. Amounts are integers in paise (`…Minor`); currency is INR.
Code: `apps/api/src/modules/wallet` on top of the money core in `apps/api/src/modules/monetisation`.

## Rules the code enforces

- A balance is never stored or edited. Pending, available and paid-out are sums of `ledger_entries`, which the database makes append-only.
- Every movement is one ledger entry with a unique `dedupeKey`, written in the same transaction as the event that caused it.
- Requesting a withdrawal inserts a hold (available −amount). Cancelled, rejected, failed or bank-reversed withdrawals insert the release (+amount).
- A payout becomes `paid` only from the payout provider's signature-verified webhook. There is no route that marks a payout paid by hand.
- Money movements of one creator are serialised (advisory lock), and the database allows one open payout per creator, so concurrent requests cannot overdraw.
- PAN, bank account number and GSTIN (which embeds the PAN) are encrypted with AES-256-GCM (`PII_ENCRYPTION_KEY`). The API only ever returns the last four characters (GSTIN: state code + last three), to creators and to staff alike. They are never written to the audit log.
- The commission programme and rate come from the creator's server-side profile. Nothing the client sends influences them.

## Creator routes (signed-in user, own data only)

| Method | Path | Purpose |
|---|---|---|
| POST | `/creator/apply` | Ask to join monetisation (`notApplied` → `pending`). Idempotent. |
| GET | `/creator/me` | Eligibility, `isFoundingCreator`, `commission` (programme, joined date, platform/creator percentages for subscriptions), `commissionConfirmed`, masked KYC. |
| GET | `/creator/wallet` | `balances` (pending, available, paid out, by source, total), `minWithdrawalMinor`, `holdDays`, `canRequestPayout`, `payoutBlockers`, `openPayout`. |
| GET | `/creator/wallet/ledger?source=&limit=&cursor=` | Transaction history. `source`: `subscription`, `ads`, `payout`, `adjustment`. |
| GET | `/creator/kyc` | Masked KYC details and status. |
| PUT | `/creator/kyc` | Submit `legalName`, `pan`, `bankAccountNumber`, `bankIfsc`, `bankAccountName`, optional `gstin`. Status becomes `pending`; any change resets verification. Refused (409) while a withdrawal is in progress, (403) when suspended, (503) in production without `PII_ENCRYPTION_KEY`. |
| GET | `/creator/payouts` | Own withdrawals, newest first. |
| POST | `/creator/payouts` | `{ amountMinor }`. Needs: approved creator, verified KYC, no open withdrawal, amount ≥ minimum and ≤ available. |
| POST | `/creator/payouts/:id/cancel` | Only while `requested`. |

`payoutBlockers`: `notApproved`, `kycRequired`, `payoutInProgress`, `belowMinimum`.

Payout statuses: `requested` → `approved` → `processing` → `paid`; or `cancelled`, `rejected`, `failed`.

## Admin routes (`/admin/monetisation/**`)

Viewing: ADMIN and MODERATOR. Everything marked **ADMIN** changes something and writes an audit entry (`monetisation.*`) with before/after values.

| Method | Path | Role | Purpose |
|---|---|---|---|
| GET | `/overview` | view | Creator balances, gross / tax / commission / gateway fees / creator earnings by source, payment counts, review queues. |
| GET | `/programmes` | view | Commission programmes with rates, enrolment window, member count. |
| POST | `/programmes` | **ADMIN** | Create a programme (key, name, window, rates in basis points). |
| PATCH | `/programmes/:id` | **ADMIN** | Change name, window (`opensAt`, `closesAt`), rates, `active`, or make it the default (`isDefault: true`). |
| GET | `/settings` | view | Every setting with value and default. |
| PUT | `/settings/:key` | **ADMIN** | `{ value }`, validated per setting. |
| GET | `/creators?eligibility=&kyc=&programmeId=&q=` | view | Creators with programme, KYC status and balances. |
| GET | `/creators/:userId` | view | One creator: rates, masked KYC, balances, open payout. |
| GET | `/creators/:userId/ledger` | view | That creator's ledger. |
| POST | `/creators/:userId/approve` | **ADMIN** | Approve or reinstate. First approval attaches the programme whose window is open now, else the default. |
| POST | `/creators/:userId/suspend` | **ADMIN** | `{ reason }`. Blocks withdrawals and KYC changes. |
| POST | `/creators/:userId/programme` | **ADMIN** | `{ programmeId, reason }`. Explicit move; applies to future earnings. |
| POST | `/creators/:userId/kyc/verify` | **ADMIN** | Mark submitted details verified. |
| POST | `/creators/:userId/kyc/reject` | **ADMIN** | `{ reason }`. |
| POST | `/creators/:userId/adjustments` | **ADMIN** | `{ amountMinor (±), bucket, reason, idempotencyKey }`. 201 when written, 200 for a repeat of the same key. |
| GET | `/payouts?status=&creatorId=` | view | Payout queue. |
| GET | `/payouts/:id` | view | Detail with transfer attempts and ledger entries. |
| POST | `/payouts/:id/approve` | **ADMIN** | Records TDS (`payout.tdsBps`) and starts the transfer. With `PAYOUT_PROVIDER=none` it stays `approved` and says so. |
| POST | `/payouts/:id/send` | **ADMIN** | Retry handing an approved payout to the provider. |
| POST | `/payouts/:id/reject` | **ADMIN** | `{ reason }`. Releases the hold. |
| GET | `/payments?purpose=&status=&payerId=&creatorId=` | view | All payment orders. |
| GET | `/payments/:id` | view | Detail with refunds and ledger entries. |
| POST | `/payments/:id/refund` | **ADMIN** | `{ amountMinor?, reason }`. The creator's share is reversed when the provider confirms. |
| GET | `/webhook-events?outcome=&type=` | view | Provider webhook log. |
| GET | `/suspicious?days=&rapidCount=` | view | Chargebacks and disputes, captured-amount mismatches, many payments from one payer to one creator within an hour, withdrawals funded almost entirely by one or two payers. |
| GET | `/reports/payouts?financialYear=2026-27&format=json\|csv` | **ADMIN** | Paid payouts per creator for an Indian financial year: gross, TDS, net, PAN last four. |

## Settings (defaults)

| Key | Default | Meaning |
|---|---|---|
| `payout.minWithdrawalMinor` | 50000 | Minimum withdrawal (₹500). |
| `payout.tdsBps` | 0 | Tax deducted at source from payouts. Set with an accountant. |
| `earnings.holdDays` | 7 | Days an earning stays pending. |
| `tax.gstBps` | 0 | GST included in user prices. Set with an accountant. |
| `subscription.minPriceMinor` / `maxPriceMinor` | 4900 / 999900 | Subscription price limits. |
| `monetisation.*Enabled`, `monetisation.requireCreatorApproval` | true | Master switches. |

## Founding creator programme

Two programmes are seeded by the migration: `founding` (platform 20 % on subscriptions) and `standard` (30 %, the default). The founding programme has no dates until an administrator sets `opensAt` and `closesAt` at launch. A creator approved inside the window is attached to it and keeps it; later approvals get the default. Changing a programme's rates affects earnings recorded afterwards; existing ledger entries keep the rate written on them.

## KYC verification providers

`KycVerifier` (`kyc-verifier.ts`) has one implementation, `manual`: an administrator reviews and decides. A PAN / penny-drop provider plugs in by implementing `submit()` and registering it under `KYC_VERIFIER` in `wallet.module.ts`.

## Payout provider

`PAYOUT_PROVIDER=mock` (development, tests) or `razorpayx` (needs the Razorpay keys and `RAZORPAYX_ACCOUNT_NUMBER`). Payout webhooks arrive on `POST /payments/webhooks/:provider`, so RazorpayX payouts need `PAYMENTS_PROVIDER=razorpay` as well. The RazorpayX integration has not been run against Razorpay.
