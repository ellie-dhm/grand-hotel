import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import DateRangeFields from '../components/DateRangeFields';
import RoomCard, { RoomCardSkeleton } from '../components/RoomCard';
import { Button, EmptyState, ErrorState, Field, inputCls } from '../components/ui';
import { api } from '../lib/api';
import { fieldErrors } from '../lib/forms';
import { nightsBetween, roomTypeLabel } from '../lib/format';
import { useDocumentTitle } from '../lib/hooks';
import { roomTypes, searchSchema } from '../lib/schemas';
import type { Room, RoomType } from '../lib/types';

const num = (v: string | null) => {
  if (v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/** URL ↔ typed search values. The URL is the source of truth, so searches can be shared and bookmarked. */
function readParams(sp: URLSearchParams) {
  return {
    checkIn: sp.get('checkIn') || undefined,
    checkOut: sp.get('checkOut') || undefined,
    guests: num(sp.get('guests')),
    type: (sp.get('type') || undefined) as RoomType | undefined,
    minPrice: num(sp.get('minPrice')),
    maxPrice: num(sp.get('maxPrice')),
  };
}

export default function HomePage() {
  useDocumentTitle('Find a room');
  const [sp, setSp] = useSearchParams();
  const applied = useMemo(() => readParams(sp), [sp]);
  const valid = useMemo(() => searchSchema.safeParse(applied), [applied]);

  const [form, setForm] = useState({
    checkIn: applied.checkIn ?? '',
    checkOut: applied.checkOut ?? '',
    guests: applied.guests?.toString() ?? '',
    type: applied.type ?? '',
    minPrice: applied.minPrice?.toString() ?? '',
    maxPrice: applied.maxPrice?.toString() ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<'asc' | 'desc'>('asc');

  const rooms = useQuery({
    queryKey: ['rooms', applied],
    enabled: valid.success,
    queryFn: () =>
      api.get<Room[]>('/rooms', {
        checkIn: applied.checkIn,
        checkOut: applied.checkOut,
        capacity: applied.guests,
        type: applied.type,
        minPrice: applied.minPrice,
        maxPrice: applied.maxPrice,
      }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const values = {
      checkIn: form.checkIn || undefined,
      checkOut: form.checkOut || undefined,
      guests: num(form.guests),
      type: (form.type || undefined) as RoomType | undefined,
      minPrice: num(form.minPrice),
      maxPrice: num(form.maxPrice),
    };
    const result = searchSchema.safeParse(values);
    if (!result.success) {
      setErrors(fieldErrors(result.error));
      return;
    }
    setErrors({});
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(values)) if (v !== undefined) next.set(k, String(v));
    setSp(next);
  };

  const clear = () => {
    setForm({ checkIn: '', checkOut: '', guests: '', type: '', minPrice: '', maxPrice: '' });
    setErrors({});
    setSp({});
  };

  const hasFilters = [...sp.keys()].length > 0;
  const nights = applied.checkIn && applied.checkOut ? nightsBetween(applied.checkIn, applied.checkOut) : 0;
  const list = [...(rooms.data ?? [])].sort((a, b) =>
    sort === 'asc' ? a.pricePerNight - b.pricePerNight : b.pricePerNight - a.pricePerNight,
  );

  return (
    <div className="space-y-10">
      <section aria-labelledby="hero-title" className="max-w-3xl">
        <h1 id="hero-title" className="display text-4xl sm:text-5xl">
          Find a room for your dates
        </h1>
        <p className="mt-4 max-w-xl text-lg text-muted">
          Choose your dates and we show only the rooms that are free for every night of your stay.
        </p>
      </section>

      <form onSubmit={submit} noValidate className="rounded-xl border border-line bg-white p-4 sm:p-6" aria-label="Search rooms">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <DateRangeFields
            checkIn={form.checkIn}
            checkOut={form.checkOut}
            onChange={(v) => setForm((f) => ({ ...f, ...v }))}
            errors={errors}
            idPrefix="search"
          />
          <Field label="Guests" htmlFor="search-guests" error={errors.guests}>
            <input
              id="search-guests"
              type="number"
              inputMode="numeric"
              min={1}
              max={10}
              placeholder="Any"
              value={form.guests}
              onChange={(e) => setForm((f) => ({ ...f, guests: e.target.value }))}
              className={inputCls(!!errors.guests)}
            />
          </Field>
          <Field label="Room type" htmlFor="search-type" error={errors.type}>
            <select
              id="search-type"
              value={form.type}
              onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
              className={inputCls(!!errors.type)}
            >
              <option value="">Any type</option>
              {roomTypes.map((t) => (
                <option key={t} value={t}>
                  {roomTypeLabel(t)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Min price per night" htmlFor="search-min" error={errors.minPrice}>
            <input
              id="search-min"
              type="number"
              inputMode="decimal"
              min={0}
              placeholder="0"
              value={form.minPrice}
              onChange={(e) => setForm((f) => ({ ...f, minPrice: e.target.value }))}
              className={inputCls(!!errors.minPrice)}
            />
          </Field>
          <Field label="Max price per night" htmlFor="search-max" error={errors.maxPrice}>
            <input
              id="search-max"
              type="number"
              inputMode="decimal"
              min={0}
              placeholder="No limit"
              value={form.maxPrice}
              onChange={(e) => setForm((f) => ({ ...f, maxPrice: e.target.value }))}
              className={inputCls(!!errors.maxPrice)}
            />
          </Field>
          <div className="flex items-end gap-3 sm:col-span-2">
            <Button type="submit" className="flex-1 sm:flex-none">
              <Search className="size-4" aria-hidden /> Search rooms
            </Button>
            {hasFilters && (
              <Button variant="ghost" onClick={clear}>
                Clear filters
              </Button>
            )}
          </div>
        </div>
      </form>

      <section aria-live="polite">
        {!valid.success ? (
          <EmptyState
            title="Some search details are not valid"
            description="Check the dates and filters above, or clear them to see all rooms."
            action={<Button onClick={clear}>Clear filters</Button>}
          />
        ) : rooms.isPending ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading rooms">
            {Array.from({ length: 6 }, (_, i) => (
              <RoomCardSkeleton key={i} />
            ))}
          </div>
        ) : rooms.isError ? (
          <ErrorState error={rooms.error} onRetry={() => rooms.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            title={nights ? 'No rooms are free for those dates' : 'No rooms match your filters'}
            description={
              nights
                ? 'Try different dates, a shorter stay, or remove the type and price filters.'
                : 'Try a wider price range or fewer filters.'
            }
            action={hasFilters ? <Button onClick={clear}>Clear filters</Button> : undefined}
          />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">
                {list.length} room{list.length === 1 ? '' : 's'}
                {nights > 0 && ` free for ${nights} night${nights === 1 ? '' : 's'}`}
                {!nights && ' (choose dates to check availability)'}
              </p>
              <div className="flex items-center gap-2">
                <label htmlFor="sort" className="text-sm text-muted">
                  Sort by
                </label>
                <select
                  id="sort"
                  value={sort}
                  onChange={(e) => setSort(e.target.value as 'asc' | 'desc')}
                  className={inputCls() + ' !w-auto !py-1.5'}
                >
                  <option value="asc">Price, low to high</option>
                  <option value="desc">Price, high to low</option>
                </select>
              </div>
            </div>
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((room) => (
                <li key={room.id} className="flex">
                  <div className="flex w-full">
                    <RoomCard room={room} checkIn={applied.checkIn} checkOut={applied.checkOut} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </div>
  );
}
