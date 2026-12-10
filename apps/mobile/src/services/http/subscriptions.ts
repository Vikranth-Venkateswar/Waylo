import type { UserSummaryDto } from './dto';
import { http } from './index';
import type { PaymentOrderDto } from './payments';

/**
 * Creator subscriptions (docs/api/subscriptions.md). Amounts are paise.
 * Nothing here activates a subscription: `subscribe` only starts a payment,
 * and access exists once the server says so.
 */
export interface PlanDto {
  creatorId: string;
  enabled: boolean;
  priceMinor: number;
  currency: string;
  period: 'month';
  benefits: string;
}

export interface OwnPlanDto extends PlanDto {
  configured: boolean;
  eligible: boolean;
  limits: { minPriceMinor: number; maxPriceMinor: number };
  priceChangeRule: string;
}

export type SubscriptionStatus = 'pending' | 'active' | 'pastDue' | 'cancelled' | 'expired' | 'revoked';

export interface ViewerSubscriptionDto {
  id: string;
  status: SubscriptionStatus | (string & {});
  /** True while exclusive content is unlocked. */
  active: boolean;
  priceMinor: number;
  currency: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
}

export interface PlanSummaryDto {
  creatorId: string;
  plan?: PlanDto;
  subscription?: ViewerSubscriptionDto;
  canSubscribe: boolean;
}

export interface SubscriptionDto extends ViewerSubscriptionDto {
  creator: UserSummaryDto;
  startedAt?: string;
  cancelledAt?: string;
  endedAt?: string;
  renewsAt?: string;
  currentPlanPriceMinor?: number;
}

export interface SubscriberDto {
  id: string;
  subscriber: UserSummaryDto;
  status: string;
  active: boolean;
  priceMinor: number;
  currency: string;
  startedAt?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd: boolean;
  endedAt?: string;
}

export interface SubscriberStatsDto {
  currency: string;
  totalSubscribers: number;
  activeSubscribers: number;
  newSubscribers30d: number;
  monthlyRecurringRevenueMinor: number;
  cancellingSubscribers: number;
  cancelledSubscriptions: number;
  expiredSubscriptions: number;
}

export interface LedgerEntryDto {
  id: string;
  type: string;
  bucket: string;
  source: string;
  amountMinor: number;
  currency: string;
  grossMinor?: number;
  taxMinor?: number;
  commissionMinor?: number;
  commissionPercent?: number;
  description: string;
  availableAt?: string;
  createdAt: string;
}

export interface SubscribeResult {
  subscription: ViewerSubscriptionDto;
  payment: PaymentOrderDto;
  checkout: Record<string, unknown>;
}

interface Page<T> {
  items: T[];
  nextCursor: string | null;
}
type PageQuery = { limit?: number; cursor?: string };

const enc = encodeURIComponent;

export const subscriptionsApi = {
  // Viewer / subscriber
  planFor: (creatorId: string) => http.get<PlanSummaryDto>(`/users/${enc(creatorId)}/subscription-plan`),
  /** `idempotencyKey` must be reused when retrying the same attempt, so a retry never starts a second payment. */
  subscribe: (creatorId: string, idempotencyKey: string) => http.post<SubscribeResult>(`/users/${enc(creatorId)}/subscribe`, undefined, { headers: { 'Idempotency-Key': idempotencyKey } }),
  cancelFor: (creatorId: string) => http.delete<ViewerSubscriptionDto>(`/users/${enc(creatorId)}/subscription`),
  cancel: (subscriptionId: string) => http.post<ViewerSubscriptionDto>(`/subscriptions/${enc(subscriptionId)}/cancel`),
  mine: (q: PageQuery & { active?: boolean } = {}) => http.get<Page<SubscriptionDto>>('/subscriptions/mine', { query: q }),
  myPayments: (q: PageQuery = {}) => http.get<Page<PaymentOrderDto>>('/subscriptions/mine/payments', { query: q }),

  // Creator
  ownPlan: () => http.get<OwnPlanDto>('/creator/subscription-plan'),
  updatePlan: (body: { enabled?: boolean; priceMinor?: number; benefits?: string }) => http.put<OwnPlanDto>('/creator/subscription-plan', body),
  subscribers: (q: PageQuery & { status?: 'active' | 'cancelling' | 'ended' } = {}) => http.get<Page<SubscriberDto>>('/creator/subscribers', { query: q }),
  stats: () => http.get<SubscriberStatsDto>('/creator/subscribers/stats'),
  removeSubscriber: (subscriptionId: string) => http.post<SubscriberDto>(`/creator/subscribers/${enc(subscriptionId)}/remove`),
  earnings: (q: PageQuery = {}) => http.get<Page<LedgerEntryDto>>('/creator/subscription-earnings', { query: q }),
};

