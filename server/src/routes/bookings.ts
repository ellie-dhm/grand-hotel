import { Router } from 'express';
import { supabase } from '../config/supabase.js';
import { send } from '../lib/camel.js';
import { AppError, asyncHandler, conflict, forbidden } from '../lib/errors.js';
import { isStaff, requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  addBookingServiceSchema,
  bookingListQuerySchema,
  bookingServiceParamsSchema,
  createBookingSchema,
  idParamSchema,
  updateBookingSchema,
} from '../schemas/index.js';
import {
  addServiceToBooking,
  assertCanAccess,
  BOOKING_SELECT,
  cancelBooking,
  checkInBooking,
  checkOutBooking,
  createBooking,
  getBookingOrThrow,
  modifyBooking,
  removeServiceFromBooking,
} from '../services/bookings.js';
import { buildInvoicePdf } from '../services/invoice.js';

export const bookingsRouter = Router();
bookingsRouter.use(requireAuth);

// Guest books for themself. Staff may pass guestId for walk-ins.
bookingsRouter.post(
  '/',
  validate(createBookingSchema),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { guestId, ...rest } = req.body;
    if (guestId && guestId !== user.id && !isStaff(user)) throw forbidden();

    const booking = await createBooking({
      ...rest,
      guestId: guestId ?? user.id,
      createdBy: user.id,
    });
    send(res, booking, 201);
  }),
);

// Guest dashboard: own history
bookingsRouter.get(
  '/mine',
  asyncHandler(async (req, res) => {
    const { data, error } = await supabase
      .from('bookings')
      .select(BOOKING_SELECT)
      .eq('guest_id', req.user!.id)
      .order('check_in', { ascending: false });
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

// Staff list with filters (arrivals, in-house, per guest…)
bookingsRouter.get(
  '/',
  requireRole('receptionist', 'admin'),
  validate(bookingListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { status, date, guestId } = req.query as any;
    let q: any = supabase.from('bookings').select(BOOKING_SELECT).order('check_in', { ascending: true });
    if (status) q = q.eq('status', status);
    if (guestId) q = q.eq('guest_id', guestId);
    if (date) q = q.lte('check_in', date).gt('check_out', date);
    const { data, error } = await q;
    if (error) throw new AppError(500, error.message);
    send(res, data);
  }),
);

bookingsRouter.get(
  '/:id',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const booking = await getBookingOrThrow(req.params.id);
    assertCanAccess(booking, req.user!);
    send(res, booking);
  }),
);

// Modify dates (re-validated, re-priced, re-checked for overlaps)
bookingsRouter.patch(
  '/:id',
  validate(idParamSchema, 'params'),
  validate(updateBookingSchema),
  asyncHandler(async (req, res) => {
    send(res, await modifyBooking(req.params.id, req.user!, req.body.checkIn, req.body.checkOut));
  }),
);

bookingsRouter.post(
  '/:id/cancel',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    send(res, await cancelBooking(req.params.id, req.user!));
  }),
);

// Add / remove services (room service, laundry, spa) on an active booking; totals are recalculated
bookingsRouter.post(
  '/:id/services',
  validate(idParamSchema, 'params'),
  validate(addBookingServiceSchema),
  asyncHandler(async (req, res) => {
    send(res, await addServiceToBooking(req.params.id, req.user!, req.body.serviceId, req.body.quantity), 201);
  }),
);

bookingsRouter.delete(
  '/:id/services/:lineId',
  validate(bookingServiceParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    send(res, await removeServiceFromBooking(req.params.id, req.params.lineId, req.user!));
  }),
);

// PDF invoice, available once the stay is completed
bookingsRouter.get(
  '/:id/invoice',
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    const booking = await getBookingOrThrow(req.params.id);
    assertCanAccess(booking, req.user!);
    if (booking.status !== 'checked_out') {
      throw conflict('An invoice is available once the guest has checked out');
    }
    const pdf = await buildInvoicePdf(booking);
    // Sent as JSON (base64) instead of a raw file: download managers such as IDM intercept
    // PDF responses and re-request them without the login header. The client rebuilds the PDF.
    res.json({
      data: { filename: `invoice-${booking.reference}.pdf`, base64: Buffer.from(pdf).toString('base64') },
    });
  }),
);

bookingsRouter.post(
  '/:id/check-in',
  requireRole('receptionist', 'admin'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    send(res, await checkInBooking(req.params.id));
  }),
);

bookingsRouter.post(
  '/:id/check-out',
  requireRole('receptionist', 'admin'),
  validate(idParamSchema, 'params'),
  asyncHandler(async (req, res) => {
    send(res, await checkOutBooking(req.params.id));
  }),
);
