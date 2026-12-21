export interface QuoteService {
  serviceId: string;
  quantity: number;
  unitPrice: number;
}

export interface PriceRule {
  id?: string;
  name: string;
  percentChange: number;
  startDate: string | null;
  endDate: string | null;
  daysOfWeek: number[] | null;
  roomType: string | null;
}

export interface NightlyRate {
  date: string;
  /** Rate for this night after seasonal rules. */
  rate: number;
  baseRate: number;
  /** Names of the rules that changed this night's rate. */
  rules: string[];
}

export interface Quote {
  nights: number;
  /** Accommodation before any discount. */
  roomTotal: number;
  servicesTotal: number;
  discountPercent: number;
  discountAmount: number;
  /** roomTotal - discount + services (what tax is charged on). */
  subtotal: number;
  tax: number;
  total: number;
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const DAY = 86_400_000;
/** A rule can never push a rate below 10% of its base price. */
const MIN_MULTIPLIER = 0.1;

/** 0 = Sunday ... 6 = Saturday, for a YYYY-MM-DD date (UTC, no time-zone surprises). */
export const dayOfWeek = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** The list of nights of a stay: check-in included, check-out excluded. */
export function stayNights(checkIn: string, checkOut: string): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${checkIn}T00:00:00Z`); t < Date.parse(`${checkOut}T00:00:00Z`); t += DAY) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

function ruleAppliesTo(rule: PriceRule, night: string, roomType: string): boolean {
  if (rule.roomType && rule.roomType !== roomType) return false;
  if (rule.startDate && night < rule.startDate) return false;
  if (rule.endDate && night > rule.endDate) return false; // end date is inclusive
  if (rule.daysOfWeek?.length && !rule.daysOfWeek.includes(dayOfWeek(night))) return false;
  return true;
}

/**
 * Price of every night. Rules that match the same night ADD their percentages
 * (peak +30% and weekend +15% = +45%), applied to the base rate.
 */
export function nightlyRates(args: {
  basePrice: number;
  roomType: string;
  checkIn: string;
  checkOut: string;
  rules: PriceRule[];
}): NightlyRate[] {
  return stayNights(args.checkIn, args.checkOut).map((date) => {
    const matched = args.rules.filter((r) => ruleAppliesTo(r, date, args.roomType));
    const percent = matched.reduce((sum, r) => sum + r.percentChange, 0);
    const multiplier = Math.max(MIN_MULTIPLIER, 1 + percent / 100);
    return {
      date,
      baseRate: args.basePrice,
      rate: round2(args.basePrice * multiplier),
      rules: matched.map((r) => r.name),
    };
  });
}

/**
 * total = (sum of nightly rates - discount + services) + tax
 * Pass `nightlyRates` for seasonal pricing; otherwise nights × pricePerNight.
 */
export function computeQuote(args: {
  nights: number;
  pricePerNight: number;
  nightlyRates?: number[];
  services?: QuoteService[];
  taxRate: number;
  discountPercent?: number;
}): Quote {
  const roomTotal = round2(
    args.nightlyRates ? args.nightlyRates.reduce((s, r) => s + r, 0) : args.nights * args.pricePerNight,
  );
  const servicesTotal = round2((args.services ?? []).reduce((sum, s) => sum + s.unitPrice * s.quantity, 0));
  const discountPercent = args.discountPercent ?? 0;
  const discountAmount = round2((roomTotal * discountPercent) / 100);
  const subtotal = round2(roomTotal - discountAmount + servicesTotal);
  const tax = round2(subtotal * args.taxRate);
  return {
    nights: args.nights,
    roomTotal,
    servicesTotal,
    discountPercent,
    discountAmount,
    subtotal,
    tax,
    total: round2(subtotal + tax),
  };
}

/** Re-derive totals when only the services part changes (room total and discount are snapshots). */
export function totalsFromParts(roomTotal: number, servicesTotal: number, taxRate: number, discountAmount = 0) {
  const rt = round2(roomTotal);
  const st = round2(servicesTotal);
  const da = round2(discountAmount);
  const subtotal = round2(rt - da + st);
  const tax = round2(subtotal * taxRate);
  return { roomTotal: rt, servicesTotal: st, discountAmount: da, subtotal, tax, total: round2(subtotal + tax) };
}
