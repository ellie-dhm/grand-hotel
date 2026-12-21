-- =====================================================================
-- Database rules test: double-booking, cancelling, room status, date checks.
--
-- Run it in the Supabase SQL editor (paste and Run) or locally:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/overlap.test.sql
--
-- Everything happens inside one transaction that ends with ROLLBACK, so no
-- test data is left behind. Any failed check stops the script with a message
-- that starts with "FAILED:". If it reaches the end it prints "ALL PASSED".
-- =====================================================================
begin;

-- Helper: try to book; returns false when the database refuses the overlap (SQLSTATE 23P01)
create function pg_temp.try_book(p_room uuid, p_guest uuid, p_in date, p_out date)
returns boolean language plpgsql as $$
begin
  perform create_booking(jsonb_build_object(
    'guest_id', p_guest, 'room_id', p_room, 'check_in', p_in, 'check_out', p_out,
    'nights', p_out - p_in, 'room_total', 100, 'services_total', 0, 'tax', 10, 'total', 110));
  return true;
exception when exclusion_violation then
  return false;
end $$;

create function pg_temp.expect(p_name text, p_ok boolean)
returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAILED: %', p_name; end if;
  raise notice 'ok   %', p_name;
end $$;

do $$
declare
  g1 uuid; g2 uuid; room_a uuid; room_b uuid; first_booking uuid;
  d date := date '2090-06-10';        -- far future, never collides with real data
  s room_status; failed boolean;
begin
  insert into profiles (email, password_hash, full_name) values ('t1@overlap.test', 'x', 'Test One') returning id into g1;
  insert into profiles (email, password_hash, full_name) values ('t2@overlap.test', 'x', 'Test Two') returning id into g2;
  insert into rooms (number, name, type, price_per_night, capacity) values ('T-A', 'Test A', 'double', 100, 2) returning id into room_a;
  insert into rooms (number, name, type, price_per_night, capacity) values ('T-B', 'Test B', 'double', 100, 2) returning id into room_b;

  -- ---- double booking ----------------------------------------------------
  perform pg_temp.expect('first booking (10 to 15) is accepted',            pg_temp.try_book(room_a, g1, d, d + 5));
  select id into first_booking from bookings where room_id = room_a and guest_id = g1;

  perform pg_temp.expect('overlap at the start (8 to 12) is rejected',      not pg_temp.try_book(room_a, g2, d - 2, d + 2));
  perform pg_temp.expect('overlap at the end (13 to 18) is rejected',       not pg_temp.try_book(room_a, g2, d + 3, d + 8));
  perform pg_temp.expect('stay inside the booking (11 to 12) is rejected',  not pg_temp.try_book(room_a, g2, d + 1, d + 2));
  perform pg_temp.expect('stay around the booking (8 to 20) is rejected',   not pg_temp.try_book(room_a, g2, d - 2, d + 10));
  perform pg_temp.expect('identical dates are rejected',                    not pg_temp.try_book(room_a, g2, d, d + 5));
  perform pg_temp.expect('one night inside (14 to 15) is rejected',         not pg_temp.try_book(room_a, g2, d + 4, d + 5));

  perform pg_temp.expect('check-in on the previous guest''s check-out day is allowed (15 to 18)', pg_temp.try_book(room_a, g2, d + 5, d + 8));
  perform pg_temp.expect('check-out on the next guest''s check-in day is allowed (7 to 10)',      pg_temp.try_book(room_a, g2, d - 3, d));
  perform pg_temp.expect('same dates in a different room are allowed',      pg_temp.try_book(room_b, g2, d, d + 5));

  -- ---- search only returns rooms that are free for every night -----------
  perform pg_temp.expect('search hides room A for overlapping dates',
    not exists (select 1 from search_available_rooms(d + 1, d + 3) where id = room_a));
  perform pg_temp.expect('search still shows room A for dates after the stay',
    exists (select 1 from search_available_rooms(d + 20, d + 22) where id = room_a));

  -- ---- cancelling frees the dates ------------------------------------------
  update bookings set status = 'cancelled', cancelled_at = now() where id = first_booking;
  perform pg_temp.expect('after cancelling, search shows the room again',
    exists (select 1 from search_available_rooms(d + 1, d + 3) where id = room_a));
  perform pg_temp.expect('after cancelling, the same dates can be booked again', pg_temp.try_book(room_a, g2, d, d + 5));
  perform pg_temp.expect('...and the room is hidden from search again once re-booked',
    not exists (select 1 from search_available_rooms(d + 1, d + 3) where id = room_a));

  -- ---- date sanity enforced by the database itself --------------------------
  failed := false;
  begin
    insert into bookings (guest_id, room_id, check_in, check_out, nights, room_total, tax, total)
    values (g1, room_b, d + 50, d + 50, 0, 0, 0, 0);
  exception when check_violation then failed := true; end;
  perform pg_temp.expect('check-out equal to check-in is rejected', failed);

  failed := false;
  begin
    insert into bookings (guest_id, room_id, check_in, check_out, nights, room_total, tax, total)
    values (g1, room_b, d + 50, d + 49, -1, 0, 0, 0);
  exception when check_violation then failed := true; end;
  perform pg_temp.expect('check-out before check-in is rejected', failed);

  -- ---- room status follows the booking ----------------------------------------
  perform pg_temp.expect('a new room starts available', (select status from rooms where id = room_b) = 'available');
  update bookings set status = 'checked_in', checked_in_at = now() where room_id = room_b and guest_id = g2;
  perform pg_temp.expect('check-in makes the room occupied', (select status from rooms where id = room_b) = 'occupied');
  update bookings set status = 'checked_out', checked_out_at = now() where room_id = room_b and guest_id = g2;
  perform pg_temp.expect('check-out sends the room to cleaning', (select status from rooms where id = room_b) = 'cleaning');

  -- ---- a finished stay no longer blocks the dates --------------------------------
  perform pg_temp.expect('dates of a completed stay can be booked again', pg_temp.try_book(room_b, g1, d, d + 5));

  raise notice 'ALL PASSED';
end $$;

rollback;
