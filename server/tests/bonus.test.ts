import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/config/supabase.js', async () => ({
  supabase: (await import('./helpers/fakeSupabase.js')).fake,
}));

import { createApp } from '../src/app.js';
import { computeQuote, nightlyRates, totalsFromParts, type PriceRule } from '../src/lib/pricing.js';
import { publicName } from '../src/services/reviews.js';
import { db } from './helpers/fakeSupabase.js';
import { addDays, asAdmin, asGuest, asOtherGuest, asStaff, bookingRow, IDS } from './helpers/fixtures.js';

const app = createApp();
beforeEach(() => {
  db.reset();
});

const rule = (over: Partial<PriceRule>): PriceRule => ({
  name: 'Rule',
  percentChange: 10,
  startDate: null,
  endDate: null,
  daysOfWeek: null,
  roomType: null,
  ...over,
});

describe('seasonal pricing (pure)', () => {
  // 2026-12-17 is a Thursday
  const weekend = rule({ name: 'Weekend', percentChange: 15, daysOfWeek: [5, 6] });
  const peak = rule({ name: 'Peak', percentChange: 30, startDate: '2026-12-20', endDate: '2027-01-05' });

  it('prices each night on its own: only Fri and Sat get the weekend rate', () => {
    const n = nightlyRates({ basePrice: 100, roomType: 'double', checkIn: '2026-12-17', checkOut: '2026-12-20', rules: [weekend] });
    expect(n.map((x) => x.rate)).toEqual([100, 115, 115]);
    expect(n.map((x) => x.date)).toEqual(['2026-12-17', '2026-12-18', '2026-12-19']);
  });

  it('check-out night is not charged', () => {
    const n = nightlyRates({ basePrice: 100, roomType: 'double', checkIn: '2026-12-17', checkOut: '2026-12-18', rules: [weekend] });
    expect(n).toHaveLength(1);
  });

  it('a season rule includes both its first and last day', () => {
    const n = nightlyRates({ basePrice: 100, roomType: 'double', checkIn: '2026-12-19', checkOut: '2026-12-21', rules: [peak] });
    expect(n.map((x) => x.rate)).toEqual([100, 130]);
    const last = nightlyRates({ basePrice: 100, roomType: 'double', checkIn: '2027-01-05', checkOut: '2027-01-06', rules: [peak] });
    expect(last[0].rate).toBe(130);
  });

  it('rules matching the same night add up', () => {
    // Saturday 26 Dec is in the peak season AND a weekend: +30% +15%
    const [night] = nightlyRates({ basePrice: 100, roomType: 'double', checkIn: '2026-12-26', checkOut: '2026-12-27', rules: [weekend, peak] });
    expect(night.rate).toBe(145);
    expect(night.rules).toEqual(['Weekend', 'Peak']);
  });

  it('a rule for one room type leaves other types alone', () => {
    const suiteOnly = rule({ percentChange: 50, daysOfWeek: [5], roomType: 'suite' });
    const args = { basePrice: 100, checkIn: '2026-12-18', checkOut: '2026-12-19', rules: [suiteOnly] };
    expect(nightlyRates({ ...args, roomType: 'suite' })[0].rate).toBe(150);
    expect(nightlyRates({ ...args, roomType: 'single' })[0].rate).toBe(100);
  });

  it('never goes below 10% of the base price', () => {
    const crash = [rule({ percentChange: -90, daysOfWeek: [5] }), rule({ percentChange: -90, daysOfWeek: [5] })];
    expect(nightlyRates({ basePrice: 100, roomType: 'x', checkIn: '2026-12-18', checkOut: '2026-12-19', rules: crash })[0].rate).toBe(10);
  });

  it('totals use the nightly rates, the discount on accommodation only, and tax after the discount', () => {
    const q = computeQuote({
      nights: 2,
      pricePerNight: 100,
      nightlyRates: [100, 115],
      services: [{ serviceId: 's', quantity: 1, unitPrice: 20 }],
      taxRate: 0.1,
      discountPercent: 10,
    });
    expect(q.roomTotal).toBe(215);
    expect(q.discountAmount).toBe(21.5);
    expect(q.subtotal).toBe(213.5); // 215 - 21.5 + 20
    expect(q.tax).toBe(21.35);
    expect(q.total).toBe(234.85);
  });

  it('adding a service later keeps the discount', () => {
    expect(totalsFromParts(215, 20, 0.1, 21.5).total).toBe(234.85);
  });

  it('no rules and no code gives exactly the old nights × rate price', () => {
    expect(computeQuote({ nights: 3, pricePerNight: 100, taxRate: 0.1 }).total).toBe(330);
  });
});

