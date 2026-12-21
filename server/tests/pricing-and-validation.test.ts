import { describe, expect, it } from 'vitest';
import { nightsBetween, rangesOverlap, todayISO } from '../src/lib/dates.js';
import { computeQuote } from '../src/lib/pricing.js';
import { createBookingSchema, roomSearchSchema, signupSchema } from '../src/schemas/index.js';

const ROOM = '3f2b6d8e-5b1e-4c55-9d0e-0a1b2c3d4e5f';
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('computeQuote', () => {
  it('calculates nights × rate + services + tax', () => {
    const q = computeQuote({
      nights: 3,
      pricePerNight: 100,
      services: [{ serviceId: 's1', quantity: 2, unitPrice: 15 }],
      taxRate: 0.1,
    });
    expect(q.roomTotal).toBe(300);
    expect(q.servicesTotal).toBe(30);
    expect(q.tax).toBe(33);
    expect(q.total).toBe(363);
  });

  it('rounds to cents', () => {
    expect(computeQuote({ nights: 1, pricePerNight: 99.99, taxRate: 0.07 }).total).toBe(106.99);
  });
});

describe('date overlap rule (mirrors the DB exclusion constraint)', () => {
  it('rejects overlapping ranges', () => {
    expect(rangesOverlap('2027-01-10', '2027-01-15', '2027-01-12', '2027-01-18')).toBe(true);
    expect(rangesOverlap('2027-01-10', '2027-01-15', '2027-01-10', '2027-01-15')).toBe(true);
    expect(rangesOverlap('2027-01-10', '2027-01-15', '2027-01-11', '2027-01-12')).toBe(true);
  });
  it('allows back-to-back stays (check-out day = next check-in day)', () => {
    expect(rangesOverlap('2027-01-10', '2027-01-15', '2027-01-15', '2027-01-20')).toBe(false);
  });
  it('counts nights', () => {
    expect(nightsBetween('2027-01-10', '2027-01-15')).toBe(5);
  });
});

describe('booking validation', () => {
  const t = todayISO();

  it('accepts a valid future stay', () => {
    expect(createBookingSchema.safeParse({ roomId: ROOM, checkIn: addDays(t, 1), checkOut: addDays(t, 3) }).success).toBe(true);
  });
  it('rejects check-out not after check-in', () => {
    const r = createBookingSchema.safeParse({ roomId: ROOM, checkIn: addDays(t, 2), checkOut: addDays(t, 2) });
    expect(r.success).toBe(false);
  });
  it('rejects past check-in dates', () => {
    const r = createBookingSchema.safeParse({ roomId: ROOM, checkIn: addDays(t, -1), checkOut: addDays(t, 2) });
    expect(r.success).toBe(false);
  });
  it('requires both search dates or neither', () => {
    expect(roomSearchSchema.safeParse({ checkIn: addDays(t, 1) }).success).toBe(false);
    expect(roomSearchSchema.safeParse({}).success).toBe(true);
  });
  it('rejects weak passwords on signup', () => {
    expect(signupSchema.safeParse({ fullName: 'Ada L', email: 'a@b.co', password: 'short' }).success).toBe(false);
  });
});

describe('allowed site addresses (CORS)', () => {
  it('trims spaces and trailing slashes, and supports several sites', async () => {
    const { parseOrigins } = await import('../src/lib/origins.js');
    expect(parseOrigins('https://app.vercel.app/')).toEqual(['https://app.vercel.app']);
    expect(parseOrigins(' https://a.com , https://b.com/ ,')).toEqual(['https://a.com', 'https://b.com']);
  });
});
