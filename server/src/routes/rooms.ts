import { Router } from 'express';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler, conflict, notFound } from '../lib/errors.js';
import { todayISO } from '../lib/dates.js';
import { attachRatings } from '../services/reviews.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  idParamSchema,
  roomInputSchema,
  roomSearchSchema,
  roomStatusSchema,
  roomUpdateSchema,
} from '../schemas/index.js';

export const roomsRouter = Router();

/** camelCase API input → snake_case columns */
function toRow(input: Record<string, any>) {
  const { pricePerNight, ...rest } = input;
  return { ...rest, ...(pricePerNight !== undefined && { price_per_night: pricePerNight }) };
}

// GET /api/rooms — public search. With dates: only rooms free for ALL nights of the stay.
roomsRouter.get(
  '/',
  validate(roomSearchSchema, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.query as any;

    let query: any = q.checkIn
      ? supabase.rpc('search_available_rooms', { p_check_in: q.checkIn, p_check_out: q.checkOut })
      : supabase.from('rooms').select('*').eq('is_active', true).neq('status', 'maintenance');

    if (q.type) query = query.eq('type', q.type);
    if (q.capacity) query = query.gte('capacity', q.capacity);
    if (q.minPrice !== undefined) query = query.gte('price_per_night', q.minPrice);
    if (q.maxPrice !== undefined) query = query.lte('price_per_night', q.maxPrice);

    const { data, error } = await query.order('price_per_night', { ascending: true });
    if (error) throw new AppError(500, error.message);
    send(res, await attachRatings(data));
  }),
);

// GET /api/rooms/manage — staff view including maintenance/inactive rooms and live status
roomsRouter.get(
  '/manage',
  requireAuth,
  requireRole('receptionist', 'admin'),
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabase.from('rooms_live').select('*').order('number');
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

roomsRouter.get(
  '/:id',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('rooms').select('*').eq('id', req.params.id).eq('is_active', true).maybeSingle();
    if (error) throw new AppError(500, error.message);
    if (!data) throw notFound('Room not found');
    send(res, await attachRatings(data));
  }),
);

// ---- admin CRUD ---------------------------------------------------------
roomsRouter.post(
  '/',
  requireAuth,
  requireRole('admin'),
  validate(roomInputSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('rooms').insert(toRow(req.body)).select('*').single();
    if (error) {
      if (error.code === '23505') throw conflict(`Room number ${req.body.number} already exists`);
      throw new AppError(500, error.message);
    }
    send(res, data, 201);
  }),
);

roomsRouter.patch(
  '/:id',
  requireAuth,
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  validate(roomUpdateSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('rooms').update(toRow(req.body)).eq('id', req.params.id).select('*').maybeSingle();
    if (error) {
      if (error.code === '23505') throw conflict('Room number already exists');
      throw new AppError(500, error.message);
    }
    if (!data) throw notFound('Room not found');
    send(res, data);
  }),
);

// Receptionist/admin: e.g. mark a cleaned room available, or send one to maintenance
roomsRouter.patch(
  '/:id/status',
  requireAuth,
  requireRole('receptionist', 'admin'),
  validate(idParamSchema, 'params'),
  validate(roomStatusSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('rooms').update({ status: req.body.status }).eq('id', req.params.id).select('*').maybeSingle();
    if (error) throw new AppError(500, error.message);
    if (!data) throw notFound('Room not found');
    send(res, data);
  }),
);

// Soft delete: history stays intact. Blocked while the room has upcoming/in-house bookings.
roomsRouter.delete(
  '/:id',
  requireAuth,
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { count } = await supabase
      .from('bookings')
      .select('id', { count: 'exact', head: true })
      .eq('room_id', req.params.id)
      .in('status', ['confirmed', 'checked_in'])
      .gt('check_out', todayISO());
    if (count) throw conflict('This room has upcoming or current bookings and cannot be removed');

    const { error } = await supabase.from('rooms').update({ is_active: false }).eq('id', req.params.id);
    if (error) throw new AppError(500, error.message);
    res.status(204).end();
  }),
);
