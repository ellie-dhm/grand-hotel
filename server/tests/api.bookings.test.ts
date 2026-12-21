import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Replace the real database client with the fake BEFORE the app is loaded
vi.mock('../src/config/supabase.js', async () => ({
  supabase: (await import('./helpers/fakeSupabase.js')).fake,
}));

import { createApp } from '../src/app.js';
import { db } from './helpers/fakeSupabase.js';
import { addDays, asGuest, asOtherGuest, asStaff, bookingRow, IDS } from './helpers/fixtures.js';

const app = createApp();

describe('POST /api/bookings (create)', () => {
  const valid = () => ({ roomId: IDS.room, checkIn: addDays(10), checkOut: addDays(13) });

  beforeEach(() => {
    db.reset();
    db.on('rooms', { data: { id: IDS.room, price_per_night: 100, status: 'available', is_active: true } });
    db.on('profiles', { data: { id: IDS.guest } });
    db.onRpc('create_booking', { data: { id: IDS.booking } });
    db.on('bookings', { data: bookingRow() });
  });

  it('rejects a request with no login token (401)', async () => {
    const res = await request(app).post('/api/bookings').send(valid());
    expect(res.status).toBe(401);
  });

  it('rejects a check-in date in the past (400)', async () => {
    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', asGuest())
      .send({ ...valid(), checkIn: addDays(-2), checkOut: addDays(1) });
    expect(res.status).toBe(400);
    expect(res.body.error.details.checkIn[0]).toMatch(/past/i);
  });

  it('rejects a check-out that is not after check-in (400)', async () => {
    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', asGuest())
      .send({ ...valid(), checkOut: addDays(10) });
    expect(res.status).toBe(400);
    expect(res.body.error.details.checkOut[0]).toMatch(/after check-in/i);
  });

  it('REJECTS OVERLAPPING DATES: the database refuses and the API answers 409', async () => {
    // 23P01 is what Postgres raises when the no-overlap constraint fires
    db.onRpc('create_booking', {
      data: null,
      error: { code: '23P01', message: 'conflicting key value violates exclusion constraint "bookings_no_overlap"' },
    });
    const res = await request(app).post('/api/bookings').set('Authorization', asGuest()).send(valid());
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/no longer available/i);
  });

  it('creates a booking and prices it on the server: nights x rate + tax', async () => {
    const res = await request(app).post('/api/bookings').set('Authorization', asGuest()).send(valid());
    expect(res.status).toBe(201);
    expect(res.body.data.reference).toBe('ABC12345');

    const sent = db.rpcCalls.find((c) => c.name === 'create_booking')!.args.p;
    expect(sent).toMatchObject({ nights: 3, room_total: 300, services_total: 0, tax: 30, total: 330, guest_id: IDS.guest });
  });

  it('adds services to the total, using the price stored in the database', async () => {
    db.on('services', { data: [{ id: IDS.service, price: 15 }] });
    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', asGuest())
      // the client tries to sneak in its own price; the server must ignore it
      .send({ ...valid(), services: [{ serviceId: IDS.service, quantity: 2, unitPrice: 0.01 }] });
    expect(res.status).toBe(201);

    const sent = db.rpcCalls.find((c) => c.name === 'create_booking')!.args.p;
    expect(sent).toMatchObject({ room_total: 300, services_total: 30, tax: 33, total: 363 });
    expect(sent.services).toEqual([{ service_id: IDS.service, quantity: 2, unit_price: 15 }]);
  });

  it('stops a guest booking on behalf of another guest (403)', async () => {
    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', asGuest())
      .send({ ...valid(), guestId: IDS.otherGuest });
    expect(res.status).toBe(403);
  });

  it('lets reception create a walk-in booking for a guest', async () => {
    db.on('profiles', { data: { id: IDS.otherGuest } });
    const res = await request(app)
      .post('/api/bookings')
      .set('Authorization', asStaff())
      .send({ ...valid(), guestId: IDS.otherGuest });
    expect(res.status).toBe(201);
    expect(db.rpcCalls.find((c) => c.name === 'create_booking')!.args.p.guest_id).toBe(IDS.otherGuest);
  });

  it('refuses a room that is under maintenance (409)', async () => {
    db.on('rooms', { data: { id: IDS.room, price_per_night: 100, status: 'maintenance', is_active: true } });
    const res = await request(app).post('/api/bookings').set('Authorization', asGuest()).send(valid());
    expect(res.status).toBe(409);
  });
});

