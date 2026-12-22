import { supabase } from '../config/supabase.js';

/** Adds average_rating and review_count to rooms (null / 0 when nobody has reviewed yet). */
export async function attachRatings<T extends { id: string }>(rooms: T[] | T | null) {
  if (!rooms) return rooms;
  const list = Array.isArray(rooms) ? rooms : [rooms];
  if (!list.length) return rooms;

  const { data, error } = await supabase
    .from('room_ratings')
    .select('room_id, average_rating, review_count')
    .in('room_id', list.map((r) => r.id));
  // Ratings are a nice-to-have: if they cannot be read, still show the rooms.
  if (error) console.error('room_ratings unavailable (is migration 005 applied?):', error.message);

  const byRoom = new Map(((data ?? []) as any[]).map((r) => [r.room_id as string, r]));
  const withRating = list.map((room) => {
    const r = byRoom.get(room.id);
    return { ...room, average_rating: r ? Number(r.average_rating) : null, review_count: r ? r.review_count : 0 };
  });
  return Array.isArray(rooms) ? withRating : withRating[0];
}

/** "Ada Lovelace" → "Ada L." — reviews are public, so never show full names. */
export const publicName = (fullName: string | null | undefined) => {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Guest';
  return parts.length === 1 ? parts[0] : `${parts[0]} ${parts[parts.length - 1][0]}.`;
};
