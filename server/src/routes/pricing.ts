import { Router } from 'express';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler, badRequest, conflict, notFound } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  discountCodeSchema,
  discountCodeUpdateSchema,
  idParamSchema,
  priceRuleSchema,
  priceRuleUpdateSchema,
} from '../schemas/index.js';

export const pricingRouter = Router();
pricingRouter.use(requireAuth, requireRole('admin'));

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

const ruleRow = (i: Record<string, any>) => ({
  ...(i.name !== undefined && { name: i.name }),
  ...(i.percentChange !== undefined && { percent_change: i.percentChange }),
  ...(i.startDate !== undefined && { start_date: i.startDate }),
  ...(i.endDate !== undefined && { end_date: i.endDate }),
  ...(i.daysOfWeek !== undefined && { days_of_week: i.daysOfWeek?.length ? i.daysOfWeek : null }),
  ...(i.roomType !== undefined && { room_type: i.roomType }),
  ...(i.isActive !== undefined && { is_active: i.isActive }),
});

const codeRow = (i: Record<string, any>) => ({
  ...(i.code !== undefined && { code: i.code }),
  ...(i.description !== undefined && { description: i.description }),
  ...(i.percentOff !== undefined && { percent_off: i.percentOff }),
  ...(i.validFrom !== undefined && { valid_from: i.validFrom }),
  ...(i.validUntil !== undefined && { valid_until: i.validUntil }),
  ...(i.maxUses !== undefined && { max_uses: i.maxUses }),
  ...(i.isActive !== undefined && { is_active: i.isActive }),
});

function mapError(error: { code?: string; message: string }): never {
  if (error.code === UNIQUE_VIOLATION) throw conflict('That code already exists');
  if (error.code === CHECK_VIOLATION) throw badRequest('Those values are not allowed. Check the dates and percentages');
  throw new AppError(500, error.message);
}

// ---- seasonal price rules ------------------------------------------------
pricingRouter.get(
  '/rules',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabase.from('price_rules').select('*').order('created_at', { ascending: false });
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

pricingRouter.post(
  '/rules',
  validate(priceRuleSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('price_rules').insert(ruleRow(req.body)).select('*').single();
    if (error) mapError(error);
    send(res, data, 201);
  }),
);

pricingRouter.patch(
  '/rules/:id',
  validate(idParamSchema, 'params'),
  validate(priceRuleUpdateSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('price_rules').update(ruleRow(req.body)).eq('id', req.params.id).select('*').maybeSingle();
    if (error) mapError(error);
    if (!data) throw notFound('Rule not found');
    send(res, data);
  }),
);

pricingRouter.delete(
  '/rules/:id',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('price_rules').delete().eq('id', req.params.id).select('id').maybeSingle();
    if (error) mapError(error);
    if (!data) throw notFound('Rule not found');
    res.status(204).end();
  }),
);

// ---- discount codes ------------------------------------------------------
pricingRouter.get(
  '/codes',
  asyncHandler(async (_req, res) => {
    const { data, error } = await supabase.from('discount_codes').select('*').order('created_at', { ascending: false });
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

pricingRouter.post(
  '/codes',
  validate(discountCodeSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('discount_codes').insert(codeRow(req.body)).select('*').single();
    if (error) mapError(error);
    send(res, data, 201);
  }),
);

pricingRouter.patch(
  '/codes/:id',
  validate(idParamSchema, 'params'),
  validate(discountCodeUpdateSchema),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('discount_codes').update(codeRow(req.body)).eq('id', req.params.id).select('*').maybeSingle();
    if (error) mapError(error);
    if (!data) throw notFound('Code not found');
    send(res, data);
  }),
);

pricingRouter.delete(
  '/codes/:id',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase.from('discount_codes').delete().eq('id', req.params.id).select('id').maybeSingle();
    if (error) mapError(error);
    if (!data) throw notFound('Code not found');
    res.status(204).end();
  }),
);
