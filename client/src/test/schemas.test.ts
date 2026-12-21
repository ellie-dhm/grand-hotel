import { describe, expect, it } from 'vitest';
import { addDays, nightsBetween, todayISO } from '../lib/format';
import { dateRangeSchema, roomFormSchema, searchSchema, signupSchema } from '../lib/schemas';

const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) =>
  r.success ? [] : r.error!.issues.map((i) => i.message);

describe('date validation (same rules as the server)', () => {
  const today = todayISO();

  it('accepts a normal future stay', () => {
    expect(dateRangeSchema.safeParse({ checkIn: addDays(today, 2), checkOut: addDays(today, 5) }).success).toBe(true);
  });

  it('accepts check-in today (walk-ins)', () => {
    expect(dateRangeSchema.safeParse({ checkIn: today, checkOut: addDays(today, 1) }).success).toBe(true);
  });

  it('rejects a check-in in the past', () => {
    const r = dateRangeSchema.safeParse({ checkIn: addDays(today, -1), checkOut: addDays(today, 2) });
    expect(messages(r)).toContain('Check-in cannot be in the past');
  });

  it('rejects a check-out on or before check-in', () => {
    const same = dateRangeSchema.safeParse({ checkIn: addDays(today, 3), checkOut: addDays(today, 3) });
    const before = dateRangeSchema.safeParse({ checkIn: addDays(today, 3), checkOut: addDays(today, 2) });
    expect(messages(same)).toContain('Check-out must be after check-in');
    expect(messages(before)).toContain('Check-out must be after check-in');
  });

  it('asks for both dates when they are empty', () => {
    expect(messages(dateRangeSchema.safeParse({ checkIn: '', checkOut: '' }))).toEqual([
      'Choose a check-in date',
      'Choose a check-out date',
    ]);
  });

  it('counts nights across a month end', () => {
    expect(nightsBetween('2027-01-30', '2027-02-02')).toBe(3);
  });
});

describe('search filters', () => {
  it('allows searching with no filters at all', () => {
    expect(searchSchema.safeParse({}).success).toBe(true);
  });
  it('requires both dates if one is given', () => {
    expect(messages(searchSchema.safeParse({ checkIn: addDays(todayISO(), 2) }))).toContain('Choose a check-out date');
  });
  it('rejects a minimum price above the maximum', () => {
    expect(messages(searchSchema.safeParse({ minPrice: 300, maxPrice: 100 }))).toContain('Min price cannot exceed max price');
  });
  it('rejects more than 10 guests', () => {
    expect(searchSchema.safeParse({ guests: 11 }).success).toBe(false);
  });
});

describe('forms', () => {
  it('signup needs a strong password that matches', () => {
    const base = { fullName: 'Ada Lovelace', email: 'ada@test.dev', phone: '' };
    expect(signupSchema.safeParse({ ...base, password: 'abcdefg1', confirmPassword: 'abcdefg1' }).success).toBe(true);
    expect(signupSchema.safeParse({ ...base, password: 'abcdefgh', confirmPassword: 'abcdefgh' }).success).toBe(false);
    expect(messages(signupSchema.safeParse({ ...base, password: 'abcdefg1', confirmPassword: 'abcdefg2' }))).toContain(
      'Passwords do not match',
    );
  });

  it('room form rejects a zero price and a blank number', () => {
    const r = roomFormSchema.safeParse({
      number: ' ', name: 'Cozy', type: 'single', description: '', pricePerNight: 0, capacity: 1, status: 'available',
    });
    expect(messages(r)).toEqual(expect.arrayContaining(['Enter a room number', 'Price must be greater than 0']));
  });
});
