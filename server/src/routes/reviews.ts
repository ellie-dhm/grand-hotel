import { Router } from 'express';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler, conflict, forbidden, notFound } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParamSchema, reviewInputSchema } from '../schemas/index.js';
import { publicName } from '../services/reviews.js';

export const reviewsRouter = Router();

// GET /api/rooms/:id/reviews — public, newest first. Only first name + last initial are exposed.
reviewsRouter.get(
  '/rooms/:id/reviews',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase
      .from('reviews')
      .select('id, rating, comment, created_at, guest:profiles!reviews_guest_id_fkey(full_name)')
      .eq('room_id', req.params.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw new AppError(500, error.message);
    send(
      res,
      ((data ?? []) as any[]).map((r) => ({
        id: r.id,
        rating: r.rating,
        comment: r.comment,
        created_at: r.created_at,
        guest_name: publicName(r.guest?.full_name),
      })),
    );
  }),
);

// POST /api/bookings/:id/review — the guest of a completed stay, once.
reviewsRouter.post(
  '/bookings/:id/review',
  requireAuth,
  validate(idParamSchema, 'params'),
  validate(reviewInputSchema),
  asyncHandler(async (req, res) => {
    const { data: booking, error: bErr } = await supabase
      .from('bookings')
      .select('id, guest_id, room_id, status')
      .eq('id', req.params.id)
      .maybeSingle();
    if (bErr) throw new AppError(500, bErr.message);
    if (!booking) throw notFound('Booking not found');
    const b = booking as any;
    if (b.guest_id !== req.user!.id) throw forbidden();
    if (b.status !== 'checked_out') throw conflict('You can review a stay after check-out');

    const { data, error } = await supabase
      .from('reviews')
      .insert({
        booking_id: b.id,
        room_id: b.room_id,
        guest_id: b.guest_id,
        rating: req.body.rating,
        comment: req.body.comment,
      })
      .select('id, rating, comment, created_at')
      .single();
    if (error) {
      if (error.code === '23505') throw conflict('You already reviewed this stay');
      if (error.code === 'RV002') throw conflict('You can review a stay after check-out');
      throw new AppError(500, error.message);
    }
    send(res, data, 201);
  }),
);

// DELETE /api/reviews/:id — admin moderation
reviewsRouter.delete(
  '/reviews/:id',
  requireAuth,
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('reviews').delete().eq('id', req.params.id).select('id').maybeSingle();
    if (error) throw new AppError(500, error.message);
    if (!data) throw notFound('Review not found');
    res.status(204).end();
  }),
);
