import { env } from '../config/env.js';
import { supabase } from '../config/supabase.js';
import { nightsBetween, todayISO } from '../lib/dates.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import type { AuthUser } from '../lib/jwt.js';
import { computeQuote, totalsFromParts, type QuoteService } from '../lib/pricing.js';
import { lookupDiscount, ratesForStay } from './pricing.js';

const EXCLUSION_VIOLATION = '23P01'; // Postgres: exclusion_violation → overlapping dates
const DISCOUNT_REJECTED = 'DC001'; // raised by create_booking when a code ran out between quote and booking

export const BOOKING_SELECT = `
  *,
  room:rooms(id, number, name, type, images, price_per_night, status),
  review:reviews(id, rating, comment, created_at),
  guest:profiles!bookings_guest_id_fkey(id, full_name, email, phone),
  booking_services(id, quantity, unit_price, service:services(id, name, category))
`;

const isStaffRole = (u: AuthUser) => u.role === 'receptionist' || u.role === 'admin';

function mapDbError(error: { code?: string; message: string }): never {
  if (error.code === EXCLUSION_VIOLATION) {
    throw conflict('This room is no longer available for the selected dates');
  }
  if (error.code === DISCOUNT_REJECTED) {
    throw conflict('This discount code is no longer valid. Remove it and try again');
  }
  throw new AppError(500, error.message);
}

export async function getBookingOrThrow(id: string) {
  const { data, error } = await supabase.from('bookings').select(BOOKING_SELECT).eq('id', id).maybeSingle();
  if (error) throw new AppError(500, error.message);
  if (!data) throw notFound('Booking not found');
  return data as any;
}

/** Guests can only touch their own bookings; staff can touch any. */
export function assertCanAccess(booking: { guest_id: string }, user: AuthUser) {
  if (!isStaffRole(user) && booking.guest_id !== user.id) throw forbidden();
}

export async function createBooking(input: {
  guestId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  services: { serviceId: string; quantity: number }[];
  discountCode?: string;
  createdBy: string;
}) {
  const { data: room } = await supabase
    .from('rooms')
    .select('id, type, price_per_night, status, is_active')
    .eq('id', input.roomId)
    .maybeSingle();
  if (!room || !room.is_active) throw notFound('Room not found');
  if (room.status === 'maintenance') throw conflict('This room is currently unavailable');

  const { data: guest } = await supabase.from('profiles').select('id').eq('id', input.guestId).maybeSingle();
  if (!guest) throw notFound('Guest not found');

  // Snapshot service prices at booking time
  let quoteServices: QuoteService[] = [];
  if (input.services.length) {
    const ids = [...new Set(input.services.map((s) => s.serviceId))];
    const { data: rows } = await supabase.from('services').select('id, price').in('id', ids).eq('is_active', true);
    const priceById = new Map((rows ?? []).map((r) => [r.id as string, Number(r.price)]));
    if (priceById.size !== ids.length) throw badRequest('One or more services are not available');
    quoteServices = input.services.map((s) => ({
      serviceId: s.serviceId,
      quantity: s.quantity,
      unitPrice: priceById.get(s.serviceId)!,
    }));
  }

  const nights = nightsBetween(input.checkIn, input.checkOut);
  const discount = input.discountCode ? await lookupDiscount(input.discountCode) : null;
  const rates = await ratesForStay(room, input.checkIn, input.checkOut);
  const quote = computeQuote({
    nights,
    pricePerNight: Number(room.price_per_night),
    nightlyRates: rates.map((r) => r.rate),
    services: quoteServices,
    taxRate: env.TAX_RATE,
    discountPercent: discount?.percentOff ?? 0,
  });

  const { data, error } = await supabase.rpc('create_booking', {
    p: {
      guest_id: input.guestId,
      room_id: input.roomId,
      check_in: input.checkIn,
      check_out: input.checkOut,
      nights: quote.nights,
      room_total: quote.roomTotal,
      services_total: quote.servicesTotal,
      tax: quote.tax,
      total: quote.total,
      discount_code: discount?.code ?? null,
      discount_percent: quote.discountPercent,
      discount_amount: quote.discountAmount,
      created_by: input.createdBy,
      services: quoteServices.map((s) => ({
        service_id: s.serviceId,
        quantity: s.quantity,
        unit_price: s.unitPrice,
      })),
    },
  });
  if (error) mapDbError(error);

  return getBookingOrThrow((data as { id: string }).id);
}