describe('booking permissions and lifecycle', () => {
  beforeEach(() => {
    db.reset();
    db.on('bookings', { data: bookingRow() });
  });

  it('a guest cannot check anyone in (403)', async () => {
    const res = await request(app).post(`/api/bookings/${IDS.booking}/check-in`).set('Authorization', asGuest());
    expect(res.status).toBe(403);
  });

  it("a guest cannot read another guest's booking (403)", async () => {
    const res = await request(app).get(`/api/bookings/${IDS.booking}`).set('Authorization', asOtherGuest());
    expect(res.status).toBe(403);
  });

  it('a guest can read their own booking', async () => {
    const res = await request(app).get(`/api/bookings/${IDS.booking}`).set('Authorization', asGuest());
    expect(res.status).toBe(200);
    expect(res.body.data.checkIn).toBeDefined(); // camelCase for the client
  });

  it('a guest can cancel their own booking, which frees the dates', async () => {
    const res = await request(app).post(`/api/bookings/${IDS.booking}/cancel`).set('Authorization', asGuest());
    expect(res.status).toBe(200);
    const updates = db.writesTo('bookings', 'update');
    expect(updates).toHaveLength(1);
    expect((updates[0].args[0] as { status: string }).status).toBe('cancelled');
  });

  it("a guest cannot cancel someone else's booking (403)", async () => {
    const res = await request(app).post(`/api/bookings/${IDS.booking}/cancel`).set('Authorization', asOtherGuest());
    expect(res.status).toBe(403);
    expect(db.writesTo('bookings', 'update')).toHaveLength(0);
  });

  it('cancelling an already-cancelled booking is refused (409)', async () => {
    db.on('bookings', { data: bookingRow({ status: 'cancelled' }) });
    const res = await request(app).post(`/api/bookings/${IDS.booking}/cancel`).set('Authorization', asGuest());
    expect(res.status).toBe(409);
  });

  it('reception cannot check a guest in before the arrival date (409)', async () => {
    const res = await request(app).post(`/api/bookings/${IDS.booking}/check-in`).set('Authorization', asStaff());
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/Check-in opens on/);
  });

  it('check-out is refused for a guest who never checked in (409)', async () => {
    const res = await request(app).post(`/api/bookings/${IDS.booking}/check-out`).set('Authorization', asStaff());
    expect(res.status).toBe(409);
  });

  it('check-in works on the arrival day when the room is ready', async () => {
    db.on('bookings', { data: bookingRow({ check_in: addDays(0), check_out: addDays(2) }) });
    const res = await request(app).post(`/api/bookings/${IDS.booking}/check-in`).set('Authorization', asStaff());
    expect(res.status).toBe(200);
    expect((db.writesTo('bookings', 'update')[0].args[0] as { status: string }).status).toBe('checked_in');
  });

  it('an invoice is refused until the stay is completed (409)', async () => {
    const res = await request(app).get(`/api/bookings/${IDS.booking}/invoice`).set('Authorization', asGuest());
    expect(res.status).toBe(409);
  });

  it('an invoice for a completed stay is a real PDF', async () => {
    db.on('bookings', {
      data: bookingRow({
        status: 'checked_out',
        checked_out_at: new Date().toISOString(),
        booking_services: [{ id: 'l1', quantity: 2, unit_price: 15, service: { id: IDS.service, name: 'Laundry', category: 'laundry' } }],
      }),
    });
    const res = await request(app).get(`/api/bookings/${IDS.booking}/invoice`).set('Authorization', asGuest());
    expect(res.status).toBe(200);
    expect(res.body.data.filename).toBe('invoice-ABC12345.pdf');
    const bytes = Buffer.from(res.body.data.base64, 'base64');
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
