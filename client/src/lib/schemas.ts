import { z } from 'zod';
import { todayISO } from './format';

// These mirror server/src/schemas/index.ts so a form never accepts something the API will refuse.

export const roomTypes = ['single', 'double', 'twin', 'suite', 'family', 'deluxe'] as const;
export const roomStatuses = ['available', 'occupied', 'cleaning', 'maintenance'] as const;
export const serviceCategories = ['room_service', 'laundry', 'spa', 'other'] as const;

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number');
const optionalPhone = z.union([phone, z.literal('')]).optional();

/** Shared date rules: no past check-in, check-out strictly after check-in. */
function checkDates(
  v: { checkIn?: string; checkOut?: string },
  ctx: z.RefinementCtx,
) {
  const { checkIn, checkOut } = v;
  if (!checkIn && !checkOut) return;
  if (!checkIn) ctx.addIssue({ code: 'custom', path: ['checkIn'], message: 'Choose a check-in date' });
  if (!checkOut) ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'Choose a check-out date' });
  if (!checkIn || !checkOut) return;
  if (checkIn < todayISO()) ctx.addIssue({ code: 'custom', path: ['checkIn'], message: 'Check-in cannot be in the past' });
  if (checkOut <= checkIn) ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'Check-out must be after check-in' });
}

/** Both dates required (booking, modify, walk-in). */
export const dateRangeSchema = z
  .object({ checkIn: z.string(), checkOut: z.string() })
  .superRefine((v, ctx) => {
    if (!v.checkIn && !v.checkOut) {
      ctx.addIssue({ code: 'custom', path: ['checkIn'], message: 'Choose a check-in date' });
      ctx.addIssue({ code: 'custom', path: ['checkOut'], message: 'Choose a check-out date' });
      return;
    }
    checkDates(v, ctx);
  });

/** Room search: dates optional, but if one is given both are needed. */
export const searchSchema = z
  .object({
    checkIn: z.string().optional(),
    checkOut: z.string().optional(),
    guests: z.number().int().min(1, 'At least 1 guest').max(10, 'At most 10 guests').optional(),
    type: z.enum(roomTypes).optional(),
    minPrice: z.number().min(0, 'Price cannot be negative').optional(),
    maxPrice: z.number().min(0, 'Price cannot be negative').optional(),
  })
  .superRefine((v, ctx) => {
    checkDates(v, ctx);
    if (v.minPrice !== undefined && v.maxPrice !== undefined && v.minPrice > v.maxPrice) {
      ctx.addIssue({ code: 'custom', path: ['minPrice'], message: 'Min price cannot exceed max price' });
    }
  });

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(1, 'Enter your password'),
});

export const signupSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Name is too short').max(100),
    email: z.string().trim().toLowerCase().email('Enter a valid email'),
    phone: optionalPhone,
    password: z
      .string()
      .min(8, 'At least 8 characters')
      .regex(/[A-Za-z]/, 'Include a letter')
      .regex(/\d/, 'Include a number'),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export const roomFormSchema = z.object({
  number: z.string().trim().min(1, 'Enter a room number').max(10),
  name: z.string().trim().min(2, 'Name is too short').max(100),
  type: z.enum(roomTypes),
  description: z.string().trim().max(2000),
  pricePerNight: z
    .number({ invalid_type_error: 'Enter a price' })
    .positive('Price must be greater than 0')
    .max(100000),
  capacity: z
    .number({ invalid_type_error: 'Enter a capacity' })
    .int('Whole numbers only')
    .min(1, 'At least 1')
    .max(10, 'At most 10'),
  status: z.enum(roomStatuses),
});

export const serviceFormSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(100),
  category: z.enum(serviceCategories),
  description: z.string().trim().max(500),
  price: z.number({ invalid_type_error: 'Enter a price' }).min(0, 'Price cannot be negative').max(100000),
});

export const staffFormSchema = z.object({
  fullName: z.string().trim().min(2, 'Name is too short').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  phone: optionalPhone,
  role: z.enum(['receptionist', 'admin']),
  password: z
    .string()
    .min(8, 'At least 8 characters')
    .regex(/[A-Za-z]/, 'Include a letter')
    .regex(/\d/, 'Include a number'),
});

export const walkInGuestSchema = z.object({
  fullName: z.string().trim().min(2, 'Name is too short').max(100),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  phone: optionalPhone,
});

// ---- image upload rules (same limits as the server) ----
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGE_MAX_COUNT = 10;

export const reviewFormSchema = z.object({
  rating: z.number({ invalid_type_error: 'Choose a rating' }).int().min(1, 'Choose 1 to 5 stars').max(5, 'Choose 1 to 5 stars'),
  comment: z.string().trim().max(1000, 'Keep your review under 1000 characters'),
});

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const dateOrEmpty = z.string().refine((v) => v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v), 'Use a valid date');

export const priceRuleFormSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is too short').max(80),
    percentChange: z
      .number({ invalid_type_error: 'Enter a percentage' })
      .min(-90, 'At most 90% off')
      .max(500, 'At most 500% more')
      .refine((n) => n !== 0, 'Percentage cannot be 0'),
    startDate: dateOrEmpty,
    endDate: dateOrEmpty,
    daysOfWeek: z.array(z.number().int().min(0).max(6)),
    roomType: z.string(),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, {
    message: 'End date must be on or after the start date',
    path: ['endDate'],
  })
  .refine((v) => v.startDate || v.endDate || v.daysOfWeek.length > 0, {
    message: 'Choose dates or days of the week, otherwise the rule would change every price',
    path: ['startDate'],
  });

export const discountFormSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,20}$/, 'Use 3-20 letters, numbers, - or _'),
    description: z.string().trim().max(200),
    percentOff: z.number({ invalid_type_error: 'Enter a percentage' }).gt(0, 'Must be above 0').max(100, 'Cannot exceed 100'),
    validFrom: dateOrEmpty,
    validUntil: dateOrEmpty,
    maxUses: z.number().int().min(1, 'At least 1').nullable(),
  })
  .refine((v) => !v.validFrom || !v.validUntil || v.validUntil >= v.validFrom, {
    message: 'End date must be on or after the start date',
    path: ['validUntil'],
  });
