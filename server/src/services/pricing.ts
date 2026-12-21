import { supabase } from '../config/supabase.js';
import { todayISO } from '../lib/dates.js';
import { AppError, badRequest } from '../lib/errors.js';
import { nightlyRates, type NightlyRate, type PriceRule } from '../lib/pricing.js';

/** Active seasonal rules, in the shape the pure pricing code uses. */
export async function loadActiveRules(): Promise<PriceRule[]> {
  const { data, error } = await supabase.from('price_rules').select('*').eq('is_active', true);
  if (error) throw new AppError(500, error.message);
  return ((data ?? []) as any[]).map((r) => ({
    id: r.id,
    name: r.name,
    percentChange: Number(r.percent_change),
    startDate: r.start_date,
    endDate: r.end_date,
    daysOfWeek: r.days_of_week,
    roomType: r.room_type,
  }));
}

export async function ratesForStay(room: { price_per_night: number | string; type?: string }, checkIn: string, checkOut: string): Promise<NightlyRate[]> {
  return nightlyRates({
    basePrice: Number(room.price_per_night),
    roomType: room.type ?? '',
    checkIn,
    checkOut,
    rules: await loadActiveRules(),
  });
}

/**
 * Check a discount code today. Returns the percentage, or throws a 400 the guest can read.
 * (The database re-checks atomically when the booking is created, so two people
 * cannot both use the last use of a code.)
 */
export async function lookupDiscount(code: string): Promise<{ code: string; percentOff: number }> {
  const clean = code.trim().toUpperCase();
  const { data, error } = await supabase.from('discount_codes').select('*').eq('code', clean).maybeSingle();
  if (error) throw new AppError(500, error.message);
  const today = todayISO();
  const d = data as any;
  const valid =
    d &&
    d.is_active &&
    (!d.valid_from || today >= d.valid_from) &&
    (!d.valid_until || today <= d.valid_until) &&
    (d.max_uses == null || d.used_count < d.max_uses);
  if (!valid) throw badRequest('This discount code is invalid or has expired');
  return { code: d.code, percentOff: Number(d.percent_off) };
}
