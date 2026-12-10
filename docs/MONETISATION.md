# Waylo — Creator Monetisation

Date: 2026-12-09.

One place that explains how money moves through Waylo: creator subscriptions, the creator wallet and payouts. Route details are in `docs/api/{subscriptions,wallet}.md`.

**Removed on 2026-12-09 at the owner's request:** Super Chat, virtual gifts, and brand collaborations (brand accounts, proposals, contracts and partnership badges). Live streaming remains, without any payments.

**Change of business model.** Until 2026-12-09 the project brief ruled out subscriptions, tipping, livestreaming, creator commission and payouts. The owner's feature-expansion brief of 2026-12-09 reversed that rule. The earlier rule that ads never appear on tracking, map or safety screens is unchanged.

**State today.** Everything below runs against a **test payment provider that moves no money**. No payment gateway, payout bank, streaming service or app-store billing account exists yet, and none of those integrations has been exercised against the real service. Do not treat any of it as ready to take real money.

---

## 1. How money flows

```
payer taps Pay
   │
   ▼
1. ORDER       The API creates a payment order (status "created") and asks the gateway for a checkout.
   │           Nothing is unlocked, credited or shown yet.
   ▼
2. WEBHOOK     The gateway calls POST /api/v1/payments/webhooks/<provider>.
   │           The API checks the signature over the exact bytes received. A bad signature → 401, nothing happens.
   ▼
3. ONE TRANSACTION, at most once per gateway event:
   │             • the order becomes "paid"
   │             • the feature changes state (for example, the subscription becomes active)
   │             • the creator's share is written to the ledger as PENDING
   ▼
4. HOLD        After `earnings.holdDays` (default 7) the earning moves from PENDING to AVAILABLE.
   ▼
5. PAYOUT      The creator requests a withdrawal (hold on the available balance) → an admin approves →
               the payout provider transfers → its webhook confirms → the payout becomes "paid".
```

Rules the code enforces:

- **Only a verified webhook marks something paid.** A message from the app saying "payment succeeded" is never trusted.
- **Idempotent.** Each gateway event is stored once (unique key) and applied once; replays change nothing. Each order carries the client's `Idempotency-Key`, so a retried tap returns the same order.
- **Amount check.** A captured amount that differs from the order is not fulfilled.
- **Balances are never stored or edited.** A balance is the sum of a creator's rows in `ledger_entries`. The database rejects any UPDATE or DELETE on that table.
- **Pending and available are separate buckets.**
- **A payout is "paid" only when the payout provider's webhook says so.** There is no manual "mark as paid".
- **Commission is decided on the server** from the creator's programme. Nothing the app sends influences it.

## 2. Commission

Platform share / creator share:

| Revenue | Founding creators | Regular creators |
|---|---|---|
| Subscriptions | 20 % / 80 % | 30 % / 70 % |

> **Assumption to confirm.** The brief gave no rate for subscriptions. They currently use 20 % founding / 30 % regular (the rate the brief gave for live payments, which have since been removed). An administrator can change it per programme (Admin → Monetisation → Programmes).

**What commission is calculated on.** The eligible amount is what the payer was charged minus the GST included in it. Commission = eligible amount × the platform rate, rounded half up to the paisa. The creator earns the rest. The gateway's processing charge is paid by the platform out of its commission; it is recorded on each ledger entry but never deducted from the creator.

Worked example (₹99 subscription, regular creator, no GST configured): gross 9,900 paise → commission 30 % = 2,970 → creator 6,930 paise (₹69.30) pending. This exact case was run against the live local backend.

### Programmes and the founding period

- Two programmes exist: `founding` and `standard` (the default).
- A creator is attached to a programme **when an administrator approves them**: the programme whose enrolment window is open at that moment, otherwise the default.
- Once attached, the programme stays with the account. Re-approval never replaces it. Only an explicit admin action ("move programme", with a reason, audited) changes it.
- **The founding window dates are empty until you set them.** To open the three-month founding period: Admin dashboard → Monetisation → Programmes → Founding creators → set "opens" to the launch date and "closes" three months later. Creators approved inside the window become founding creators.
- Changing a programme's rates affects **future** earnings of its members only. Past ledger entries are untouched. For a new set of rates, creating a new programme is cleaner than editing an old one.

