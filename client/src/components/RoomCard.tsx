import { BedDouble, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { amenityLabel, money, nightsBetween, roomTypeLabel } from '../lib/format';
import type { Room } from '../lib/types';
import { RatingSummary } from './Stars';
import { Skeleton } from './ui';

export function RoomImage({ room, className = '' }: { room: Pick<Room, 'images' | 'name'>; className?: string }) {
  return room.images[0] ? (
    <img src={room.images[0]} alt={room.name} loading="lazy" decoding="async" className={`object-cover ${className}`} />
  ) : (
    <div className={`flex items-center justify-center bg-enamel-soft text-enamel/40 ${className}`} role="img" aria-label="No photo yet">
      <BedDouble className="size-10" aria-hidden />
    </div>
  );
}

export default function RoomCard({ room, checkIn, checkOut }: { room: Room; checkIn?: string; checkOut?: string }) {
  const nights = checkIn && checkOut ? nightsBetween(checkIn, checkOut) : 0;
  const qs = checkIn && checkOut ? `?checkIn=${checkIn}&checkOut=${checkOut}` : '';
  const shown = room.amenities.slice(0, 3).map(amenityLabel);
  const more = room.amenities.length - shown.length;

  return (
    <Link
      to={`/rooms/${room.id}${qs}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-line bg-white transition-colors hover:border-enamel"
    >
      <div className="relative">
        <RoomImage room={room} className="aspect-[4/3] w-full" />
        <span className="plate absolute left-3 top-3 text-lg">{room.number}</span>
      </div>
      <div className="flex flex-1 flex-col p-4">
        <h2 className="display text-lg group-hover:underline">{room.name}</h2>
        <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
          {roomTypeLabel(room.type)} room, sleeps {room.capacity}
          <Users className="size-3.5" aria-hidden />
        </p>
        <div className="mt-1.5">
          <RatingSummary average={room.averageRating} count={room.reviewCount} />
        </div>
        {shown.length > 0 && (
          <p className="mt-2 text-sm text-muted">
            {shown.join(', ')}
            {more > 0 ? ` and ${more} more` : ''}
          </p>
        )}
        <div className="mt-auto pt-4">
          <p>
            <span className="display text-xl">{money(room.pricePerNight)}</span>
            <span className="text-sm text-muted"> per night</span>
          </p>
          {nights > 0 && (
            <p className="text-sm text-muted">
              {money(room.pricePerNight * nights)} for {nights} night{nights === 1 ? '' : 's'}, before tax
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}

export function RoomCardSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white" aria-hidden>
      <Skeleton className="aspect-[4/3] w-full rounded-none" />
      <div className="space-y-3 p-4">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-7 w-1/3" />
      </div>
    </div>
  );
}