describe('POST /api/quote with a code', () => {
  const body = { roomId: IDS.room, checkIn: addDays(10), checkOut: addDays(12), services: [] as unknown[] };
  beforeEach(() => {
    db.on('rooms', { data: { id: IDS.room, type: 'double', price_per_night: 100, is_active: true } });
    db.onRpc('search_available_rooms', { data: [{ id: IDS.room }] });
  });

  it('applies a valid code', async () => {
    db.on('discount_codes', { data: { code: 'WELCOME10', percent_off: 10, is_active: true, valid_from: null, valid_until: null, max_uses: null, used_count: 0 } });
    const res = await request(app).post('/api/quote').send({ ...body, discountCode: 'welcome10' });
    expect(res.status).toBe(200);
    expect(res.body.data.discountCode).toBe('WELCOME10');
    expect(res.body.data.quote.discountAmount).toBe(20);
    expect(res.body.data.nightly).toHaveLength(2);
  });

  it('still returns the price, with a message, when the code is bad', async () => {
    db.on('discount_codes', { data: null });
    const res = await request(app).post('/api/quote').send({ ...body, discountCode: 'NOPE' });
    expect(res.status).toBe(200);
    expect(res.body.data.discountError).toMatch(/invalid or has expired/);
    expect(res.body.data.quote.discountAmount).toBe(0);
  });

  it('refuses a code that ran out of uses', async () => {
    db.on('discount_codes', { data: { code: 'FULL', percent_off: 10, is_active: true, max_uses: 5, used_count: 5 } });
    const res = await request(app).post('/api/quote').send({ ...body, discountCode: 'FULL' });
    expect(res.body.data.discountError).toBeTruthy();
  });

  it('uses seasonal rules from the database', async () => {
    const friday = (() => {
      let d = 10;
      while (new Date(addDays(d) + 'T00:00:00Z').getUTCDay() !== 5) d++;
      return d;
    })();
    db.on('price_rules', { data: [{ id: 'r', name: 'Weekend', percent_change: 20, start_date: null, end_date: null, days_of_week: [5], room_type: null }] });
    const res = await request(app).post('/api/quote').send({ ...body, checkIn: addDays(friday), checkOut: addDays(friday + 1) });
    expect(res.body.data.nightly[0].rate).toBe(120);
    expect(res.body.data.quote.roomTotal).toBe(120);
  });
});

