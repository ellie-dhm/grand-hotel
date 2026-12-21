import { z } from 'zod';
import { isValidISODate, nightsBetween, todayISO } from '../lib/dates.js';

// ---------- primitives -------------------------------------------------
export const isoDate = z.string().refine(isValidISODate, 'Use a valid date (YYYY-MM-DD)');
const uuid = z.string().uuid();

/** check-in not in the past, check-out strictly after check-in. */
const withDateRules = <T extends z.ZodTypeAny>(schema: T) =>
  schema.superRefine((v: any, ctx) => {
    if (!v.checkIn || !v.checkOut) return;
    if (v.checkIn < todayISO())
      ctx.addIssue({ code: 'custom', path: ['checkIn'], message: 'Check-in cannot be in the past' });
    if (v.checkOut <= v.checkIn)
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'Check-out must be after check-in' });
  });

// ---------- auth -------------------------------------------------------
export const signupSchema = z.object({
  fullName: z.string().trim().min(2, 'Name is too short').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z
    .string()
    .min(8, 'At least 8 characters')
    .regex(/[A-Za-z]/, 'Include a letter')
    .regex(/\d/, 'Include a number'),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number')
    .optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Password is required'),
});

// ---------- rooms ------------------------------------------------------
export const roomTypes = ['single', 'double', 'twin', 'suite', 'family', 'deluxe'] as const;
export const roomStatuses = ['available', 'occupied', 'cleaning', 'maintenance'] as const;

export const roomSearchSchema = withDateRules(
  z
    .object({
      checkIn: isoDate.optional(),
      checkOut: isoDate.optional(),
      type: z.enum(roomTypes).optional(),
      minPrice: z.coerce.number().min(0).optional(),
      maxPrice: z.coerce.number().min(0).optional(),
      capacity: z.coerce.number().int().min(1).max(10).optional(),
    })
    .refine((v) => !!v.checkIn === !!v.checkOut, {
      message: 'Provide both check-in and check-out dates',
      path: ['checkOut'],
    })
    .refine((v) => v.minPrice === undefined || v.maxPrice === undefined || v.minPrice <= v.maxPrice, {
      message: 'Min price cannot exceed max price',
      path: ['minPrice'],
    }),
);

export const roomInputSchema = z.object({
  number: z.string().trim().min(1).max(10),
  name: z.string().trim().min(2).max(100),
  type: z.enum(roomTypes),
  description: z.string().trim().max(2000).default(''),
  pricePerNight: z.coerce.number().positive('Price must be greater than 0').max(100000),
  capacity: z.coerce.number().int().min(1).max(10),
  amenities: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
  images: z.array(z.string().url()).max(10).default([]),
  status: z.enum(roomStatuses).default('available'),
});
export const roomUpdateSchema = roomInputSchema.partial();
export const roomStatusSchema = z.object({ status: z.enum(roomStatuses) });

// ---------- bookings ---------------------------------------------------
const bookingServiceSchema = z.object({
  serviceId: uuid,
  quantity: z.coerce.number().int().min(1).max(50).default(1),
});

export const createBookingSchema = withDateRules(
  z.object({
    roomId: uuid,
    checkIn: isoDate,
    checkOut: isoDate,
    /** Staff only: book on behalf of a guest (walk-ins). */
    guestId: uuid.optional(),
    services: z.array(bookingServiceSchema).max(20).default([]),
    /** Optional promo code; case-insensitive. */
    discountCode: z.string().trim().toUpperCase().max(20).optional(),
  }),
);

export const updateBookingSchema = withDateRules(
  z.object({ checkIn: isoDate, checkOut: isoDate }),
);

export const bookingListQuerySchema = z.object({
  status: z.enum(['confirmed', 'checked_in', 'checked_out', 'cancelled']).optional(),
  date: isoDate.optional(), // bookings active on this date (arrivals/in-house)
  guestId: uuid.optional(),
});

