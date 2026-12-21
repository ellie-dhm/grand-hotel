-- Sample rooms and services. Users are created with `npm run seed:users --workspace server`
-- because passwords must be hashed by the API (bcrypt).

insert into rooms (number, name, type, description, price_per_night, capacity, amenities) values
 ('101', 'Cozy Single',        'single', 'Quiet single room with a work desk.',            79,  1, '{wifi,tv,desk,air_conditioning}'),
 ('102', 'Classic Double',     'double', 'Queen bed, city view.',                         109,  2, '{wifi,tv,minibar,air_conditioning}'),
 ('103', 'Twin Comfort',       'twin',   'Two single beds, ideal for colleagues.',        115,  2, '{wifi,tv,desk,air_conditioning}'),
 ('201', 'Family Room',        'family', 'Two queen beds and a sofa bed.',                175,  4, '{wifi,tv,minibar,bathtub,air_conditioning}'),
 ('202', 'Deluxe King',        'deluxe', 'King bed, balcony and bathtub.',                210,  2, '{wifi,tv,minibar,balcony,bathtub,air_conditioning}'),
 ('301', 'Executive Suite',    'suite',  'Separate lounge, panoramic view.',              320,  3, '{wifi,tv,minibar,balcony,bathtub,coffee_machine,air_conditioning}'),
 ('302', 'Presidential Suite', 'suite',  'Top floor suite with private terrace.',         540,  4, '{wifi,tv,minibar,balcony,jacuzzi,coffee_machine,air_conditioning}');

insert into services (name, category, description, price) values
 ('Breakfast in room',   'room_service', 'Continental breakfast delivered to your door.',  18),
 ('Dinner in room',      'room_service', 'Three-course dinner, chef''s selection.',         42),
 ('Laundry (per bag)',   'laundry',      'Wash and fold, returned within 24h.',             15),
 ('Dry cleaning (item)', 'laundry',      'Per garment, returned within 48h.',                9),
 ('Relaxation massage',  'spa',          '60-minute full-body massage.',                    85),
 ('Spa day pass',        'spa',          'Pool, sauna and hammam access for one day.',      35);