export async function modifyBooking(id: string, user: AuthUser, checkIn: string, checkOut: string) {
  const booking = await getBookingOrThrow(id);
  assertCanAccess(booking, user);
  if (booking.status !== 'confirmed') throw conflict('Only confirmed bookings can be modified');
  if (!isStaffRole(user) && booking.check_in <= todayISO()) {
    throw conflict('Bookings can no longer be modified once the stay has started');
  }

  const nights = nightsBetween(checkIn, checkOut);
  const servicesTotal = (booking.booking_services as any[]).reduce(
    (sum, s) => sum + Number(s.unit_price) * s.quantity,
    0,
  );
  // New dates are priced with today's seasonal rules; the discount percentage stays the one the guest got.
  const rates = await ratesForStay(booking.room, checkIn, checkOut);
  const quote = computeQuote({
    nights,
    pricePerNight: Number(booking.room.price_per_night),
    nightlyRates: rates.map((r) => r.rate),
    services: [{ serviceId: 'existing', quantity: 1, unitPrice: servicesTotal }],
    taxRate: env.TAX_RATE,
    discountPercent: Number(booking.discount_percent ?? 0),
  });

  const { error } = await supabase
    .from('bookings')
    .update({
      check_in: checkIn,
      check_out: checkOut,
      nights: quote.nights,
      room_total: quote.roomTotal,
      services_total: quote.servicesTotal,
      discount_amount: quote.discountAmount,
      tax: quote.tax,
      total: quote.total,
    })
    .eq('id', id);
  if (error) mapDbError(error);

  return getBookingOrThrow(id);
}

export async function cancelBooking(id: string, user: AuthUser) {
  const booking = await getBookingOrThrow(id);
  assertCanAccess(booking, user);
  if (booking.status === 'cancelled') throw conflict('Booking is already cancelled');
  if (booking.status !== 'confirmed') throw conflict('Only confirmed bookings can be cancelled');
  if (!isStaffRole(user) && booking.check_in < todayISO()) {
    throw conflict('Past bookings cannot be cancelled');
  }

  // status leaves ('confirmed','checked_in') → the exclusion constraint no longer
  // covers this row, so the dates are immediately bookable again.
  const { error } = await supabase
    .from('bookings')
    .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
    .eq('id', id);
  if (error) mapDbError(error);

  return getBookingOrThrow(id);
}

export async function checkInBooking(id: string) {
  const booking = await getBookingOrThrow(id);
  if (booking.status !== 'confirmed') throw conflict('Only confirmed bookings can be checked in');
  const today = todayISO();
  if (booking.check_in > today) throw conflict(`Check-in opens on ${booking.check_in}`);
  if (booking.check_out <= today) throw conflict('This booking has already ended');
  if (booking.room.status !== 'available') {
    throw conflict(`Room ${booking.room.number} is not ready (status: ${booking.room.status})`);
  }

  const { error } = await supabase
    .from('bookings')
    .update({ status: 'checked_in', checked_in_at: new Date().toISOString() })
    .eq('id', id);
  if (error) mapDbError(error);
  return getBookingOrThrow(id);
}

export async function checkOutBooking(id: string) {
  const booking = await getBookingOrThrow(id);
  if (booking.status !== 'checked_in') throw conflict('Only checked-in guests can be checked out');

  const { error } = await supabase
    .from('bookings')
    .update({ status: 'checked_out', checked_out_at: new Date().toISOString() })
    .eq('id', id);
  if (error) mapDbError(error);
  return getBookingOrThrow(id);
}

// ---------- services attached to an existing booking ------------------------
async function recalcTotals(bookingId: string) {
  const { data: b } = await supabase.from('bookings').select('room_total, discount_amount').eq('id', bookingId).single();
  const { data: lines } = await supabase.from('booking_services').select('quantity, unit_price').eq('booking_id', bookingId);
  const servicesTotal = (lines ?? []).reduce((sum, l) => sum + Number(l.unit_price) * l.quantity, 0);
  const t = totalsFromParts(Number(b!.room_total), servicesTotal, env.TAX_RATE, Number(b!.discount_amount ?? 0));
  const { error } = await supabase
    .from('bookings')
    .update({ services_total: t.servicesTotal, tax: t.tax, total: t.total })
    .eq('id', bookingId);
  if (error) throw new AppError(500, error.message);
}

function assertActive(booking: { status: string }) {
  if (booking.status !== 'confirmed' && booking.status !== 'checked_in') {
    throw conflict('Services can only be changed on active bookings');
  }
}

export async function addServiceToBooking(id: string, user: AuthUser, serviceId: string, quantity: number) {
  const booking = await getBookingOrThrow(id);
  assertCanAccess(booking, user);
  assertActive(booking);

  const { data: svc } = await supabase.from('services').select('id, price').eq('id', serviceId).eq('is_active', true).maybeSingle();
  if (!svc) throw notFound('Service not found');

  const { error } = await supabase
    .from('booking_services')
    .insert({ booking_id: id, service_id: serviceId, quantity, unit_price: svc.price });
  if (error) throw new AppError(500, error.message);

  await recalcTotals(id);
  return getBookingOrThrow(id);
}

export async function removeServiceFromBooking(id: string, lineId: string, user: AuthUser) {
  const booking = await getBookingOrThrow(id);
  assertCanAccess(booking, user);
  assertActive(booking);
  if (!(booking.booking_services as any[]).some((l) => l.id === lineId)) throw notFound('Service line not found');

  const { error } = await supabase.from('booking_services').delete().eq('id', lineId).eq('booking_id', id);
  if (error) throw new AppError(500, error.message);

  await recalcTotals(id);
  return getBookingOrThrow(id);
}
