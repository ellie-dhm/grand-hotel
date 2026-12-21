-- Optional demo data for the pricing bonus. Run after migration 006.
insert into price_rules (name, percent_change, days_of_week) values
  ('Weekend rate (Fri and Sat nights)', 15, '{5,6}');

insert into price_rules (name, percent_change, start_date, end_date) values
  ('Winter holidays peak season', 30, date '2026-12-20', date '2027-01-05');

insert into discount_codes (code, description, percent_off, max_uses) values
  ('WELCOME10', '10% off your stay', 10, 100)
on conflict (code) do nothing;
