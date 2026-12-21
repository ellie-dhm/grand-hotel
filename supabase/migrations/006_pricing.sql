-- =====================================================================
-- Seasonal / dynamic pricing and discount codes.
--
-- price_rules: change the nightly rate by a percentage on certain nights.
--   * weekend rate     -> days_of_week = {5,6}            (0 = Sunday ... 6 = Saturday)
--   * peak season      -> start_date and end_date
--   * both can be combined, and a rule can be limited to one room type.
--   Rules that match the same night add up (peak +30% and weekend +10% = +40%).
--
-- discount_codes: percentage off the accommodation total.
-- =====================================================================

create table price_rules (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(name) between 2 and 80),
  percent_change numeric(6,2) not null check (percent_change between -90 and 500 and percent_change <> 0),
  start_date     date,
  end_date       date,
  days_of_week   int[],
  room_type      room_type,                      -- null = every room type
  is_active      boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint price_rules_dates_valid check (start_date is null or end_date is null or end_date >= start_date),
  constraint price_rules_dow_valid   check (days_of_week is null or days_of_week <@ array[0,1,2,3,4,5,6]),
  -- a rule must say WHEN it applies, so nobody changes every price by accident
  constraint price_rules_has_condition check (
    start_date is not null or end_date is not null or coalesce(cardinality(days_of_week), 0) > 0
  )
);
create trigger price_rules_updated before update on price_rules
  for each row execute function set_updated_at();

create table discount_codes (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z0-9_-]{3,20}$'),
  description text not null default '' check (char_length(description) <= 200),
  percent_off numeric(5,2) not null check (percent_off > 0 and percent_off <= 100),
  valid_from  date,
  valid_until date,
  max_uses    int check (max_uses is null or max_uses > 0),
  used_count  int not null default 0 check (used_count >= 0),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint discount_codes_dates_valid check (valid_from is null or valid_until is null or valid_until >= valid_from)
);
create trigger discount_codes_updated before update on discount_codes
  for each row execute function set_updated_at();

-- What the guest actually got, saved on the booking (a snapshot: later rule changes never alter it)
alter table bookings
  add column discount_code    text,
  add column discount_percent numeric(5,2) not null default 0,
  add column discount_amount  numeric(10,2) not null default 0;

-- create_booking now also redeems the discount code, in the SAME transaction as the booking.
-- The row lock on the code makes "max uses" safe even when two guests book at the same instant,
-- and if the booking fails (for example an overlap) the redemption is rolled back with it.
create or replace function create_booking(p jsonb) returns bookings as $$
declare
  new_booking bookings;
  svc jsonb;
  v_code text := nullif(p->>'discount_code', '');
begin
  if v_code is not null then
    update discount_codes
       set used_count = used_count + 1
     where discount_codes.code = v_code
       and is_active
       and (valid_from  is null or current_date >= valid_from)
       and (valid_until is null or current_date <= valid_until)
       and (max_uses    is null or used_count < max_uses);
    if not found then
      raise exception 'discount code is no longer valid' using errcode = 'DC001';
    end if;
  end if;

  insert into bookings (guest_id, room_id, check_in, check_out, nights,
                        room_total, services_total, tax, total, created_by,
                        discount_code, discount_percent, discount_amount)
  values ((p->>'guest_id')::uuid, (p->>'room_id')::uuid,
          (p->>'check_in')::date, (p->>'check_out')::date, (p->>'nights')::int,
          (p->>'room_total')::numeric, (p->>'services_total')::numeric,
          (p->>'tax')::numeric, (p->>'total')::numeric,
          nullif(p->>'created_by', '')::uuid,
          v_code,
          coalesce((p->>'discount_percent')::numeric, 0),
          coalesce((p->>'discount_amount')::numeric, 0))
  returning * into new_booking;

  for svc in select * from jsonb_array_elements(coalesce(p->'services', '[]'::jsonb)) loop
    insert into booking_services (booking_id, service_id, quantity, unit_price)
    values (new_booking.id, (svc->>'service_id')::uuid,
            (svc->>'quantity')::int, (svc->>'unit_price')::numeric);
  end loop;

  return new_booking;
end;
$$ language plpgsql;

-- Cancelling a booking gives its discount-code use back
create or replace function release_discount() returns trigger as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' and new.discount_code is not null then
    update discount_codes set used_count = greatest(used_count - 1, 0) where code = new.discount_code;
  end if;
  return new;
end;
$$ language plpgsql;

create trigger bookings_release_discount after update of status on bookings
  for each row execute function release_discount();

-- Lock down (same as every other table)
alter table price_rules    enable row level security;
alter table discount_codes enable row level security;
revoke all on table price_rules, discount_codes from anon, authenticated;
grant  all on table price_rules, discount_codes to service_role;
revoke execute on function create_booking(jsonb), release_discount() from public, anon, authenticated;
grant  execute on function create_booking(jsonb) to service_role;
