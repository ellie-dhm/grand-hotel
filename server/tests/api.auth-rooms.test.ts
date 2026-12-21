import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/config/supabase.js', async () => ({
  supabase: (await import('./helpers/fakeSupabase.js')).fake,
}));

import { createApp } from '../src/app.js';
import { db } from './helpers/fakeSupabase.js';
import { addDays, asAdmin, asGuest, asStaff, IDS } from './helpers/fixtures.js';

const app = createApp();
beforeEach(() => {
  db.reset();
});

describe('authentication', () => {
  it('rejects a weak password on signup (400)', async () => {
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ fullName: 'Ada Lovelace', email: 'ada@test.dev', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.password).toBeDefined();
  });

  it('rejects signup with an email that already exists (409)', async () => {
    db.on('profiles', { data: { id: IDS.guest } });
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ fullName: 'Ada Lovelace', email: 'ada@test.dev', password: 'Passw0rd1' });
    expect(res.status).toBe(409);
  });

  it('signup creates a guest and returns a token', async () => {
    db.on('profiles', { data: null }); // email not taken
    db.on(
      'profiles',
      { data: { id: IDS.guest, email: 'ada@test.dev', full_name: 'Ada Lovelace', phone: null, role: 'guest', created_at: 'x' } },
      'insert',
    );
    const res = await request(app)
      .post('/api/auth/signup')
      .send({ fullName: 'Ada Lovelace', email: 'ada@test.dev', password: 'Passw0rd1' });
    expect(res.status).toBe(201);
    expect(res.body.data.token).toEqual(expect.any(String));
    // the role is chosen by the server; the stored password is a hash, never the plain text
    const inserted = db.writesTo('profiles', 'insert')[0].args[0] as { role: string; password_hash: string };
    expect(inserted.role).toBe('guest');
    expect(inserted.password_hash).not.toBe('Passw0rd1');
  });

  it('signup cannot be used to become an admin', async () => {
    db.on('profiles', { data: null });
    db.on('profiles', { data: { id: IDS.guest, email: 'a@test.dev', full_name: 'Eve Hacker', role: 'guest' } }, 'insert');
    await request(app)
      .post('/api/auth/signup')
      .send({ fullName: 'Eve Hacker', email: 'a@test.dev', password: 'Passw0rd1', role: 'admin' });
    expect((db.writesTo('profiles', 'insert')[0].args[0] as { role: string }).role).toBe('guest');
  });

  it('login fails with the same message for a wrong password and an unknown email (401)', async () => {
    db.on('profiles', { data: null });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@test.dev', password: 'Passw0rd1' });

    db.on('profiles', {
      data: { id: IDS.guest, email: 'g@test.dev', full_name: 'G', role: 'guest', password_hash: bcrypt.hashSync('Correct1pass', 4) },
    });
    const wrong = await request(app).post('/api/auth/login').send({ email: 'g@test.dev', password: 'Wrong1pass' });

    expect(unknown.status).toBe(401);
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
  });

  it('login succeeds with the right password and never returns the hash', async () => {
    db.on('profiles', {
      data: { id: IDS.guest, email: 'g@test.dev', full_name: 'G', role: 'guest', password_hash: bcrypt.hashSync('Correct1pass', 4) },
    });
    const res = await request(app).post('/api/auth/login').send({ email: 'g@test.dev', password: 'Correct1pass' });
    expect(res.status).toBe(200);
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  });

  it('rejects a forged token (401)', async () => {
    const res = await request(app).get('/api/bookings/mine').set('Authorization', 'Bearer not.a.real.token');
    expect(res.status).toBe(401);
  });
});

describe('room search and role protection', () => {
  const room = { id: IDS.room, number: '101', name: 'Cozy Single', type: 'single', price_per_night: 79, capacity: 1, amenities: [], images: [] };

  it('needs both dates or neither (400)', async () => {
    const res = await request(app).get('/api/rooms').query({ checkIn: addDays(5) });
    expect(res.status).toBe(400);
  });

  it('refuses a search that starts in the past (400)', async () => {
    const res = await request(app).get('/api/rooms').query({ checkIn: addDays(-3), checkOut: addDays(2) });
    expect(res.status).toBe(400);
  });

  it('with dates, asks the database for rooms free on every night and returns camelCase', async () => {
    db.onRpc('search_available_rooms', { data: [room] });
    const res = await request(app).get('/api/rooms').query({ checkIn: addDays(5), checkOut: addDays(8) });
    expect(res.status).toBe(200);
    expect(res.body.data[0].pricePerNight).toBe(79);
    expect(db.rpcCalls[0]).toMatchObject({ name: 'search_available_rooms', args: { p_check_in: addDays(5), p_check_out: addDays(8) } });
  });

  it('a guest cannot create rooms (403)', async () => {
    const res = await request(app).post('/api/rooms').set('Authorization', asGuest()).send({});
    expect(res.status).toBe(403);
  });

  it('reception cannot create rooms either (403)', async () => {
    const res = await request(app).post('/api/rooms').set('Authorization', asStaff()).send({});
    expect(res.status).toBe(403);
  });

  it('an admin gets field errors for an invalid room (400)', async () => {
    const res = await request(app)
      .post('/api/rooms')
      .set('Authorization', asAdmin())
      .send({ number: '101', name: 'Cozy', type: 'single', pricePerNight: -5, capacity: 1 });
    expect(res.status).toBe(400);
    expect(res.body.error.details.pricePerNight[0]).toMatch(/greater than 0/);
  });

  it('an admin can create a valid room (201)', async () => {
    db.on('rooms', { data: { ...room, status: 'available' } }, 'insert');
    const res = await request(app)
      .post('/api/rooms')
      .set('Authorization', asAdmin())
      .send({ number: '101', name: 'Cozy Single', type: 'single', pricePerNight: 79, capacity: 1 });
    expect(res.status).toBe(201);
    expect((db.writesTo('rooms', 'insert')[0].args[0] as { price_per_night: number }).price_per_night).toBe(79);
  });

  it('reception cannot open the analytics (403) but admin can', async () => {
    db.onRpc('analytics_occupancy', { data: [] });
    db.onRpc('analytics_revenue_by_month', { data: [] });
    db.onRpc('analytics_bookings_by_type', { data: [] });
    db.on('bookings', { data: null, count: 0 });
    const q = { from: addDays(-30), to: addDays(0) };
    expect((await request(app).get('/api/analytics').set('Authorization', asStaff()).query(q)).status).toBe(403);
    const ok = await request(app).get('/api/analytics').set('Authorization', asAdmin()).query(q);
    expect(ok.status).toBe(200);
    expect(ok.body.data.summary).toMatchObject({ totalRevenue: 0, cancelledBookings: 0 });
  });

  it('answers the health check', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
