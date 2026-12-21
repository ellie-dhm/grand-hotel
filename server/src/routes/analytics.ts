import { Router } from 'express';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { analyticsQuerySchema } from '../schemas/index.js';

export const analyticsRouter = Router();

const round1 = (n: number) => Math.round(n * 10) / 10;

// GET /api/analytics?from=YYYY-MM-DD&to=YYYY-MM-DD   (admin)
// One call feeds all three charts + the KPI row; the date range is the interactive filter.
analyticsRouter.get(
  '/',
  requireAuth,
  requireRole('admin'),
  validate(analyticsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { from, to } = req.query as { from: string; to: string };

    const [occupancy, revenue, byType, cancelled] = await Promise.all([
      supabase.rpc('analytics_occupancy', { p_from: from, p_to: to }),
      supabase.rpc('analytics_revenue_by_month', { p_from: from, p_to: to }),
      supabase.rpc('analytics_bookings_by_type', { p_from: from, p_to: to }),
      supabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'cancelled')
        .gte('check_in', from)
        .lte('check_in', to),
    ]);

    for (const r of [occupancy, revenue, byType, cancelled]) {
      if (r.error) throw new AppError(500, r.error.message);
    }

    const occ = (occupancy.data ?? []) as { rate: number }[];
    const rev = (revenue.data ?? []) as { revenue: number; bookings: number }[];

    send(res, {
      range: { from, to },
      summary: {
        totalRevenue: rev.reduce((s, r) => s + Number(r.revenue), 0),
        totalBookings: rev.reduce((s, r) => s + Number(r.bookings), 0),
        cancelledBookings: cancelled.count ?? 0,
        averageOccupancy: occ.length ? round1(occ.reduce((s, d) => s + Number(d.rate), 0) / occ.length) : 0,
      },
      occupancyOverTime: occupancy.data,
      revenueByMonth: revenue.data,
      bookingsByRoomType: byType.data,
    });
  }),
);
