/**
 * Response of `GET /partner/analytics?range=7d|30d|90d|12m` (default 30d).
 * Money is integer paise; dates are Indian calendar dates 'YYYY-MM-DD'.
 *
 * Definitions:
 * - A booking counts in the period when it was confirmed (paid) in it.
 * - bookingRevenueMinor = what guests paid for those bookings minus refunds.
 * - netEarningsMinor = the partner's ledger movement from bookings in the
 *   period (after Waylo's commission, minus reversals).
 * - Gear orders count when placed; cancelled orders are excluded from revenue
 *   and units. Gear is cash on delivery, so it is not in netEarningsMinor.
 * - views = times a guest opened one of the partner's listings in the app
 *   (the partner's own views are not counted).
 * - conversionRate = (bookings + gear orders) / views, 0..1, null when no views.
 */
export type AnalyticsRange = '7d' | '30d' | '90d' | '12m';

export interface AnalyticsTotals {
  bookingRevenueMinor: number;
  netEarningsMinor: number;
  bookings: number;
  guests: number;
  nightsBooked: number;
  /** Bookings cancelled in the period (by anyone) after being paid. */
  cancelledBookings: number;
  /** cancelledBookings / (bookings + cancelledBookings), null when both are 0. */
  cancellationRate: number | null;
  avgBookingValueMinor: number | null;
  /** Average days between booking and the start date. */
  avgLeadTimeDays: number | null;
  gearOrders: number;
  gearUnits: number;
  gearRevenueMinor: number;
  views: number;
  conversionRate: number | null;
}

export interface AnalyticsPoint {
  /** First day of the bucket. */
  date: string;
  bookingRevenueMinor: number;
  netEarningsMinor: number;
  bookings: number;
  gearRevenueMinor: number;
  gearOrders: number;
  views: number;
}

export interface TopListing {
  kind: 'stays' | 'gear' | 'experiences';
  id: string;
  name: string;
  image: string | null;
  /** Booking revenue (stays, experiences) or gear revenue, in the period. */
  revenueMinor: number;
  /** Bookings, or gear orders. */
  sales: number;
  views: number;
  conversionRate: number | null;
}

export interface AnalyticsDto {
  range: { key: AnalyticsRange; from: string; to: string; bucket: 'day' | 'week' | 'month' };
  currency: 'INR';
  totals: AnalyticsTotals;
  /** Same figures for the period of equal length just before, for "vs previous" deltas. */
  previous: AnalyticsTotals;
  /** One point per bucket from `from` to `to`, gaps filled with zeros. */
  series: AnalyticsPoint[];
  /** Forward-looking: the next 30 days from today. */
  upcoming: {
    from: string;
    to: string;
    /** Booked room-nights / available room-nights across all published stays, 0..1, null without stays. */
    stayOccupancy: number | null;
    stays: { id: string; name: string; roomNightsBooked: number; roomNightsAvailable: number; occupancy: number }[];
    /** Booked seats / offered seats across all published experiences' slots, null without slots. */
    seatFill: number | null;
    experiences: { id: string; name: string; seatsBooked: number; seatsOffered: number; slots: number; fill: number | null }[];
    confirmedBookings: number;
    expectedRevenueMinor: number;
  };
  topListings: TopListing[];
  /** Bookings in the period by the weekday they start on, Monday first (7 numbers). */
  bookingsByWeekday: number[];
  /** Bookings confirmed in the period, by current status. */
  statusBreakdown: { confirmed: number; completed: number; cancelled: number };
  /** Gear orders placed in the period, by current status. */
  orderStatusBreakdown: { placed: number; confirmed: number; shipped: number; delivered: number; cancelled: number };
}