export const idParamSchema = z.object({ id: uuid });

export const bookingServiceParamsSchema = z.object({ id: uuid, lineId: uuid });
export const addBookingServiceSchema = bookingServiceSchema;

// ---------- services ---------------------------------------------------
export const serviceCategories = ['room_service', 'laundry', 'spa', 'other'] as const;

export const serviceInputSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(100),
  category: z.enum(serviceCategories),
  description: z.string().trim().max(500).default(''),
  price: z.coerce.number().min(0, 'Price cannot be negative').max(100000),
  isActive: z.boolean().default(true),
});
export const serviceUpdateSchema = serviceInputSchema.partial();

// ---------- users ------------------------------------------------------
const userRoles = ['guest', 'receptionist', 'admin'] as const;

export const profileUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Name is too short').max(100).optional(),
    phone: signupSchema.shape.phone.or(z.null()),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const guestCreateSchema = z.object({
  fullName: signupSchema.shape.fullName,
  email: signupSchema.shape.email,
  phone: signupSchema.shape.phone,
});

export const staffCreateSchema = signupSchema.extend({ role: z.enum(['receptionist', 'admin']) });

export const userUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    phone: signupSchema.shape.phone.or(z.null()),
    role: z.enum(userRoles),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update' });

export const userListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  role: z.enum(userRoles).optional(),
});

// ---------- images -----------------------------------------------------
export const imageDeleteSchema = z.object({ url: z.string().url() });

// ---------- analytics --------------------------------------------------
export const analyticsQuerySchema = z
  .object({ from: isoDate, to: isoDate })
  .refine((v) => v.to >= v.from, { message: 'End date must be on or after the start date', path: ['to'] })
  .refine((v) => nightsBetween(v.from, v.to) <= 366, { message: 'Range cannot exceed 366 days', path: ['to'] });

export type CreateBookingInput = z.infer<typeof createBookingSchema>;


// ---------- reviews ----------------------------------------------------
export const reviewInputSchema = z.object({
  rating: z.coerce.number().int().min(1, 'Choose 1 to 5 stars').max(5, 'Choose 1 to 5 stars'),
  comment: z.string().trim().max(1000, 'Keep your review under 1000 characters').default(''),
});

// ---------- seasonal pricing & discount codes --------------------------
const priceRuleBase = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(80),
  percentChange: z.coerce
    .number()
    .min(-90, 'A rule can lower prices by 90% at most')
    .max(500, 'A rule can raise prices by 500% at most')
    .refine((n) => n !== 0, 'Percentage cannot be 0'),
  startDate: isoDate.nullish(),
  endDate: isoDate.nullish(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).max(7).nullish(),
  roomType: z.enum(roomTypes).nullish(),
  isActive: z.boolean().optional(),
});

export const priceRuleSchema = priceRuleBase
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'End date must be on or after the start date',
    path: ['endDate'],
  })
  .refine((v) => v.startDate || v.endDate || (v.daysOfWeek && v.daysOfWeek.length > 0), {
    message: 'Choose dates or days of the week, otherwise the rule would change every price',
    path: ['startDate'],
  });
export const priceRuleUpdateSchema = priceRuleBase.partial();

const discountBase = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,20}$/, 'Use 3-20 letters, numbers, - or _'),
  description: z.string().trim().max(200).default(''),
  percentOff: z.coerce.number().gt(0, 'Must be above 0').max(100, 'Cannot exceed 100'),
  validFrom: isoDate.nullish(),
  validUntil: isoDate.nullish(),
  maxUses: z.coerce.number().int().min(1).nullish(),
  isActive: z.boolean().optional(),
});
export const discountCodeSchema = discountBase.refine((v) => !v.validFrom || !v.validUntil || v.validUntil >= v.validFrom, {
  message: 'End date must be on or after the start date',
  path: ['validUntil'],
});
export const discountCodeUpdateSchema = discountBase.partial();
