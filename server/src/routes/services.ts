import { Router } from 'express';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler, notFound } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParamSchema, serviceInputSchema, serviceUpdateSchema } from '../schemas/index.js';

export const servicesRouter = Router();

const toRow = ({ isActive, ...rest }: Record<string, any>) => ({
  ...rest,
  ...(isActive !== undefined && { is_active: isActive }),
});

// Public: active services guests can add to a booking
servicesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabase
      .from('services')
      .select('*')
      .eq('is_active', true)
      .order('category')
      .order('name');
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

// Admin: everything, including deactivated services
servicesRouter.get(
  '/manage',
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabase.from('services').select('*').order('category').order('name');
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

servicesRouter.post(
  '/',
  requireAuth,
  requireRole('admin'),
  validate(serviceInputSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('services').insert(toRow(req.body)).select('*').single();
    if (error) throw new AppError(500, error.message);
    send(res, data, 201);
  }),
);

servicesRouter.patch(
  '/:id',
  requireAuth,
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  validate(serviceUpdateSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('services').update(toRow(req.body)).eq('id', req.params.id).select('*').maybeSingle();
    if (error) throw new AppError(500, error.message);
    if (!data) throw notFound('Service not found');
    send(res, data);
  }),
);

// Soft delete: past bookings keep their service lines and price snapshots.
servicesRouter.delete(
  '/:id',
  requireAuth,
  requireRole('admin'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('services').update({ is_active: false }).eq('id', req.params.id).select('id').maybeSingle();
    if (error) throw new AppError(500, error.message);
    if (!data) throw notFound('Service not found');
    res.status(204).end();
  }),
);
