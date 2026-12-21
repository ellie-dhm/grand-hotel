-- Public bucket for room photos. The server uploads with the service-role key;
-- anyone can view the images by URL, nobody can write with the public keys.
-- (Server also enforces type + size; this is a second layer.)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('room-images', 'room-images', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
