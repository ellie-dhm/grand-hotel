-- =====================================================================
-- Grand Hotel — core schema
-- Run in the Supabase SQL editor (or `supabase db push`).
-- The API talks to Postgres with the service-role key, so authorization
-- is enforced in the Node server; RLS is enabled with no policies so the
-- public anon key can never read or write these tables directly.
-- =====================================================================

create extension if not exists "pgcrypto";
create extension if not exists "btree_gist";   -- needed for the overlap exclusion constraint

-- ---------- enums ----------------------------------------------------
create type user_role      as enum ('guest', 'receptionist', 'admin');
create type room_type      as enum ('single', 'double', 'twin', 'suite', 'family', 'deluxe');
create type room_status    as enum ('available', 'occupied', 'cleaning', 'maintenance');
create type booking_status as enum ('confirmed', 'checked_in', 'checked_out', 'cancelled');
create type service_category as enum ('room_service', 'laundry', 'spa', 'other');

-- ---------- helpers --------------------------------------------------
create or replace function set_updated_at() returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

-- ---------- profiles (guests + staff) --------------------------------
create table profiles (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  password_hash text not null,
  full_name     text not null check (char_length(full_name) between 2 and 100),
  phone         text,
  role          user_role not null default 'guest',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger profiles_updated before update on profiles
  for each row execute function set_updated_at();

-- ---------- rooms ----------------------------------------------------
create table rooms (
  id              uuid primary key default gen_random_uuid(),
  number          text not null unique,
  name            text not null,
  type            room_type not null,
  description     text not null default '',
  price_per_night numeric(10,2) not null check (price_per_night > 0),
  capacity        int not null check (capacity between 1 and 10),
  amenities       text[] not null default '{}',
  images          text[] not null default '{}',
  status          room_status not null default 'available',
  is_active       boolean not null default true,   -- soft delete
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index rooms_type_idx     on rooms (type);
create index rooms_price_idx    on rooms (price_per_night);
create index rooms_capacity_idx on rooms (capacity);
create trigger rooms_updated before update on rooms
  for each row execute function set_updated_at();

-- ---------- services (room service, laundry, spa...) ------------------
create table services (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  category    service_category not null,
  description text not null default '',
  price       numeric(10,2) not null check (price >= 0),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger services_updated before update on services
  for each row execute function set_updated_at();

-- ---------- bookings --------------------------------------------------
create table bookings (
  id             uuid primary key default gen_random_uuid(),
  reference      text not null unique default upper(substr(encode(gen_random_bytes(5), 'hex'), 1, 8)),
  guest_id       uuid not null references profiles(id) on delete restrict,
  room_id        uuid not null references rooms(id)    on delete restrict,
  check_in       date not null,
  check_out      date not null,
  nights         int  not null,
  room_total     numeric(10,2) not null,
  services_total numeric(10,2) not null default 0,
  tax            numeric(10,2) not null,
  total          numeric(10,2) not null,
  status         booking_status not null default 'confirmed',
  created_by     uuid references profiles(id),     -- guest themself, or staff for walk-ins
  checked_in_at  timestamptz,
  checked_out_at timestamptz,
  cancelled_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint bookings_dates_valid check (check_out > check_in),
  constraint bookings_nights_valid check (nights = (check_out - check_in)),

  -- THE double-booking guard. Two active bookings for the same room may not
  -- have overlapping [check_in, check_out) ranges. Half-open ranges mean a
  -- guest can check in on the same day another guest checks out.
  -- Cancelled / checked-out bookings are excluded, so cancelling frees the room.
  constraint bookings_no_overlap exclude using gist (
    room_id with =,
    daterange(check_in, check_out, '[)') with &&
  ) where (status in ('confirmed', 'checked_in'))
);
create index bookings_guest_idx  on bookings (guest_id);
create index bookings_room_idx   on bookings (room_id);
create index bookings_status_idx on bookings (status);
create index bookings_dates_idx  on bookings (check_in, check_out);
create trigger bookings_updated before update on bookings
  for each row execute function set_updated_at();

-- ---------- services attached to a booking ----------------------------
create table booking_services (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null references bookings(id) on delete cascade,
  service_id  uuid not null references services(id) on delete restrict,
  quantity    int  not null default 1 check (quantity between 1 and 50),
  unit_price  numeric(10,2) not null check (unit_price >= 0),   -- price snapshot
  created_at  timestamptz not null default now()
);
create index booking_services_booking_idx on booking_services (booking_id);

-- ---------- room status automation ------------------------------------
-- check-in  -> room becomes 'occupied'
-- check-out -> room becomes 'cleaning' (receptionist marks it 'available' afterwards)
create or replace function sync_room_status() returns trigger as $$
begin
  if new.status = 'checked_in' and old.status is distinct from 'checked_in' then
    update rooms set status = 'occupied' where id = new.room_id;
  elsif new.status = 'checked_out' and old.status is distinct from 'checked_out' then
    update rooms set status = 'cleaning' where id = new.room_id;
  end if;
  return new;
end;
$$ language plpgsql;

create trigger bookings_sync_room_status after update of status on bookings
  for each row execute function sync_room_status();

-- ---------- live status view ------------------------------------------
-- 'booked' is date-dependent, so it is derived rather than stored:
-- an 'available' room with a confirmed booking covering today shows as 'booked'.
create or replace view rooms_live as
select r.*,
  case
    when r.status = 'available' and exists (
      select 1 from bookings b
      where b.room_id = r.id
        and b.status = 'confirmed'
        and current_date >= b.check_in and current_date < b.check_out
    ) then 'booked'
    else r.status::text
  end as live_status
from rooms r;

-- ---------- availability search ----------------------------------------
-- Rooms that are active, not in maintenance, and have NO active booking
-- overlapping [p_check_in, p_check_out).
create or replace function search_available_rooms(p_check_in date, p_check_out date)
returns setof rooms as $$
  select r.*
  from rooms r
  where r.is_active
    and r.status <> 'maintenance'
    and not exists (
      select 1 from bookings b
      where b.room_id = r.id
        and b.status in ('confirmed', 'checked_in')
        and daterange(b.check_in, b.check_out, '[)') && daterange(p_check_in, p_check_out, '[)')
    );
$$ language sql stable;

-- ---------- atomic booking creation ------------------------------------
-- The Node API computes the price quote and passes it in. Everything is
-- inserted in ONE transaction; if the exclusion constraint fires (SQLSTATE
-- 23P01) nothing is written and the API returns 409.
create or replace function create_booking(p jsonb) returns bookings as $$
declare
  new_booking bookings;
  svc jsonb;
begin
  insert into bookings (guest_id, room_id, check_in, check_out, nights,
                        room_total, services_total, tax, total, created_by)
  values ((p->>'guest_id')::uuid, (p->>'room_id')::uuid,
          (p->>'check_in')::date, (p->>'check_out')::date, (p->>'nights')::int,
          (p->>'room_total')::numeric, (p->>'services_total')::numeric,
          (p->>'tax')::numeric, (p->>'total')::numeric,
          nullif(p->>'created_by', '')::uuid)
  returning * into new_booking;

  for svc in select * from jsonb_array_elements(coalesce(p->'services', '[]'::jsonb)) loop
    insert into booking_services (booking_id, service_id, quantity, unit_price)
    values (new_booking.id, (svc->>'service_id')::uuid,
            (svc->>'quantity')::int, (svc->>'unit_price')::numeric);
  end loop;

  return new_booking;
end;
$$ language plpgsql;

-- ---------- lock the tables down from the public API --------------------
alter table profiles         enable row level security;
alter table rooms            enable row level security;
alter table services         enable row level security;
alter table bookings         enable row level security;
alter table booking_services enable row level security;