/* ───────────── Pure helpers (unit-tested) ───────────── */

export type SubscriptionView =
  /** Unlocked and will renew. */
  | { kind: 'active'; until?: string }
  /** Unlocked until `until`, then it ends. */
  | { kind: 'cancelling'; until?: string }
  /** Unlocked, but the last renewal charge failed. */
  | { kind: 'pastDue'; until?: string }
  /** A payment was started and not yet confirmed. */
  | { kind: 'pending' }
  /** Had one; it is over. */
  | { kind: 'ended'; reason: 'cancelled' | 'expired' | 'revoked'; at?: string }
  | { kind: 'none' };

/** What to show for the viewer's relationship to a creator. Access always follows the server's `active` flag. */
export function subscriptionView(sub: Pick<ViewerSubscriptionDto, 'status' | 'active' | 'currentPeriodEnd' | 'cancelAtPeriodEnd'> | undefined | null): SubscriptionView {
  if (!sub) return { kind: 'none' };
  if (sub.active) {
    if (sub.status === 'pastDue') return { kind: 'pastDue', until: sub.currentPeriodEnd };
    if (sub.cancelAtPeriodEnd) return { kind: 'cancelling', until: sub.currentPeriodEnd };
    return { kind: 'active', until: sub.currentPeriodEnd };
  }
  if (sub.status === 'pending') return { kind: 'pending' };
  if (sub.status === 'revoked') return { kind: 'ended', reason: 'revoked', at: sub.currentPeriodEnd };
  if (sub.status === 'cancelled') return { kind: 'ended', reason: 'cancelled', at: sub.currentPeriodEnd };
  if (sub.status === 'expired' || sub.status === 'active' || sub.status === 'pastDue') return { kind: 'ended', reason: 'expired', at: sub.currentPeriodEnd };
  return { kind: 'none' };
}

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** One line describing a subscription, e.g. "Renews 12 Jan 2027". */
export function subscriptionLine(view: SubscriptionView): string {
  switch (view.kind) {
    case 'active':
      return view.until ? `Renews ${day(view.until)}` : 'Active';
    case 'cancelling':
      return view.until ? `Access until ${day(view.until)} · will not renew` : 'Will not renew';
    case 'pastDue':
      return view.until ? `Renewal payment failed · access until ${day(view.until)}` : 'Renewal payment failed';
    case 'pending':
      return 'Payment not confirmed yet';
    case 'ended':
      return view.reason === 'revoked' ? 'Subscription ended' : view.at ? `${view.reason === 'cancelled' ? 'Cancelled' : 'Expired'} · ended ${day(view.at)}` : view.reason === 'cancelled' ? 'Cancelled' : 'Expired';
    case 'none':
      return '';
  }
}

/** Paise → "₹199" / "₹199.50". Kept here so subscription text does not depend on any other module. */
export function rupees(amountMinor: number, currency = 'INR'): string {
  if (!Number.isFinite(amountMinor)) return '—';
  const abs = Math.abs(Math.round(amountMinor));
  const whole = String(Math.floor(abs / 100));
  const grouped = whole.length <= 3 ? whole : `${whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${whole.slice(-3)}`;
  const paise = abs % 100;
  const symbol = currency === 'INR' ? '₹' : `${currency} `;
  return `${amountMinor < 0 ? '−' : ''}${symbol}${grouped}${paise ? `.${String(paise).padStart(2, '0')}` : ''}`;
}

/** "199", "199.5", "₹1,499" → paise; null when it is not a positive amount with at most two decimals. */
export function parsePrice(text: string): number | null {
  const cleaned = text.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const minor = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

/** Why a typed monthly price cannot be used, or null when it can. Limits come from the server. */
export function priceProblem(text: string, limits: { minPriceMinor: number; maxPriceMinor: number }, currency = 'INR'): string | null {
  if (!text.trim()) return 'Enter a monthly price.';
  const minor = parsePrice(text);
  if (minor === null) return 'Enter an amount like 199 or 199.50.';
  if (minor < limits.minPriceMinor) return `The lowest price allowed is ${rupees(limits.minPriceMinor, currency)}.`;
  if (minor > limits.maxPriceMinor) return `The highest price allowed is ${rupees(limits.maxPriceMinor, currency)}.`;
  return null;
}
