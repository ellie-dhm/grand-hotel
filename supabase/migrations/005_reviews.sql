-- =====================================================================
-- Reviews and ratings.
-- One review per completed stay. The database itself enforces that only
-- the guest of a checked-out booking can review that booking's room.
-- =====================================================================

create table reviews (
  id          uuid primary key default gen_random_uuid(),
  booking_id  uuid not null unique references bookings(id) on delete cascade,  -- one review per stay
  room_id     uuid not null references rooms(id)    on delete cascade,
  guest_id    uuid not null references profiles(id) on delete cascade,
  rating      int  not null check (rating between 1 and 5),
  comment     text not null default '' check (char_length(comment) <= 1000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index reviews_room_idx  on reviews (room_id, created_at desc);
create index reviews_guest_idx on reviews (guest_id);
create trigger reviews_updated before update on reviews
  for each row execute function set_updated_at();

create or replace function enforce_review_rules() returns trigger as $$
declare b bookings;
begin
  select * into b from bookings where id = new.booking_id;
  if b.id is null then
    raise exception 'booking not found' using errcode = 'RV001';
  end if;
  if b.status <> 'checked_out' then
    raise exception 'only completed stays can be reviewed' using errcode = 'RV002';
  end if;
  if b.guest_id <> new.guest_id or b.room_id <> new.room_id then
    raise exception 'a review must come from the guest and room of the booking' using errcode = 'RV003';
  end if;
  return new;
end;
$$ language plpgsql;

create trigger reviews_enforce before insert on reviews
  for each row execute function enforce_review_rules();

-- Average rating per room, shown on room cards and the details page
create or replace view room_ratings as
select room_id,
       round(avg(rating)::numeric, 1) as average_rating,
       count(*)::int                  as review_count
from reviews
group by room_id;

-- Same lockdown as every other table: only the server (service_role) may touch it
alter table reviews enable row level security;
revoke all on table reviews      from anon, authenticated;
revoke all on table room_ratings from anon, authenticated;
grant all    on table reviews      to service_role;
grant select on table room_ratings to service_role;
revoke execute on function enforce_review_rules() from public, anon, authenticated;
