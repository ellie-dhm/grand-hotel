import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Star } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import DateRangeFields from '../components/DateRangeFields';
import { RoomImage } from '../components/RoomCard';
import { Stars, StarInput } from '../components/Stars';
import { BookingStatusBadge } from '../components/StatusBadge';
import { Button, ConfirmDialog, EmptyState, ErrorState, Field, inputCls, Modal, Skeleton, Tabs } from '../components/ui';
import { api } from '../lib/api';
import { fetchPdf, saveBlob, viewBlob } from '../lib/download';
import { applyServerErrors, errorMessage, fieldErrors } from '../lib/forms';
import { fmtDate, money, todayISO } from '../lib/format';
import { useDocumentTitle } from '../lib/hooks';
import { dateRangeSchema, reviewFormSchema } from '../lib/schemas';
import type { z } from 'zod';
import type { Booking } from '../lib/types';

type Tab = 'upcoming' | 'past' | 'cancelled';

export default function MyBookingsPage() {
  useDocumentTitle('My bookings');
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('upcoming');
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [editTarget, setEditTarget] = useState<Booking | null>(null);
  const [reviewTarget, setReviewTarget] = useState<Booking | null>(null);

  const bookings = useQuery({ queryKey: ['my-bookings'], queryFn: () => api.get<Booking[]>('/bookings/mine') });

  const groups = useMemo(() => {
    const all = bookings.data ?? [];
    return {
      upcoming: all
        .filter((b) => b.status === 'confirmed' || b.status === 'checked_in')
        .sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
      past: all.filter((b) => b.status === 'checked_out'),
      cancelled: all.filter((b) => b.status === 'cancelled'),
    };
  }, [bookings.data]);

  const cancel = useMutation({
    mutationFn: (id: string) => api.post<Booking>(`/bookings/${id}/cancel`),
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ['my-bookings'] });
      toast.success(`Booking ${b.reference} cancelled. The room has been released.`);
      setCancelTarget(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setCancelTarget(null);
    },
  });

  const list = groups[tab];

  return (
    <div>
      <h1 className="display text-3xl sm:text-4xl">My bookings</h1>

      <div className="mt-6">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'upcoming', label: 'Upcoming', count: groups.upcoming.length },
            { id: 'past', label: 'Past stays', count: groups.past.length },
            { id: 'cancelled', label: 'Cancelled', count: groups.cancelled.length },
          ]}
        />
      </div>

      <div className="mt-6">
        {bookings.isPending ? (
          <div className="space-y-4" aria-busy="true" aria-label="Loading bookings">
            <Skeleton className="h-40 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : bookings.isError ? (
          <ErrorState error={bookings.error} onRetry={() => bookings.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            title={
              tab === 'upcoming' ? 'No upcoming stays' : tab === 'past' ? 'No past stays yet' : 'No cancelled bookings'
            }
            description={
              tab === 'upcoming'
                ? 'When you book a room it appears here, and you can change or cancel it.'
                : tab === 'past'
                  ? 'After you check out, your stay and its invoice show up here.'
                  : undefined
            }
            action={
              tab === 'upcoming' ? (
                <Link to="/" className="rounded-md bg-enamel px-4 py-2.5 text-sm font-medium text-white">
                  Find a room
                </Link>
              ) : undefined
            }
          />
        ) : (
          <ul className="space-y-4">
            {list.map((b) => (
              <li key={b.id}>
                <BookingCard booking={b} onCancel={() => setCancelTarget(b)} onEdit={() => setEditTarget(b)} onReview={() => setReviewTarget(b)} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={!!cancelTarget}
        title="Cancel this booking?"
        message={
          cancelTarget
            ? `Booking ${cancelTarget.reference} for ${fmtDate(cancelTarget.checkIn)} to ${fmtDate(cancelTarget.checkOut)} will be cancelled and the room released. This cannot be undone.`
            : ''
        }
        confirmLabel="Cancel booking"
        cancelLabel="Keep booking"
        danger
        loading={cancel.isPending}
        onConfirm={() => cancelTarget && cancel.mutate(cancelTarget.id)}
        onClose={() => setCancelTarget(null)}
      />
      <ModifyDialog booking={editTarget} onClose={() => setEditTarget(null)} />
      {reviewTarget && <ReviewDialog key={reviewTarget.id} booking={reviewTarget} onClose={() => setReviewTarget(null)} />}
    </div>
  );
}

function BookingCard({
  booking: b,
  onCancel,
  onEdit,
  onReview,
}: {
  booking: Booking;
  onCancel: () => void;
  onEdit: () => void;
  onReview: () => void;
}) {
  const [busy, setBusy] = useState<'view' | 'download' | null>(null);
  const today = todayISO();
  const canModify = b.status === 'confirmed' && b.checkIn > today;
  const canCancel = b.status === 'confirmed' && b.checkIn >= today;

  const invoice = async (mode: 'view' | 'download') => {
    setBusy(mode);
    const filename = `invoice-${b.reference}.pdf`;
    // a tab must be opened during the click itself, before the network request, or browsers block it
    const tab = mode === 'view' ? window.open('', '_blank') : null;
    try {
      const pdf = await fetchPdf(`/bookings/${b.id}/invoice`);
      if (mode === 'view') viewBlob(pdf, tab, filename);
      else saveBlob(pdf, filename);
    } catch (e) {
      tab?.close();
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-line bg-white p-4 sm:flex-row" aria-label={`Booking ${b.reference}`}>
      <RoomImage room={b.room} className="h-32 w-full shrink-0 rounded-md sm:h-auto sm:w-40" />
      <div className="flex-1">
        <div className="flex flex-wrap items-center gap-3">
          <span className="plate text-sm">{b.room.number}</span>
          <h2 className="display text-lg">{b.room.name}</h2>
          <BookingStatusBadge status={b.status} />
        </div>
        <p className="mt-2 text-sm">
          {fmtDate(b.checkIn)} to {fmtDate(b.checkOut)}, {b.nights} night{b.nights === 1 ? '' : 's'}
        </p>
        <p className="text-sm text-muted">Reference {b.reference}</p>
        {b.bookingServices.length > 0 && (
          <p className="mt-1 text-sm text-muted">
            Extras: {b.bookingServices.map((s) => `${s.quantity} x ${s.service.name}`).join(', ')}
          </p>
        )}
        {b.discountAmount > 0 && (
          <p className="mt-1 text-sm text-emerald-800">
            Code {b.discountCode} saved you {money(b.discountAmount)}
          </p>
        )}
        {b.review && (
          <p className="mt-2 flex items-center gap-2 text-sm">
            <Stars value={b.review.rating} /> <span className="text-muted">Your review</span>
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p>
            <span className="display text-xl">{money(b.total)}</span>
            <span className="text-sm text-muted"> total with tax</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {b.status === 'checked_out' && (
              <>
                <Button variant="secondary" size="sm" loading={busy === 'view'} disabled={busy !== null} onClick={() => invoice('view')}>
                  View invoice
                </Button>
                <Button variant="secondary" size="sm" loading={busy === 'download'} disabled={busy !== null} onClick={() => invoice('download')}>
                  <Download className="size-4" aria-hidden /> Download PDF
                </Button>
              </>
            )}
            {b.status === 'checked_out' && !b.review && (
              <Button size="sm" onClick={onReview}>
                <Star className="size-4" aria-hidden /> Leave a review
              </Button>
            )}
            {canModify && (
              <Button variant="secondary" size="sm" onClick={onEdit}>
                Change dates
              </Button>
            )}
            {canCancel && (
              <Button variant="ghost" size="sm" className="text-rose-700 hover:bg-rose-50" onClick={onCancel}>
                Cancel booking
              </Button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
}

function ModifyDialog({ booking, onClose }: { booking: Booking | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [dates, setDates] = useState({ checkIn: '', checkOut: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  // reset the form each time a different booking is opened
  if (booking && openedFor !== booking.id) {
    setOpenedFor(booking.id);
    setDates({ checkIn: booking.checkIn, checkOut: booking.checkOut });
    setErrors({});
    setServerError('');
  }
  if (!booking && openedFor) setOpenedFor(null);

  const save = useMutation({
    mutationFn: () => api.patch<Booking>(`/bookings/${booking!.id}`, dates),
    onSuccess: (b) => {
      qc.invalidateQueries({ queryKey: ['my-bookings'] });
      toast.success(`Booking ${b.reference} updated. New total ${money(b.total)}.`);
      onClose();
    },
    onError: (e) => setServerError(errorMessage(e)),
  });

  const submit = () => {
    setServerError('');
    const r = dateRangeSchema.safeParse(dates);
    if (!r.success) return setErrors(fieldErrors(r.error));
    setErrors({});
    save.mutate();
  };

  return (
    <Modal open={!!booking} onClose={onClose} title="Change your dates">
      <p className="mb-4 text-sm text-muted">
        We check the room is free for the new dates and recalculate the price.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <DateRangeFields {...dates} onChange={setDates} errors={errors} idPrefix="modify" />
      </div>
      {serverError && (
        <p role="alert" className="mt-4 rounded-md bg-rose-50 p-3 text-sm text-rose-900">
          {serverError}
        </p>
      )}
      <div className="mt-6 flex justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>
          Keep current dates
        </Button>
        <Button loading={save.isPending} onClick={submit}>
          Save new dates
        </Button>
      </div>
    </Modal>
  );
}

type ReviewValues = z.infer<typeof reviewFormSchema>;

function ReviewDialog({ booking, onClose }: { booking: Booking; onClose: () => void }) {
  const qc = useQueryClient();
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ReviewValues>({
    resolver: zodResolver(reviewFormSchema),
    defaultValues: { rating: 0, comment: '' },
  });
  const rating = watch('rating');

  const onSubmit = async (v: ReviewValues) => {
    try {
      await api.post(`/bookings/${booking.id}/review`, v);
      toast.success('Thanks for your review');
      qc.invalidateQueries({ queryKey: ['my-bookings'] });
      qc.invalidateQueries({ queryKey: ['reviews', booking.roomId] });
      qc.invalidateQueries({ queryKey: ['room', booking.roomId] });
      qc.invalidateQueries({ queryKey: ['rooms'] });
      onClose();
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(errorMessage(e));
    }
  };

  return (
    <Modal open onClose={onClose} title={`Review ${booking.room.name}`}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div>
          <p className="mb-1.5 text-sm font-medium">How was your stay?</p>
          <StarInput
            value={rating}
            invalid={!!errors.rating}
            onChange={(n) => setValue('rating', n, { shouldValidate: true })}
          />
          {errors.rating && (
            <p role="alert" className="text-xs font-medium text-rose-700">
              {errors.rating.message}
            </p>
          )}
        </div>
        <Field label="Comment (optional)" htmlFor="rv-comment" error={errors.comment?.message} hint="Shown publicly with your first name and last initial.">
          <textarea id="rv-comment" rows={4} maxLength={1000} {...register('comment')} className={inputCls(!!errors.comment)} />
        </Field>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Not now
          </Button>
          <Button type="submit" loading={isSubmitting}>
            Post review
          </Button>
        </div>
      </form>
    </Modal>
  );
}
