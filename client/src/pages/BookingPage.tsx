import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Minus, Plus, Tag, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuth } from '../auth/AuthContext';
import PriceBreakdown from '../components/PriceBreakdown';
import { RoomImage } from '../components/RoomCard';
import { Button, EmptyState, ErrorState, inputCls, Skeleton } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { errorMessage } from '../lib/forms';
import { categoryLabel, fmtDate, money, roomTypeLabel } from '../lib/format';
import { useDocumentTitle } from '../lib/hooks';
import { dateRangeSchema } from '../lib/schemas';
import type { Booking, QuoteResponse, Room, Service } from '../lib/types';

const MAX_QTY = 10;

export default function BookingPage() {
  useDocumentTitle('Review and confirm your booking');
  const { roomId } = useParams();
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();

  const checkIn = sp.get('checkIn') ?? '';
  const checkOut = sp.get('checkOut') ?? '';
  const datesOk = dateRangeSchema.safeParse({ checkIn, checkOut }).success;

  const room = useQuery({ queryKey: ['room', roomId], queryFn: () => api.get<Room>(`/rooms/${roomId}`) });
  const services = useQuery({ queryKey: ['services'], queryFn: () => api.get<Service[]>('/services') });

  const [selected, setSelected] = useState<Record<string, number>>({});
  const [conflict, setConflict] = useState('');
  const [codeInput, setCodeInput] = useState('');
  const [code, setCode] = useState(''); // the code that is applied
  const lines = useMemo(
    () =>
      Object.entries(selected)
        .filter(([, q]) => q > 0)
        .map(([serviceId, quantity]) => ({ serviceId, quantity })),
    [selected],
  );

  const quote = useQuery({
    queryKey: ['quote', roomId, checkIn, checkOut, lines, code],
    enabled: datesOk,
    placeholderData: keepPreviousData,
    queryFn: () => api.post<QuoteResponse>('/quote', { roomId, checkIn, checkOut, services: lines, discountCode: code || undefined }),
  });

  const create = useMutation({
    mutationFn: () => api.post<Booking>('/bookings', {
        roomId,
        checkIn,
        checkOut,
        services: lines,
        // only send the code if the server accepted it in the last quote
        discountCode: quote.data?.discountCode ?? undefined,
      }),
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ['my-bookings'] });
      qc.invalidateQueries({ queryKey: ['rooms'] });
      toast.success(`Booking ${b.reference} is confirmed`);
      navigate('/bookings');
    },
    onError: (e) => {
      // Someone else booked the room between "quote" and "confirm": the database refused the overlap
      if (e instanceof ApiError && e.status === 409) {
        setConflict(e.message);
        qc.invalidateQueries({ queryKey: ['quote'] });
      } else toast.error(errorMessage(e));
    },
  });

  const setQty = (id: string, q: number) => setSelected((s) => ({ ...s, [id]: Math.max(0, Math.min(MAX_QTY, q)) }));

  if (!datesOk) {
    return (
      <EmptyState
        title="Choose your dates first"
        description="We need a check-in and check-out date before we can price your stay."
        action={
          <Link
            to={roomId ? `/rooms/${roomId}` : '/'}
            className="rounded-md bg-enamel px-4 py-2.5 text-sm font-medium text-white"
          >
            Choose dates
          </Link>
        }
      />
    );
  }
  if (room.isPending) return <Skeleton className="h-96 w-full" aria-busy="true" />;
  if (room.isError) return <ErrorState error={room.error} onRetry={() => room.refetch()} />;

  const r = room.data;
  const q = quote.data;
  const byCategory = (services.data ?? []).reduce<Record<string, Service[]>>((acc, s) => {
    (acc[s.category] ??= []).push(s);
    return acc;
  }, {});

  return (
    <div>
      <Link
        to={`/rooms/${r.id}?checkIn=${checkIn}&checkOut=${checkOut}`}
        className="mb-5 inline-flex items-center gap-1 text-sm font-medium text-enamel hover:underline"
      >
        <ChevronLeft className="size-4" aria-hidden /> Back to room
      </Link>
      <h1 className="display text-3xl sm:text-4xl">Review and confirm</h1>

      <div className="mt-8 grid gap-8 lg:grid-cols-5">
        <div className="space-y-8 lg:col-span-3">
          <section aria-labelledby="stay" className="flex gap-4 rounded-xl border border-line bg-white p-4">
            <RoomImage room={r} className="size-24 shrink-0 rounded-md sm:size-32" />
            <div>
              <h2 id="stay" className="display text-xl">
                {r.name}
              </h2>
              <p className="mt-1 flex items-center gap-2 text-sm text-muted">
                <span className="plate text-xs">{r.number}</span>
                {roomTypeLabel(r.type)} room, sleeps {r.capacity}
              </p>
              <p className="mt-3 text-sm">
                {fmtDate(checkIn)} to {fmtDate(checkOut)}
              </p>
            </div>
          </section>

          <section aria-labelledby="extras">
            <h2 id="extras" className="display text-xl">
              Add extras
            </h2>
            <p className="mt-1 text-sm text-muted">Optional. They are added to your booking and charged at the hotel.</p>
            {services.isPending ? (
              <Skeleton className="mt-4 h-32 w-full" />
            ) : services.isError ? (
              <p className="mt-4 text-sm text-muted">Extras are unavailable right now. You can still book the room.</p>
            ) : (services.data ?? []).length === 0 ? (
              <p className="mt-4 text-sm text-muted">There are no extras to add yet.</p>
            ) : (
              <div className="mt-4 space-y-5">
                {Object.entries(byCategory).map(([cat, items]) => (
                  <div key={cat}>
                    <h3 className="mb-2 text-sm font-medium text-muted">{categoryLabel(cat)}</h3>
                    <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                      {items.map((s) => {
                        const qty = selected[s.id] ?? 0;
                        return (
                          <li key={s.id} className="flex items-center justify-between gap-4 p-3">
                            <div className="min-w-0">
                              <p className="font-medium">{s.name}</p>
                              <p className="text-sm text-muted">
                                {money(s.price)}
                                {s.description ? `, ${s.description}` : ''}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                aria-label={`Remove one ${s.name}`}
                                disabled={qty === 0}
                                onClick={() => setQty(s.id, qty - 1)}
                                className="rounded-md border border-line p-1.5 hover:border-enamel disabled:opacity-40"
                              >
                                <Minus className="size-4" />
                              </button>
                              <span className="w-8 text-center text-sm font-medium" aria-live="polite">
                                {qty}
                              </span>
                              <button
                                type="button"
                                aria-label={`Add one ${s.name}`}
                                disabled={qty >= MAX_QTY}
                                onClick={() => setQty(s.id, qty + 1)}
                                className="rounded-md border border-line p-1.5 hover:border-enamel disabled:opacity-40"
                              >
                                <Plus className="size-4" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section aria-labelledby="guest">
            <h2 id="guest" className="display text-xl">
              Guest
            </h2>
            <div className="mt-3 rounded-xl border border-line bg-white p-4 text-sm">
              <p className="font-medium">{user?.fullName}</p>
              <p className="text-muted">{user?.email}</p>
              {user?.phone && <p className="text-muted">{user.phone}</p>}
            </div>
          </section>

          <section aria-labelledby="payment">
            <h2 id="payment" className="display text-xl">
              Payment
            </h2>
            <p className="mt-3 rounded-xl border border-line bg-white p-4 text-sm text-muted">
              Pay at the hotel when you arrive. Your booking is confirmed straight away, and you can cancel free of
              charge from My bookings until the day of arrival.
            </p>
          </section>
        </div>

        <aside className="lg:col-span-2" aria-label="Price summary">
          <div className="rounded-xl border border-line bg-white p-5 lg:sticky lg:top-24">
            <h2 className="display text-xl">Price</h2>
            <div className="mt-4" aria-live="polite">
              {quote.isPending ? (
                <Skeleton className="h-32 w-full" />
              ) : quote.isError ? (
                <p role="alert" className="text-sm text-rose-700">
                  {errorMessage(quote.error)}
                </p>
              ) : q ? (
                <PriceBreakdown quote={q.quote} taxRate={q.taxRate} nightly={q.nightly} discountCode={q.discountCode} />
              ) : null}
            </div>

            <div className="mt-5 border-t border-line pt-4">
              {q?.discountCode ? (
                <p className="flex items-center justify-between gap-2 rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
                  <span className="inline-flex items-center gap-2">
                    <Tag className="size-4" aria-hidden /> Code {q.discountCode} applied
                  </span>
                  <button
                    type="button"
                    aria-label="Remove discount code"
                    className="rounded p-1 hover:bg-emerald-100"
                    onClick={() => {
                      setCode('');
                      setCodeInput('');
                    }}
                  >
                    <X className="size-4" />
                  </button>
                </p>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setConflict('');
                    setCode(codeInput.trim().toUpperCase());
                  }}
                >
                  <label htmlFor="discount-code" className="mb-1.5 block text-sm font-medium">
                    Discount code
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="discount-code"
                      value={codeInput}
                      onChange={(e) => setCodeInput(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={20}
                      aria-describedby={q?.discountError ? 'discount-error' : undefined}
                      className={`${inputCls(!!q?.discountError)} uppercase`}
                    />
                    <Button type="submit" variant="secondary" disabled={!codeInput.trim()} loading={!!code && quote.isFetching}>
                      Apply
                    </Button>
                  </div>
                  {q?.discountError && (
                    <p id="discount-error" role="alert" className="mt-1 text-xs font-medium text-rose-700">
                      {q.discountError}
                    </p>
                  )}
                </form>
              )}
            </div>

            {(conflict || (q && !q.available)) && (
              <p role="alert" className="mt-4 rounded-md bg-rose-50 p-3 text-sm text-rose-900">
                {conflict || 'This room is no longer free for those dates.'}{' '}
                <Link to="/" className="font-medium underline">
                  Search again
                </Link>
              </p>
            )}

            <Button
              className="mt-5 w-full py-3"
              loading={create.isPending}
              disabled={!q || !q.available || quote.isFetching}
              onClick={() => {
                setConflict('');
                create.mutate();
              }}
            >
              Confirm booking
            </Button>
            <p className="mt-3 text-xs text-muted">
              By confirming you agree to pay the total above at the hotel.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
