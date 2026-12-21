import { signToken, type Role } from '../../src/lib/jwt.js';

export const IDS = {
  guest: '11111111-1111-4111-8111-111111111111',
  otherGuest: '22222222-2222-4222-8222-222222222222',
  staff: '33333333-3333-4333-8333-333333333333',
  admin: '44444444-4444-4444-8444-444444444444',
  room: '55555555-5555-4555-8555-555555555555',
  booking: '66666666-6666-4666-8666-666666666666',
  service: '77777777-7777-4777-8777-777777777777',
};

export const bearer = (role: Role, id: string) =>
  `Bearer ${signToken({ id, role, email: `${role}@test.dev` })}`;

export const asGuest = () => bearer('guest', IDS.guest);
export const asOtherGuest = () => bearer('guest', IDS.otherGuest);
export const asStaff = () => bearer('receptionist', IDS.staff);
export const asAdmin = () => bearer('admin', IDS.admin);

/** YYYY-MM-DD, n days from today (UTC, like the server). */
export const addDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** A booking row shaped like the database returns it (snake_case, with joins). */
export function bookingRow(overrides: Record<string, unknown> = {}) {
  return {
    id: IDS.booking,
    reference: 'ABC12345',
    guest_id: IDS.guest,
    room_id: IDS.room,
    check_in: addDays(10),
    check_out: addDays(13),
    nights: 3,
    room_total: 300,
    services_total: 0,
    tax: 30,
    total: 330,
    status: 'confirmed',
    checked_in_at: null,
    checked_out_at: null,
    room: { id: IDS.room, number: '101', name: 'Cozy Single', type: 'single', images: [], price_per_night: 100, status: 'available' },
    guest: { id: IDS.guest, full_name: 'Test Guest', email: 'guest@test.dev', phone: null },
    booking_services: [],
    ...overrides,
  };
}
