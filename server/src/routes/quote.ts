import { Router } from 'express';
import { env } from '../config/env.js';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { nightsBetween } from '../lib/dates.js';
import { AppError, asyncHandler, badRequest, notFound } from '../lib/errors.js';
import { computeQuote } from '../lib/pricing.js';
import { lookupDiscount, ratesForStay } from '../services/pricing.js';
import { validate } from '../middleware/validate.js';
import { createBookingSchema } from '../schemas/index.js';

export const quoteRouter = Router();

// POST /api/quote — public. Same inputs as creating a booking, but writes nothing.
// Returns the exact price the booking would get, and whether the room is still free.
quoteRouter.post(
  '/',
  validate(createBookingSchema),
  asyncHandler(async (req, res) => {
    const { roomId, checkIn, checkOut, services, discountCode } = req.body as {
      discountCode?: string;
      roomId: string;
      checkIn: string;
      checkOut: string;
      services: { serviceId: string; quantity: number }[];
    };

    const { data: room } = await supabase
      .from('rooms')
      .select('id, type, price_per_night, is_active')
      .eq('id', roomId)
      .maybeSingle();
    if (!room || !room.is_active) throw notFound('Room not found');

    let quoteServices: { serviceId: string; quantity: number; unitPrice: number }[] = [];
    if (services.length) {
      const ids = [...new Set(services.map((s) => s.serviceId))];
      const { data: rows } = await supabase.from('services').select('id, price').in('id', ids).eq('is_active', true);
      const price = new Map((rows ?? []).map((r) => [r.id as string, Number(r.price)]));
      if (price.size !== ids.length) throw badRequest('One or more services are not available');
      quoteServices = services.map((s) => ({ ...s, unitPrice: price.get(s.serviceId)! }));
    }

    // A bad code must not block the price: show the price without it and say why.
    let discountError: string | null = null;
    let discount: { code: string; percentOff: number } | null = null;
    if (discountCode) {
      try {
        discount = await lookupDiscount(discountCode);
      } catch (e) {
        if (e instanceof AppError && e.status === 400) discountError = e.message;
        else throw e;
      }
    }

    const nightly = await ratesForStay(room, checkIn, checkOut);
    const quote = computeQuote({
      nights: nightsBetween(checkIn, checkOut),
      pricePerNight: Number(room.price_per_night),
      nightlyRates: nightly.map((n) => n.rate),
      services: quoteServices,
      taxRate: env.TAX_RATE,
      discountPercent: discount?.percentOff ?? 0,
    });

    const { data: free, error } = await supabase.rpc('search_available_rooms', {
      p_check_in: checkIn,
      p_check_out: checkOut,
    });
    if (error) throw new AppError(500, error.message);
    const available = ((free ?? []) as { id: string }[]).some((r) => r.id === roomId);

    send(res, {
      quote,
      nightly,
      discountCode: discount?.code ?? null,
      discountError,
      taxRate: env.TAX_RATE,
      available,
    });
  }),
);
