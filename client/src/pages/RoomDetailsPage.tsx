import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import DateRangeFields from '../components/DateRangeFields';
import PriceBreakdown from '../components/PriceBreakdown';
import { RoomImage } from '../components/RoomCard';
import { RatingSummary, Stars } from '../components/Stars';
import { Badge, EmptyState, ErrorState, Skeleton } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { fieldErrors } from '../lib/forms';
import { amenityLabel, fmtDate, money, roomTypeLabel } from '../lib/format';
import { useDocumentTitle } from '../lib/hooks';
import { dateRangeSchema } from '../lib/schemas';
import type { QuoteResponse, Review, Room } from '../lib/types';

export default function RoomDetailsPage() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const [dates, setDates] = useState({ checkIn: sp.get('checkIn') ?? '', checkOut: sp.get('checkOut') ?? '' });
  const [active, setActive] = useState(0);

  const room = useQuery({ queryKey: ['room', id], queryFn: () => api.get<Room>(`/rooms/${id}`) });
  useDocumentTitle(room.data ? `Room ${room.data.number}, ${room.data.name}` : 'Room details');

  const reviews = useQuery({ queryKey: ['reviews', id], queryFn: () => api.get<Review[]>(`/rooms/${id}/reviews`) });

  const parsed = useMemo(() => dateRangeSchema.safeParse(dates), [dates]);
  const touched = !!(dates.checkIn || dates.checkOut);
  const errors = touched && !parsed.success ? fieldErrors(parsed.error) : {};

  const quote = useQuery({
    queryKey: ['quote', id, dates.checkIn, dates.checkOut],
    enabled: parsed.success && !!room.data,
    placeholderData: keepPreviousData,
    queryFn: () => api.post<QuoteResponse>('/quote', { roomId: id, checkIn: dates.checkIn, checkOut: dates.checkOut }),
  });

  if (room.isPending) {
    return (
      <div className="grid gap-8 lg:grid-cols-5" aria-busy="true" aria-label="Loading room">
        <Skeleton className="aspect-[4/3] w-full lg:col-span-3" />
        <div className="space-y-4 lg:col-span-2">
          <Skeleton className="h-10 w-3/4" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-48 w-full" />
        </div>
      </div>
    );
  }
  if (room.isError) {
    const notFound = room.error instanceof ApiError && room.error.status === 404;
    return notFound ? (
      <EmptyState
        title="This room is no longer listed"
        description="It may have been removed. Search to see what is available."
        action={
          <Link to="/" className="rounded-md bg-enamel px-4 py-2.5 text-sm font-medium text-white">
            Search rooms
          </Link>
        }
      />
    ) : (
      <ErrorState error={room.error} onRetry={() => room.refetch()} />
    );
  }

  const r = room.data;
  const q = quote.data;
  const underMaintenance = r.status === 'maintenance';
  const canBook = parsed.success && q?.available && !underMaintenance;

  return (
    <div>
      <Link to="/" className="mb-5 inline-flex items-center gap-1 text-sm font-medium text-enamel hover:underline">
        <ChevronLeft className="size-4" aria-hidden /> Back to rooms
      </Link>

      <div className="grid gap-8 lg:grid-cols-5">
        <div className="lg:col-span-3">
          <div className="relative overflow-hidden rounded-xl border border-line">
            <RoomImage room={{ ...r, images: r.images.slice(active) }} className="aspect-[4/3] w-full" />
            <span className="plate absolute left-4 top-4 text-2xl">{r.number}</span>
          </div>
          {r.images.length > 1 && (
            <ul className="mt-3 flex gap-2 overflow-x-auto" aria-label="Room photos">
              {r.images.map((src, i) => (
                <li key={src}>
                  <button
                    type="button"
                    onClick={() => setActive(i)}
                    aria-label={`Show photo ${i + 1}`}
                    aria-current={i === active}
                    className={`overflow-hidden rounded-md border-2 ${i === active ? 'border-enamel' : 'border-transparent'}`}
                  >
                    <img src={src} alt="" loading="lazy" className="size-20 object-cover" />
                  </button>
                </li>
              ))}
            </ul>
          )}

          <h1 className="display mt-8 text-3xl sm:text-4xl">{r.name}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-3 text-muted">
            <span>{roomTypeLabel(r.type)} room</span>
            <span className="inline-flex items-center gap-1.5">
              <Users className="size-4" aria-hidden /> Sleeps {r.capacity}
            </span>
          </p>
          <div className="mt-3">
            <RatingSummary average={r.averageRating} count={r.reviewCount} />
          </div>
          {r.description && <p className="mt-5 max-w-2xl leading-relaxed">{r.description}</p>}

          <h2 className="display mt-8 text-xl">What is in the room</h2>
          {r.amenities.length ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {r.amenities.map((a) => (
                <li key={a}>
                  <Badge>{amenityLabel(a)}</Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">No amenities listed yet.</p>
          )}

          <section aria-labelledby="reviews" className="mt-10">
            <h2 id="reviews" className="display text-xl">
              Guest reviews
            </h2>
            {reviews.isPending ? (
              <Skeleton className="mt-4 h-24 w-full" />
            ) : reviews.isError ? (
              <p className="mt-3 text-sm text-muted">Reviews could not be loaded right now.</p>
            ) : reviews.data.length === 0 ? (
              <p className="mt-3 text-sm text-muted">
                No one has reviewed this room yet. Guests can leave a review after they check out.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-line rounded-xl border border-line bg-white">
                {reviews.data.map((rv) => (
                  <li key={rv.id} className="p-4">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <Stars value={rv.rating} />
                      <span className="text-sm font-medium">{rv.guestName}</span>
                      <span className="text-sm text-muted">{fmtDate(rv.createdAt.slice(0, 10))}</span>
                    </div>
                    {rv.comment && <p className="mt-2 max-w-2xl leading-relaxed">{rv.comment}</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="lg:col-span-2" aria-label="Book this room">
          <div className="rounded-xl border border-line bg-white p-5 lg:sticky lg:top-24">
            <p>
              <span className="display text-3xl">{money(r.pricePerNight)}</span>
              <span className="text-muted"> per night</span>
            </p>
            <p className="text-xs text-muted">Base rate. Weekends and busy seasons can cost more.</p>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <DateRangeFields
                checkIn={dates.checkIn}
                checkOut={dates.checkOut}
                onChange={setDates}
                errors={errors}
                idPrefix="room"
              />
            </div>

            <div className="mt-5" aria-live="polite">
              {underMaintenance ? (
                <p className="rounded-md bg-rose-50 p-3 text-sm text-rose-900">
                  This room is closed for maintenance and cannot be booked right now.
                </p>
              ) : !parsed.success ? (
                <p className="text-sm text-muted">Choose your dates to see the total price.</p>
              ) : quote.isPending ? (
                <Skeleton className="h-28 w-full" />
              ) : quote.isError ? (
                <p role="alert" className="text-sm text-rose-700">
                  {quote.error.message}
                </p>
              ) : q ? (
                <>
                  {!q.available && (
                    <p role="alert" className="mb-4 rounded-md bg-rose-50 p-3 text-sm text-rose-900">
                      This room is already booked for some of those nights. Try different dates.
                    </p>
                  )}
                  <PriceBreakdown quote={q.quote} taxRate={q.taxRate} nightly={q.nightly} />
                </>
              ) : null}
            </div>

            {canBook ? (
              <Link
                to={`/book/${r.id}?checkIn=${dates.checkIn}&checkOut=${dates.checkOut}`}
                className="mt-5 block rounded-md bg-enamel px-4 py-3 text-center text-sm font-medium text-white hover:bg-enamel-dark"
              >
                Continue to booking
              </Link>
            ) : (
              <button
                type="button"
                disabled
                className="mt-5 block w-full cursor-not-allowed rounded-md bg-enamel px-4 py-3 text-center text-sm font-medium text-white opacity-50"
              >
                Continue to booking
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