describe('reviews', () => {
  const done = { id: IDS.booking, guest_id: IDS.guest, room_id: IDS.room, status: 'checked_out' };

  it('a guest can review their completed stay (201)', async () => {
    db.on('bookings', { data: done });
    db.on('reviews', { data: { id: 'rv1', rating: 5, comment: 'Lovely', created_at: 'x' } }, 'insert');
    const res = await request(app).post(`/api/bookings/${IDS.booking}/review`).set('Authorization', asGuest()).send({ rating: 5, comment: 'Lovely' });
    expect(res.status).toBe(201);
    const row = db.writesTo('reviews', 'insert')[0].args[0] as any;
    expect(row).toMatchObject({ booking_id: IDS.booking, room_id: IDS.room, guest_id: IDS.guest, rating: 5 });
  });

  it('a guest cannot review someone else’s stay (403)', async () => {
    db.on('bookings', { data: done });
    const res = await request(app).post(`/api/bookings/${IDS.booking}/review`).set('Authorization', asOtherGuest()).send({ rating: 1 });
    expect(res.status).toBe(403);
    expect(db.writesTo('reviews', 'insert')).toHaveLength(0);
  });

  it('a stay that is not finished cannot be reviewed (409)', async () => {
    db.on('bookings', { data: { ...done, status: 'checked_in' } });
    const res = await request(app).post(`/api/bookings/${IDS.booking}/review`).set('Authorization', asGuest()).send({ rating: 4 });
    expect(res.status).toBe(409);
  });

  it('reviewing twice is refused (409)', async () => {
    db.on('bookings', { data: done });
    db.on('reviews', { error: { code: '23505', message: 'duplicate' } }, 'insert');
    const res = await request(app).post(`/api/bookings/${IDS.booking}/review`).set('Authorization', asGuest()).send({ rating: 4 });
    expect(res.status).toBe(409);
  });

  it('rejects a rating outside 1-5 with a field error (400)', async () => {
    for (const rating of [0, 6, 2.5]) {
      const res = await request(app).post(`/api/bookings/${IDS.booking}/review`).set('Authorization', asGuest()).send({ rating });
      expect(res.status).toBe(400);
      expect(res.body.error.details.rating).toBeDefined();
    }
  });

  it('requires a login (401)', async () => {
    const res = await request(app).post(`/api/bookings/${IDS.booking}/review`).send({ rating: 5 });
    expect(res.status).toBe(401);
  });

  it('public review list only shows first name and last initial', async () => {
    db.on('reviews', { data: [{ id: 'a', rating: 5, comment: 'Great', created_at: 'x', guest: { full_name: 'Ada Lovelace' } }] });
    const res = await request(app).get(`/api/rooms/${IDS.room}/reviews`);
    expect(res.status).toBe(200);
    expect(res.body.data[0].guestName).toBe('Ada L.');
    expect(JSON.stringify(res.body)).not.toMatch(/Lovelace|email/);
  });

  it('only admins can delete reviews', async () => {
    expect((await request(app).delete(`/api/reviews/${IDS.booking}`).set('Authorization', asStaff())).status).toBe(403);
  });

  it('formats public names', () => {
    expect(publicName('Ada Lovelace')).toBe('Ada L.');
    expect(publicName('Prince')).toBe('Prince');
    expect(publicName('')).toBe('Guest');
  });

  it('room lists carry the average rating', async () => {
    db.on('rooms', { data: [{ id: IDS.room, number: '101', name: 'x', type: 'single', price_per_night: 80 }] });
    db.on('room_ratings', { data: [{ room_id: IDS.room, average_rating: '4.5', review_count: 2 }] });
    const res = await request(app).get('/api/rooms');
    expect(res.body.data[0]).toMatchObject({ averageRating: 4.5, reviewCount: 2 });
  });
});

describe('ratings are optional', () => {
  it('rooms still load when the ratings view cannot be read', async () => {
    db.on('rooms', { data: [{ id: IDS.room, number: '101', name: 'x', type: 'single', price_per_night: 80 }] });
    db.on('room_ratings', { error: { code: '42P01', message: 'relation "room_ratings" does not exist' } });
    const res = await request(app).get('/api/rooms');
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ averageRating: null, reviewCount: 0 });
  });
});

