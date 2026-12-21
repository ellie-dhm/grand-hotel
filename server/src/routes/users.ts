import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler, badRequest, conflict, forbidden, notFound } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  guestCreateSchema,
  idParamSchema,
  profileUpdateSchema,
  staffCreateSchema,
  userListQuerySchema,
  userUpdateSchema,
} from '../schemas/index.js';
import { BOOKING_SELECT } from '../services/bookings.js';

export const usersRouter = Router();
usersRouter.use(requireAuth);

const FIELDS = 'id, email, full_name, phone, role, created_at';

/** camelCase body → snake_case columns (only the keys that were sent) */
function toRow(b: { fullName?: string; phone?: string | null; role?: string }) {
  const row: Record<string, unknown> = {};
  if (b.fullName !== undefined) row.full_name = b.fullName;
  if (b.phone !== undefined) row.phone = b.phone;
  if (b.role !== undefined) row.role = b.role;
  return row;
}

async function insertProfile(row: Record<string, unknown>) {
  const { data, error } = await supabase.from('profiles').insert(row).select(FIELDS).single();
  if (error) {
    if (error.code === '23505') throw conflict('An account with this email already exists');
    throw new AppError(500, error.message);
  }
  return data;
}

// ---- own profile ------------------------------------------------------------
usersRouter.patch(
  '/me',
  validate(profileUpdateSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('profiles').update(toRow(req.body)).eq('id', req.user!.id).select(FIELDS).single();
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

// ---- staff: search guests ---------------------------------------------------
// Receptionists only ever see guests; admins can filter any role.
usersRouter.get(
  '/',
  requireRole('receptionist', 'admin'),
  validate(userListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { q, role } = req.query as { q?: string; role?: string };
    let query: any = supabase.from('profiles').select(FIELDS).order('created_at', { ascending: false }).limit(200);

    const effectiveRole = req.user!.role === 'admin' ? role : 'guest';
    if (effectiveRole) query = query.eq('role', effectiveRole);

    if (q) {
      // strip characters that carry meaning inside a PostgREST filter string
      const s = q.replace(/[,()%*\\"']/g, ' ').trim();
      if (s) query = query.or(`full_name.ilike.%${s}%,email.ilike.%${s}%`);
    }

    const { data, error } = await query;
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

// Walk-in guest created at the front desk (no usable password; they can use "forgot password" later)
usersRouter.post(
  '/guests',
  requireRole('receptionist', 'admin'),
  validate(guestCreateSchema),
  asyncHandler(async (req, res) => {
    const { fullName, email, phone } = req.body;
    const password_hash = await bcrypt.hash(randomBytes(24).toString('hex'), 10);
    const user = await insertProfile({ email, full_name: fullName, phone: phone ?? null, password_hash, role: 'guest' });
    send(res, user, 201);
  }),
);

// ---- admin: staff management ------------------------------------------------
usersRouter.post(
  '/staff',
  requireRole('admin'),
  validate(staffCreateSchema),
  asyncHandler(async (req, res) => {
    const { fullName, email, password, phone, role } = req.body;
    const password_hash = await bcrypt.hash(password, 12);
    const user = await insertProfile({ email, full_name: fullName, phone: phone ?? null, password_hash, role });
    send(res, user, 201);
  }),
);

// Guest profile + full booking history
usersRouter.get(
  '/:id',
  requireRole('receptionist', 'admin'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { data: user, error } = await supabase.from('profiles').select(FIELDS).eq('id', req.params.id).maybeSingle();
    if (error) throw new AppError(500, error.message);
    if (!user) throw notFound('User not found');
    if (req.user!.role !== 'admin' && user.role !== 'guest') throw forbidden();

    const { data: bookings } = await supabase
      .from('bookings')
      .select(BOOKING_SELECT)
      .eq('guest_id', req.params.id)
      .order('check_in', { ascending: false });
    send(res, { ...user, bookings: bookings ?? [] });
  }),
);

usersRouter.patch(
  '/:id',
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  validate(userUpdateSchema),
  asyncHandler(async (req, res) => {
    if (req.params.id === req.user!.id && req.body.role && req.body.role !== req.user!.role) {
      throw badRequest('You cannot change your own role');
    }
    const { data, error } = await supabase.from('profiles').update(toRow(req.body)).eq('id', req.params.id).select(FIELDS).maybeSingle();
    if (error) throw new AppError(500, error.message);
    if (!data) throw notFound('User not found');
    send(res, data);
  }),
);

usersRouter.delete(
  '/:id',
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    if (req.params.id === req.user!.id) throw badRequest('You cannot delete your own account');
    const { error } = await supabase.from('profiles').delete().eq('id', req.params.id);
    if (error) {
      if (error.code === '23503') throw conflict('This user has bookings and cannot be deleted');
      throw new AppError(500, error.message);
    }
    res.status(204).end();
  }),
);
