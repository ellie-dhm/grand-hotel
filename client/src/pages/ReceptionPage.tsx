import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import DateRangeFields from '../components/DateRangeFields';
import PriceBreakdown from '../components/PriceBreakdown';
import { BookingStatusBadge, RoomStatusBadge } from '../components/StatusBadge';
import { Button, EmptyState, ErrorState, Field, inputCls, Modal, Skeleton, Tabs } from '../components/ui';
import { api } from '../lib/api';
import { applyServerErrors, errorMessage, fieldErrors } from '../lib/forms';
import { addDays, categoryLabel, fmtDate, money, roomTypeLabel, todayISO } from '../lib/format';
import { useDebounced, useDocumentTitle } from '../lib/hooks';
import { dateRangeSchema, roomStatuses, walkInGuestSchema } from '../lib/schemas';
import type { Booking, QuoteResponse, Room, RoomStatus, Service, User } from '../lib/types';
import { cn } from '../lib/cn';

type Tab = 'desk' | 'rooms' | 'walkin';

export default function ReceptionPage() {
  useDocumentTitle('Reception');
  const [tab, setTab] = useState<Tab>('desk');
  return (
    <div>
      <h1 className="display text-3xl sm:text-4xl">Reception</h1>
      <div className="mt-6">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'desk', label: 'Front desk' },
            { id: 'rooms', label: 'Rooms' },
            { id: 'walkin', label: 'Walk-in booking' },
          ]}
        />
      </div>
      <div className="mt-6">
        {tab === 'desk' && <FrontDesk />}
        {tab === 'rooms' && <RoomBoard />}
        {tab === 'walkin' && <WalkIn />}
      </div>
    </div>
  );
}

const refreshAll = (qc: ReturnType<typeof useQueryClient>) => {
  for (const key of ['bookings', 'rooms', 'rooms-manage', 'my-bookings']) qc.invalidateQueries({ queryKey: [key] });
};

// ---------------------------------------------------------------- front desk
function FrontDesk() {
  const [search, setSearch] = useState('');
  const confirmed = useQuery({
    queryKey: ['bookings', 'confirmed'],
    queryFn: () => api.get<Booking[]>('/bookings', { status: 'confirmed' }),
  });
  const inHouse = useQuery({
    queryKey: ['bookings', 'checked_in'],
    queryFn: () => api.get<Booking[]>('/bookings', { status: 'checked_in' }),
  });

  if (confirmed.isPending || inHouse.isPending) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading bookings">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }
  if (confirmed.isError || inHouse.isError) {
    return (
      <ErrorState
        error={confirmed.error ?? inHouse.error}
        onRetry={() => {
          confirmed.refetch();
          inHouse.refetch();
        }}
      />
    );
  }

  const today = todayISO();
  const s = search.trim().toLowerCase();
  const match = (b: Booking) =>
    !s || b.guest.fullName.toLowerCase().includes(s) || b.reference.toLowerCase().includes(s) || b.room.number.includes(s);

  const arrivals = confirmed.data.filter((b) => b.checkIn <= today && b.checkOut > today && match(b));
  const upcoming = confirmed.data.filter((b) => b.checkIn > today && match(b));
  const staying = inHouse.data.filter(match);

  return (
    <div className="space-y-10">
      <div className="max-w-sm">
        <Field label="Find a guest, reference or room number" htmlFor="desk-search">
          <input
            id="desk-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="For example Rivera, 8F3A9C21 or 102"
            className={inputCls()}
          />
        </Field>
      </div>

      <DeskSection title="Arriving today" empty="Nobody is waiting to check in." rows={arrivals} mode="arrival" />
      <DeskSection title="In the hotel" empty="No guests are checked in right now." rows={staying} mode="inhouse" />
      <DeskSection title="Upcoming arrivals" empty="No future arrivals." rows={upcoming} mode="upcoming" />
    </div>
  );
}