## 3. Tax — defaults are zero on purpose

| Setting | Default | Meaning |
|---|---|---|
| `tax.gstBps` | 0 | GST included in prices charged to users, in basis points (1800 = 18 %) |
| `payout.tdsBps` | 0 | Tax deducted at source from payouts, in basis points |

**This is not tax or legal advice.** Whether GST applies to the full sale or only to Waylo's fee, whether Waylo must deduct TDS on creator payouts (for example under sections 194-O or 194R), invoicing, and GST registration thresholds for creators all need a chartered accountant's decision before real money moves. The system records gross, tax, commission, gateway fee and creator share separately on every entry, stores the financial year on every payout, and can export a per-year payout report (gross, TDS, net, PAN last four) so that whatever the accountant decides can be configured and reported.

## 4. Refunds, disputes and chargebacks

- **Refund** (admin action, or made at the gateway): when the gateway confirms it, the creator's share of the refunded amount is reversed in the ledger, proportionally; a refund that completes the order reverses exactly what is left.
- If the earning was still pending, the reversal reduces the pending balance. If it had already been released, it reduces the available balance, which may go negative until new earnings cover it.
- **Dispute opened:** the order is marked disputed. **Dispute lost (chargeback):** the remaining creator share is reversed. **Dispute won:** the order returns to paid.
- Feature effects: a fully refunded or charged-back subscription payment revokes access.

## 5. Settings an administrator can change

Admin dashboard → Monetisation → Settings. Amounts are in paise.

| Key | Default | Meaning |
|---|---|---|
| `payout.minWithdrawalMinor` | 50000 (₹500) | Smallest withdrawal a creator may request |
| `payout.tdsBps` | 0 | TDS on payouts (see section 3) |
| `earnings.holdDays` | 7 | Days an earning stays pending before it becomes available |
| `tax.gstBps` | 0 | GST included in user prices (see section 3) |
| `subscription.minPriceMinor` | 4900 (₹49) | Lowest monthly subscription price |
| `subscription.maxPriceMinor` | 999900 (₹9,999) | Highest monthly subscription price |
| `monetisation.subscriptionsEnabled` | true | Master switch for subscriptions |
| `monetisation.liveEnabled` | true | Master switch for live sessions |
| `monetisation.requireCreatorApproval` | true | A creator must be approved by an administrator before earning |

Every change is validated and written to the audit log with the old and new value.

## 6. Rules worth knowing

- **Subscription price changes** apply to new subscribers only. Existing subscribers keep the price they joined at until they cancel and subscribe again.
- **Cancelling** a subscription stops renewal; access continues to the end of the paid period.
- **Suspending a creator** stops renewals for their subscribers; periods already paid are honoured.
- **Exclusive posts**: non-subscribers receive no caption, no media and no media identifiers, only counts and the price. Exclusive media is stored under a private prefix (`x/`) and served only through short-lived signed links. The bucket policy that makes that prefix private must be applied in production (see `DEPLOYMENT_GUIDE.md`).
- **KYC**: PAN, bank account number and GSTIN are encrypted at rest; only the last characters are ever returned, to creators and staff alike.

## 7. Razorpay sandbox checklist — run all of it before taking real money

The Razorpay and RazorpayX code was written from the public API reference with **no account and no keys**. It has never made a request to Razorpay. Before go-live, in Razorpay **test mode**:

