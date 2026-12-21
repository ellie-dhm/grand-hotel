-- =====================================================================
-- Database rules for the bonus features: reviews, discount codes, price rules.
-- Run after migrations 005 and 006. Everything is rolled back at the end.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/bonus.test.sql
-- =====================================================================
begin;

-- run a statement and return 'ok' or the SQLSTATE it failed with
create function pg_temp.state_of(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate; end $$;

create function pg_temp.expect(p_name text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is not true then raise exception 'FAILED: %', p_name; end if;
  raise notice 'ok   %', p_name;
end $$;

create function pg_temp.book_json(p_room uuid, p_guest uuid, p_in date, p_out date,
                                  p_code text default null, p_pct numeric default 0)
returns jsonb language sql as $$
  select jsonb_build_object('guest_id', p_guest, 'room_id', p_room, 'check_in', p_in, 'check_out', p_out,
    'nights', p_out - p_in, 'room_total', 200, 'services_total', 0, 'tax', 18, 'total', 198,
    'discount_code', p_code, 'discount_percent', p_pct, 'discount_amount', round(200 * p_pct / 100, 2)) $$;

create function pg_temp.book(p_room uuid, p_guest uuid, p_in date, p_out date,
                             p_code text default null, p_pct numeric default 0)
returns text language sql as $$
  select pg_temp.state_of(format('select create_booking(%L::jsonb)', pg_temp.book_json(p_room, p_guest, p_in, p_out, p_code, p_pct))) $$;

do $$
declare
  g1 uuid; g2 uuid; r uuid;
  d date := date '2090-09-10';
  done1 uuid; done2 uuid; pending uuid;
begin
  insert into profiles (email, password_hash, full_name) values ('b1@bonus.test', 'x', 'Bonus One') returning id into g1;
  insert into profiles (email, password_hash, full_name) values ('b2@bonus.test', 'x', 'Bonus Two') returning id into g2;
  insert into rooms (number, name, type, price_per_night, capacity) values ('B-1', 'Bonus room', 'double', 100, 2) returning id into r;

  -- ================= price rules ==========================================
  perform pg_temp.expect('weekend rule (Fri+Sat, +15%) is accepted',
    pg_temp.state_of($q$insert into price_rules (name, percent_change, days_of_week) values ('Weekend', 15, '{5,6}')$q$) = 'ok');
  perform pg_temp.expect('season rule with dates is accepted',
    pg_temp.state_of($q$insert into price_rules (name, percent_change, start_date, end_date) values ('Peak', 30, '2090-12-20', '2091-01-05')$q$) = 'ok');
  perform pg_temp.expect('a rule with no dates and no days is rejected (would change every price)',
    pg_temp.state_of($q$insert into price_rules (name, percent_change) values ('Everything', 10)$q$) = '23514');
  perform pg_temp.expect('a rule ending before it starts is rejected',
    pg_temp.state_of($q$insert into price_rules (name, percent_change, start_date, end_date) values ('Backwards', 10, '2090-02-01', '2090-01-01')$q$) = '23514');
  perform pg_temp.expect('day of week 7 is rejected',
    pg_temp.state_of($q$insert into price_rules (name, percent_change, days_of_week) values ('Bad day', 10, '{7}')$q$) = '23514');
  perform pg_temp.expect('a 0% rule is rejected',
    pg_temp.state_of($q$insert into price_rules (name, percent_change, days_of_week) values ('Nothing', 0, '{1}')$q$) = '23514');

  -- ================= discount codes =======================================
  insert into discount_codes (code, percent_off, max_uses) values ('SAVE10', 10, 1);
  insert into discount_codes (code, percent_off, valid_until) values ('OLDCODE', 10, current_date - 1);
  insert into discount_codes (code, percent_off, is_active) values ('SWITCHEDOFF', 10, false);
  insert into discount_codes (code, percent_off, max_uses) values ('ONLYONCE', 10, 1);

  perform pg_temp.expect('lowercase code is rejected',  pg_temp.state_of($q$insert into discount_codes (code, percent_off) values ('lower', 5)$q$) = '23514');
  perform pg_temp.expect('0% code is rejected',         pg_temp.state_of($q$insert into discount_codes (code, percent_off) values ('ZERO', 0)$q$) = '23514');
  perform pg_temp.expect('over 100% code is rejected',  pg_temp.state_of($q$insert into discount_codes (code, percent_off) values ('HUGE', 150)$q$) = '23514');

  perform pg_temp.expect('a booking with a valid code is accepted', pg_temp.book(r, g1, d, d + 2, 'SAVE10', 10) = 'ok');
  perform pg_temp.expect('redeeming the code counts one use', (select used_count from discount_codes where code = 'SAVE10') = 1);
  perform pg_temp.expect('the discount is saved on the booking',
    (select discount_amount from bookings where guest_id = g1 and check_in = d) = 20.00
    and (select discount_code from bookings where guest_id = g1 and check_in = d) = 'SAVE10');
  perform pg_temp.expect('a code at its max uses is refused (DC001)', pg_temp.book(r, g2, d + 10, d + 12, 'SAVE10', 10) = 'DC001');
  perform pg_temp.expect('an expired code is refused (DC001)',        pg_temp.book(r, g2, d + 10, d + 12, 'OLDCODE', 10) = 'DC001');
  perform pg_temp.expect('a switched-off code is refused (DC001)',    pg_temp.book(r, g2, d + 10, d + 12, 'SWITCHEDOFF', 10) = 'DC001');
  perform pg_temp.expect('an unknown code is refused (DC001)',        pg_temp.book(r, g2, d + 10, d + 12, 'NOSUCHCODE', 10) = 'DC001');

  perform pg_temp.expect('a booking that fails on overlap does NOT use up the code',
    pg_temp.book(r, g2, d, d + 2, 'ONLYONCE', 10) = '23P01'
    and (select used_count from discount_codes where code = 'ONLYONCE') = 0);

  update bookings set status = 'cancelled', cancelled_at = now() where guest_id = g1 and discount_code = 'SAVE10';
  perform pg_temp.expect('cancelling a booking gives the code use back', (select used_count from discount_codes where code = 'SAVE10') = 0);
  perform pg_temp.expect('the code works again after the cancellation', pg_temp.book(r, g2, d + 10, d + 12, 'SAVE10', 10) = 'ok');

  -- ================= reviews ================================================
  select (create_booking(pg_temp.book_json(r, g1, d + 40, d + 42))).id into done1;
  select (create_booking(pg_temp.book_json(r, g1, d + 50, d + 52))).id into done2;
  select (create_booking(pg_temp.book_json(r, g1, d + 60, d + 62))).id into pending;

  perform pg_temp.expect('a review of a stay that is not completed is refused (RV002)',
    pg_temp.state_of(format('insert into reviews (booking_id, room_id, guest_id, rating) values (%L, %L, %L, 5)', pending, r, g1)) = 'RV002');

  update bookings set status = 'checked_out' where id in (done1, done2);

  perform pg_temp.expect('a review of a completed stay is accepted',
    pg_temp.state_of(format('insert into reviews (booking_id, room_id, guest_id, rating, comment) values (%L, %L, %L, 5, %L)', done1, r, g1, 'Lovely room')) = 'ok');
  perform pg_temp.expect('a second review of the same stay is refused',
    pg_temp.state_of(format('insert into reviews (booking_id, room_id, guest_id, rating) values (%L, %L, %L, 3)', done1, r, g1)) in ('RV003', '23505'));
  perform pg_temp.expect('another guest cannot review someone else''s stay (RV003)',
    pg_temp.state_of(format('insert into reviews (booking_id, room_id, guest_id, rating) values (%L, %L, %L, 1)', done2, r, g2)) = 'RV003');
  perform pg_temp.expect('rating 6 is refused',
    pg_temp.state_of(format('insert into reviews (booking_id, room_id, guest_id, rating) values (%L, %L, %L, 6)', done2, r, g1)) = '23514');
  perform pg_temp.expect('rating 0 is refused',
    pg_temp.state_of(format('insert into reviews (booking_id, room_id, guest_id, rating) values (%L, %L, %L, 0)', done2, r, g1)) = '23514');
  perform pg_temp.expect('a comment over 1000 characters is refused',
    pg_temp.state_of(format('insert into reviews (booking_id, room_id, guest_id, rating, comment) values (%L, %L, %L, 4, repeat(%L, 1001))', done2, r, g1, 'x')) = '23514');

  perform pg_temp.expect('a valid second review (4 stars) is accepted',
    pg_temp.state_of(format('insert into reviews (booking_id, room_id, guest_id, rating) values (%L, %L, %L, 4)', done2, r, g1)) = 'ok');
  perform pg_temp.expect('the room rating averages 5 and 4 to 4.5 over 2 reviews',
    (select average_rating from room_ratings where room_id = r) = 4.5
    and (select review_count from room_ratings where room_id = r) = 2);

  raise notice 'ALL PASSED';
end $$;

rollback;