describe('admin pricing routes', () => {
  it('guests and reception cannot read or change pricing (403)', async () => {
    expect((await request(app).get('/api/pricing/rules').set('Authorization', asGuest())).status).toBe(403);
    expect((await request(app).post('/api/pricing/codes').set('Authorization', asStaff()).send({})).status).toBe(403);
  });

  it('a rule needs dates or days (400)', async () => {
    const res = await request(app).post('/api/pricing/rules').set('Authorization', asAdmin()).send({ name: 'Everything', percentChange: 10 });
    expect(res.status).toBe(400);
  });

  it('a rule cannot end before it starts (400)', async () => {
    const res = await request(app)
      .post('/api/pricing/rules')
      .set('Authorization', asAdmin())
      .send({ name: 'Backwards', percentChange: 10, startDate: '2027-02-01', endDate: '2027-01-01' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.endDate).toBeDefined();
  });

  it('an admin creates a weekend rule (201), saved in snake_case', async () => {
    db.on('price_rules', { data: { id: 'r1', name: 'Weekend', percent_change: 15, days_of_week: [5, 6] } }, 'insert');
    const res = await request(app).post('/api/pricing/rules').set('Authorization', asAdmin()).send({ name: 'Weekend', percentChange: 15, daysOfWeek: [5, 6] });
    expect(res.status).toBe(201);
    expect(db.writesTo('price_rules', 'insert')[0].args[0]).toMatchObject({ percent_change: 15, days_of_week: [5, 6] });
  });

  it('codes are upper-cased and validated', async () => {
    db.on('discount_codes', { data: { id: 'c', code: 'SUMMER20', percent_off: 20 } }, 'insert');
    const ok = await request(app).post('/api/pricing/codes').set('Authorization', asAdmin()).send({ code: 'summer20', percentOff: 20 });
    expect(ok.status).toBe(201);
    expect((db.writesTo('discount_codes', 'insert')[0].args[0] as any).code).toBe('SUMMER20');

    const bad = await request(app).post('/api/pricing/codes').set('Authorization', asAdmin()).send({ code: 'x', percentOff: 150 });
    expect(bad.status).toBe(400);
    expect(bad.body.error.details.percentOff).toBeDefined();
  });

  it('a duplicate code is a 409', async () => {
    db.on('discount_codes', { error: { code: '23505', message: 'dup' } }, 'insert');
    const res = await request(app).post('/api/pricing/codes').set('Authorization', asAdmin()).send({ code: 'DUPE', percentOff: 5 });
    expect(res.status).toBe(409);
  });
});

describe('booking with a discount code', () => {
  const body = { roomId: IDS.room, checkIn: addDays(10), checkOut: addDays(12), services: [], discountCode: 'welcome10' };
  beforeEach(() => {
    db.on('rooms', { data: { id: IDS.room, type: 'double', price_per_night: 100, status: 'available', is_active: true } });
    db.on('profiles', { data: { id: IDS.guest } });
    db.on('discount_codes', { data: { code: 'WELCOME10', percent_off: 10, is_active: true, max_uses: null, used_count: 0 } });
    db.on('bookings', { data: bookingRow() });
  });

  it('sends the server-computed discount to the database (never the client’s numbers)', async () => {
    db.onRpc('create_booking', { data: { id: IDS.booking } });
    const res = await request(app).post('/api/bookings').set('Authorization', asGuest()).send({ ...body, discountAmount: 9999 });
    expect(res.status).toBe(201);
    expect(db.rpcCalls[0].args.p).toMatchObject({ discount_code: 'WELCOME10', discount_percent: 10, discount_amount: 20, room_total: 200 });
  });

  it('a code used up between quote and booking is a 409', async () => {
    db.onRpc('create_booking', { error: { code: 'DC001', message: 'discount code is no longer valid' } });
    const res = await request(app).post('/api/bookings').set('Authorization', asGuest()).send(body);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/discount code/i);
  });

  it('an unknown code is a 400 before anything is saved', async () => {
    db.on('discount_codes', { data: null });
    const res = await request(app).post('/api/bookings').set('Authorization', asGuest()).send(body);
    expect(res.status).toBe(400);
    expect(db.rpcCalls).toHaveLength(0);
  });
});