1. Create the account, generate test keys, set `PAYMENTS_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
2. Register the webhook `https://<api-domain>/api/v1/payments/webhooks/razorpay` with the same secret, and subscribe to: `payment.captured`, `payment.failed`, `subscription.charged`, `subscription.cancelled`, `subscription.halted`, `subscription.completed`, `refund.processed`, `payment.dispute.created`, `payment.dispute.won`, `payment.dispute.lost`, `payout.processed`, `payout.failed`, `payout.reversed`.
3. Failed payment → order failed, nothing credited.
4. Send the same webhook twice (Razorpay dashboard "resend") → nothing changes the second time.
5. Tamper with a webhook body or signature → 401.
6. Subscription: first charge activates; let it renew (or trigger a renewal in test mode) → period extends and one new ledger entry appears.
7. **Abandoned checkout:** start a subscription checkout, abandon it, start a second one, then pay on the *first*. Confirm the user is not charged without being activated. The test provider cannot reproduce this case.
8. Cancel a subscription → no further charges; access ends at period end. Let a mandate fail → "halted" handled.
9. Refund, partial and full → ledger reversal amounts correct.
10. Dispute created → lost; and created → won.
11. RazorpayX (needs a RazorpayX account and `RAZORPAYX_ACCOUNT_NUMBER`, `PAYOUT_PROVIDER=razorpayx`): payout processed → paid with UTR; payout failed → balance returned; payout reversed after processing → balance returned. **Payout webhooks arrive on the payments webhook, so payouts only work when `PAYMENTS_PROVIDER=razorpay` as well.**
12. Confirm the fee and tax figures Razorpay reports match what the ledger stores.
13. Check the mobile checkout: the app has **no Razorpay SDK installed**. With a real provider the app cannot open a checkout until a checkout SDK (or store billing, section 9) is added in a development build; today it can only complete payments with the test provider.

## 8. LiveKit checklist (live video)

Live sessions, chat and viewer counts work today **without video** (`STREAMING_PROVIDER=none`); the app says so on screen. To carry video:

1. Create a LiveKit Cloud project or self-host LiveKit; set `STREAMING_PROVIDER=livekit`, `LIVEKIT_URL` (wss://…), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`.
2. Add the LiveKit React Native SDK to the mobile app. It contains native code, so it needs a development build; it cannot run in Expo Go.
3. Verify against the real server: host token publishes, viewer token subscribes only, a removed viewer cannot rejoin, ending or terminating a session closes the room.
4. Recording is not implemented: the host's consent is stored, but nothing records. Decide whether to add it (storage cost, consent wording).
5. Only the token format is unit-tested today.

## 9. App-store billing policy — check before any store submission

This section describes the general shape of the store rules as understood when it was written. **Store policies change and differ by country. Verify every point on the official Google Play and Apple App Store policy pages before submitting.**

- Both stores generally require **their own billing system** for digital goods and services consumed inside the app. Subscriptions that unlock exclusive content are digital goods of that kind.
- Programmes that allow other payment methods alongside or instead of store billing (for example Google Play's user-choice / alternative billing in some countries, including India at the time of writing) have their own enrolment, fee and UI requirements, and change over time. Check the current terms.

**What this means for Waylo today:** the build uses only the test provider and has **no store billing integration**. The paid digital feature (subscriptions) **must not be shipped to the stores as they are**. Options to decide with the owner: integrate Google Play Billing and Apple In-App Purchase for subscriptions (the `PaymentProvider` interface in `apps/api/src/modules/monetisation/providers/payment-provider.ts` is where a store-billing provider with server-side receipt verification would plug in); enrol in an alternative-billing programme where one exists; or keep subscriptions out of the store builds. Store fees also change the commission arithmetic and must be decided before prices are set.

## 10. Where things are in the code

| Piece | Location |
|---|---|
| Settings, programmes, ledger, payments, providers | `apps/api/src/modules/monetisation` |
| Subscriptions and exclusive content | `apps/api/src/modules/subscriptions`, `social/posts.reader.ts`, `media/protected-media.ts` |
| Live sessions (no payments) | `apps/api/src/modules/live` |
| Creator hub, wallet, KYC, payouts, monetisation admin | `apps/api/src/modules/wallet` |
| Money maths (pure, unit-tested) | `apps/api/src/modules/monetisation/money.ts` |
