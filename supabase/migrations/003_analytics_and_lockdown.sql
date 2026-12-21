-- =====================================================================
-- Analytics functions (called by the admin dashboard endpoint)
-- Revenue = every booking that is not cancelled, by the month of check-in.
-- Occupancy = share of active rooms that have an active/completed booking on each night.
-- =====================================================================

create or replace function analytics_occupancy(p_from date, p_to date)
returns table(day date, occupied int, total_rooms int, rate numeric)
language sql stable as $$
  with rc as (select count(*)::int as n from rooms where is_active),
  days as (select generate_series(p_from, p_to, interval '1 day')::date as d)
  select days.d,
         o.cnt,
         rc.n,
         case when rc.n = 0 then 0 else round(100.0 * o.cnt / rc.n, 1) end
  from days
  cross join rc
  cross join lateral (
    select count(*)::int as cnt
    from bookings b
    where b.status in ('confirmed', 'checked_in', 'checked_out')
      and days.d >= b.check_in and days.d < b.check_out
  ) o
  order by days.d;
$$;

create or replace function analytics_revenue_by_month(p_from date, p_to date)
returns table(month date, revenue numeric, bookings int)
language sql stable as $$
  select date_trunc('month', b.check_in)::date,
         coalesce(sum(b.total), 0),
         count(*)::int
  from bookings b
  where b.status <> 'cancelled' and b.check_in between p_from and p_to
  group by 1
  order by 1;
$$;

create or replace function analytics_bookings_by_type(p_from date, p_to date)
returns table(room_type text, bookings int, revenue numeric)
language sql stable as $$
  select r.type::text,
         count(*)::int,
         coalesce(sum(b.total), 0)
  from bookings b
  join rooms r on r.id = b.room_id
  where b.status <> 'cancelled' and b.check_in between p_from and p_to
  group by r.type
  order by 2 desc;
$$;

-- =====================================================================
-- Lock functions down.
-- Postgres grants EXECUTE on new functions to PUBLIC by default, which
-- would let the public anon key call create_booking etc. through the
-- Data API. Only the server (service_role) may call them.
-- =====================================================================
revoke execute on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke execute on functions from public;
grant execute on all functions in schema public to service_role;