function DeskSection({
  title,
  empty,
  rows,
  mode,
}: {
  title: string;
  empty: string;
  rows: Booking[];
  mode: 'arrival' | 'inhouse' | 'upcoming';
}) {
  return (
    <section aria-label={title}>
      <h2 className="display text-xl">
        {title} <span className="text-base font-normal text-muted">({rows.length})</span>
      </h2>
      {rows.length === 0 ? (
        <p className="mt-3 rounded-xl border border-dashed border-line bg-white p-4 text-sm text-muted">{empty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-white">
          {rows.map((b) => (
            <li key={b.id}>
              <DeskRow booking={b} mode={mode} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DeskRow({ booking: b, mode }: { booking: Booking; mode: 'arrival' | 'inhouse' | 'upcoming' }) {
  const qc = useQueryClient();
  const [adding, setAdding] = useState(false);
  const today = todayISO();

  const checkIn = useMutation({
    mutationFn: () => api.post<Booking>(`/bookings/${b.id}/check-in`),
    onSuccess: () => {
      toast.success(`${b.guest.fullName} is checked in to room ${b.room.number}`);
      refreshAll(qc);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const checkOut = useMutation({
    mutationFn: () => api.post<Booking>(`/bookings/${b.id}/check-out`),
    onSuccess: () => {
      toast.success(`${b.guest.fullName} is checked out. Room ${b.room.number} is now marked for cleaning.`);
      refreshAll(qc);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="plate text-lg">{b.room.number}</span>
        <div>
          <p className="font-medium">{b.guest.fullName}</p>
          <p className="text-sm text-muted">
            {fmtDate(b.checkIn)} to {fmtDate(b.checkOut)}, {b.nights} night{b.nights === 1 ? '' : 's'}. Ref {b.reference}
          </p>
          <p className="text-sm text-muted">
            {b.guest.phone ? `${b.guest.phone}, ` : ''}
            {money(b.total)} total
            {b.bookingServices.length > 0 && `, ${b.bookingServices.length} extra${b.bookingServices.length === 1 ? '' : 's'}`}
          </p>
          {mode === 'inhouse' && b.checkOut <= today && (
            <p className="mt-1 text-sm font-medium text-amber-800">Due to leave today</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <BookingStatusBadge status={b.status} />
        {mode === 'arrival' && (
          <Button size="sm" loading={checkIn.isPending} onClick={() => checkIn.mutate()}>
            Check in
          </Button>
        )}
        {mode === 'inhouse' && (
          <>
            <Button variant="secondary" size="sm" onClick={() => setAdding(true)}>
              Add extra
            </Button>
            <Button size="sm" loading={checkOut.isPending} onClick={() => checkOut.mutate()}>
              Check out
            </Button>
          </>
        )}
      </div>
      {adding && <AddExtraDialog booking={b} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddExtraDialog({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const qc = useQueryClient();
  const services = useQuery({ queryKey: ['services'], queryFn: () => api.get<Service[]>('/services') });
  const [serviceId, setServiceId] = useState('');
  const [quantity, setQuantity] = useState(1);

  const add = useMutation({
    mutationFn: () => api.post<Booking>(`/bookings/${booking.id}/services`, { serviceId, quantity }),
    onSuccess: (b) => {
      toast.success(`Added to room ${booking.room.number}. New total ${money(b.total)}.`);
      refreshAll(qc);
      onClose();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <Modal open onClose={onClose} title={`Add an extra to room ${booking.room.number}`}>
      {services.isPending ? (
        <Skeleton className="h-24 w-full" />
      ) : services.isError ? (
        <ErrorState error={services.error} onRetry={() => services.refetch()} />
      ) : (
        <div className="space-y-4">
          <Field label="Service" htmlFor="extra-service">
            <select id="extra-service" value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={inputCls()}>
              <option value="">Choose a service</option>
              {services.data.map((s) => (
                <option key={s.id} value={s.id}>
                  {categoryLabel(s.category)}: {s.name} ({money(s.price)})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Quantity" htmlFor="extra-qty">
            <input
              id="extra-qty"
              type="number"
              min={1}
              max={50}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
              className={inputCls()}
            />
          </Field>
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={!serviceId} loading={add.isPending} onClick={() => add.mutate()}>
              Add to booking
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- room board
function RoomBoard() {
  const qc = useQueryClient();
  const rooms = useQuery({ queryKey: ['rooms-manage'], queryFn: () => api.get<Room[]>('/rooms/manage') });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: RoomStatus }) => api.patch<Room>(`/rooms/${id}/status`, { status }),
    onSuccess: (r) => {
      toast.success(`Room ${r.number} is now ${r.status}`);
      refreshAll(qc);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (rooms.isPending)
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading rooms">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-36" />
        ))}
      </div>
    );
  if (rooms.isError) return <ErrorState error={rooms.error} onRetry={() => rooms.refetch()} />;

  const list = rooms.data.filter((r) => r.isActive);
  if (!list.length) return <EmptyState title="No rooms yet" description="An administrator can add rooms from the Admin page." />;

  return (
    <>
      <p className="mb-4 text-sm text-muted">
        After a guest checks out the room is set to Cleaning. Mark it Available when housekeeping is done.
      </p>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((r) => (
          <li key={r.id} className="rounded-xl border border-line bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="plate text-lg">{r.number}</span>
                <p className="mt-2 font-medium">{r.name}</p>
                <p className="text-sm text-muted">{roomTypeLabel(r.type)}, sleeps {r.capacity}</p>
              </div>
              <RoomStatusBadge status={r.liveStatus ?? r.status} />
            </div>
            <div className="mt-4 flex items-end gap-2">
              <Field label="Set status" htmlFor={`status-${r.id}`} className="flex-1">
                <select
                  id={`status-${r.id}`}
                  value={r.status}
                  disabled={setStatus.isPending}
                  onChange={(e) => setStatus.mutate({ id: r.id, status: e.target.value as RoomStatus })}
                  className={inputCls()}
                >
                  {roomStatuses.map((s) => (
                    <option key={s} value={s}>
                      {s.charAt(0).toUpperCase() + s.slice(1)}
                    </option>
                  ))}
                </select>
              </Field>
              {r.status === 'cleaning' && (
                <Button size="sm" onClick={() => setStatus.mutate({ id: r.id, status: 'available' })}>
                  Mark clean
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

// ---------------------------------------------------------------- walk-in
type GuestValues = z.infer<typeof walkInGuestSchema>;

function WalkIn() {
  const qc = useQueryClient();
  const [dates, setDates] = useState({ checkIn: todayISO(), checkOut: addDays(todayISO(), 1) });
  const [roomId, setRoomId] = useState('');
  const [mode, setMode] = useState<'existing' | 'new'>('existing');
  const [search, setSearch] = useState('');
  const [guest, setGuest] = useState<User | null>(null);
  const debounced = useDebounced(search.trim(), 300);

  const parsed = dateRangeSchema.safeParse(dates);
  const errors = parsed.success ? {} : fieldErrors(parsed.error);

  const rooms = useQuery({
    queryKey: ['rooms', { walkIn: dates }],
    enabled: parsed.success,
    queryFn: () => api.get<Room[]>('/rooms', dates),
  });
  const selectedRoom = rooms.data?.find((r) => r.id === roomId);

  const guests = useQuery({
    queryKey: ['guests', debounced],
    enabled: mode === 'existing' && debounced.length >= 2,
    queryFn: () => api.get<User[]>('/users', { q: debounced }),
  });

  const quote = useQuery({
    queryKey: ['quote', selectedRoom?.id, dates],
    enabled: parsed.success && !!selectedRoom,
    queryFn: () => api.post<QuoteResponse>('/quote', { roomId: selectedRoom!.id, ...dates }),
  });

  const form = useForm<GuestValues>({
    resolver: zodResolver(walkInGuestSchema),
    defaultValues: { fullName: '', email: '', phone: '' },
  });

  const book = useMutation({
    mutationFn: (guestId: string) => api.post<Booking>('/bookings', { roomId: selectedRoom!.id, ...dates, guestId }),
    onSuccess: (b) => {
      toast.success(`Booking ${b.reference} created for ${b.guest.fullName}, room ${b.room.number}`);
      refreshAll(qc);
      setRoomId('');
      setGuest(null);
      setSearch('');
      form.reset();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const create = async () => {
    if (!selectedRoom) return toast.error('Choose a room first');
    if (mode === 'existing') {
      if (!guest) return toast.error('Choose a guest first');
      return book.mutate(guest.id);
    }
    await form.handleSubmit(async (v) => {
      try {
        const g = await api.post<User>('/users/guests', {
          fullName: v.fullName,
          email: v.email,
          phone: v.phone || undefined,
        });
        book.mutate(g.id);
      } catch (e) {
        if (!applyServerErrors(e, form.setError)) toast.error(errorMessage(e));
      }
    })();
  };

  return (
    <div className="grid gap-8 lg:grid-cols-5">
      <div className="space-y-8 lg:col-span-3">
        <section aria-labelledby="wi-dates">
          <h2 id="wi-dates" className="display text-xl">
            1. Dates
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-line bg-white p-4">
            <DateRangeFields {...dates} onChange={setDates} errors={errors} idPrefix="walkin" />
          </div>
        </section>

        <section aria-labelledby="wi-room">
          <h2 id="wi-room" className="display text-xl">
            2. Room
          </h2>
          <div className="mt-3">
            {!parsed.success ? (
              <p className="text-sm text-muted">Fix the dates to see free rooms.</p>
            ) : rooms.isPending ? (
              <Skeleton className="h-32 w-full" />
            ) : rooms.isError ? (
              <ErrorState error={rooms.error} onRetry={() => rooms.refetch()} />
            ) : rooms.data.length === 0 ? (
              <EmptyState title="No rooms are free for those dates" description="Try a different date range." />
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Available rooms">
                {rooms.data.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={r.id === selectedRoom?.id}
                      onClick={() => setRoomId(r.id)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-xl border bg-white p-3 text-left transition-colors',
                        r.id === selectedRoom?.id ? 'border-enamel ring-2 ring-enamel/20' : 'border-line hover:border-enamel',
                      )}
                    >
                      <span className="plate text-lg">{r.number}</span>
                      <span>
                        <span className="block font-medium">{r.name}</span>
                        <span className="block text-sm text-muted">
                          {roomTypeLabel(r.type)}, sleeps {r.capacity}, {money(r.pricePerNight)} per night
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section aria-labelledby="wi-guest">
          <h2 id="wi-guest" className="display text-xl">
            3. Guest
          </h2>
          <div className="mt-3 rounded-xl border border-line bg-white p-4">
            <div className="mb-4 flex gap-2" role="radiogroup" aria-label="Guest type">
              {(['existing', 'new'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    'rounded-md border px-3 py-1.5 text-sm font-medium',
                    mode === m ? 'border-enamel bg-enamel-soft text-enamel' : 'border-line text-muted',
                  )}
                >
                  {m === 'existing' ? 'Existing guest' : 'New guest'}
                </button>
              ))}
            </div>

            {mode === 'existing' ? (
              <div className="space-y-3">
                <Field label="Search by name or email" htmlFor="guest-search">
                  <input
                    id="guest-search"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className={inputCls()}
                  />
                </Field>
                {guest && (
                  <p className="rounded-md bg-enamel-soft p-3 text-sm">
                    Selected: <strong>{guest.fullName}</strong> ({guest.email})
                  </p>
                )}
                {debounced.length >= 2 &&
                  (guests.isPending ? (
                    <Skeleton className="h-16 w-full" />
                  ) : guests.isError ? (
                    <p role="alert" className="text-sm text-rose-700">
                      {errorMessage(guests.error)}
                    </p>
                  ) : guests.data.length === 0 ? (
                    <p className="text-sm text-muted">No guests found. Switch to New guest to add them.</p>
                  ) : (
                    <ul className="divide-y divide-line rounded-md border border-line">
                      {guests.data.map((g) => (
                        <li key={g.id}>
                          <button
                            type="button"
                            onClick={() => setGuest(g)}
                            className="w-full px-3 py-2 text-left text-sm hover:bg-bone"
                          >
                            <span className="font-medium">{g.fullName}</span>{' '}
                            <span className="text-muted">{g.email}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ))}
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Full name" htmlFor="wi-name" error={form.formState.errors.fullName?.message}>
                  <input id="wi-name" {...form.register('fullName')} className={inputCls(!!form.formState.errors.fullName)} />
                </Field>
                <Field label="Email" htmlFor="wi-email" error={form.formState.errors.email?.message}>
                  <input id="wi-email" type="email" {...form.register('email')} className={inputCls(!!form.formState.errors.email)} />
                </Field>
                <Field label="Phone (optional)" htmlFor="wi-phone" error={form.formState.errors.phone?.message}>
                  <input id="wi-phone" type="tel" {...form.register('phone')} className={inputCls(!!form.formState.errors.phone)} />
                </Field>
              </div>
            )}
          </div>
        </section>
      </div>

      <aside className="lg:col-span-2" aria-label="Walk-in summary">
        <div className="rounded-xl border border-line bg-white p-5 lg:sticky lg:top-24">
          <h2 className="display text-xl">Summary</h2>
          {selectedRoom ? (
            <p className="mt-2 text-sm text-muted">
              Room {selectedRoom.number}, {fmtDate(dates.checkIn)} to {fmtDate(dates.checkOut)}
            </p>
          ) : (
            <p className="mt-2 text-sm text-muted">Choose dates and a room to see the price.</p>
          )}
          <div className="mt-4">
            {quote.isPending && selectedRoom ? (
              <Skeleton className="h-28 w-full" />
            ) : quote.data ? (
              <PriceBreakdown quote={quote.data.quote} taxRate={quote.data.taxRate} />
            ) : null}
          </div>
          <Button className="mt-5 w-full py-3" loading={book.isPending || form.formState.isSubmitting} onClick={create}>
            Create booking
          </Button>
        </div>
      </aside>
    </div>
  );
}
