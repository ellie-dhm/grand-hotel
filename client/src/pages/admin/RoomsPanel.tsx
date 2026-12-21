import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { RoomImage } from '../../components/RoomCard';
import { RoomStatusBadge } from '../../components/StatusBadge';
import { Button, ConfirmDialog, EmptyState, ErrorState, Field, inputCls, Modal, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { applyServerErrors, errorMessage } from '../../lib/forms';
import { amenityLabel, money, roomTypeLabel } from '../../lib/format';
import {
  IMAGE_MAX_BYTES,
  IMAGE_MAX_COUNT,
  IMAGE_TYPES,
  roomFormSchema,
  roomStatuses,
  roomTypes,
} from '../../lib/schemas';
import type { Room } from '../../lib/types';

type Values = z.infer<typeof roomFormSchema>;
const PRESET_AMENITIES = ['wifi', 'tv', 'air_conditioning', 'minibar', 'desk', 'balcony', 'bathtub', 'jacuzzi', 'coffee_machine'];

export default function RoomsPanel() {
  const qc = useQueryClient();
  const rooms = useQuery({ queryKey: ['rooms-manage'], queryFn: () => api.get<Room[]>('/rooms/manage') });
  // undefined = closed, null = creating, Room = editing
  const [editing, setEditing] = useState<Room | null | undefined>(undefined);
  const [removing, setRemoving] = useState<Room | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/rooms/${id}`),
    onSuccess: () => {
      toast.success('Room removed. Past bookings keep their history.');
      qc.invalidateQueries({ queryKey: ['rooms-manage'] });
      qc.invalidateQueries({ queryKey: ['rooms'] });
      setRemoving(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setRemoving(null);
    },
  });

  const list = rooms.data?.filter((r) => r.isActive) ?? [];

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Set prices, capacity, amenities and photos. Changes show on the guest site straight away.</p>
        <Button onClick={() => setEditing(null)}>
          <Plus className="size-4" aria-hidden /> Add room
        </Button>
      </div>

      {rooms.isPending ? (
        <Skeleton className="h-64 w-full" aria-busy="true" />
      ) : rooms.isError ? (
        <ErrorState error={rooms.error} onRetry={() => rooms.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState
          title="No rooms yet"
          description="Add your first room so guests can start booking."
          action={<Button onClick={() => setEditing(null)}>Add room</Button>}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[680px] text-left text-sm">
            <caption className="sr-only">Rooms</caption>
            <thead className="border-b border-line text-muted">
              <tr>
                <th scope="col" className="p-3 font-medium">Room</th>
                <th scope="col" className="p-3 font-medium">Type</th>
                <th scope="col" className="p-3 font-medium">Sleeps</th>
                <th scope="col" className="p-3 font-medium">Price per night</th>
                <th scope="col" className="p-3 font-medium">Status</th>
                <th scope="col" className="p-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((r) => (
                <tr key={r.id}>
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      <RoomImage room={r} className="size-12 shrink-0 rounded-md" />
                      <div>
                        <span className="plate text-sm">{r.number}</span>
                        <p className="mt-1 font-medium">{r.name}</p>
                      </div>
                    </div>
                  </td>
                  <td className="p-3">{roomTypeLabel(r.type)}</td>
                  <td className="p-3">{r.capacity}</td>
                  <td className="p-3">{money(r.pricePerNight)}</td>
                  <td className="p-3">
                    <RoomStatusBadge status={r.liveStatus ?? r.status} />
                  </td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" aria-label={`Edit room ${r.number}`} onClick={() => setEditing(r)}>
                        <Pencil className="size-4" aria-hidden /> Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-rose-700 hover:bg-rose-50"
                        aria-label={`Remove room ${r.number}`}
                        onClick={() => setRemoving(r)}
                      >
                        <Trash2 className="size-4" aria-hidden /> Remove
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing !== undefined && (
        <RoomFormModal key={editing?.id ?? 'new'} room={editing} onClose={() => setEditing(undefined)} />
      )}

      <ConfirmDialog
        open={!!removing}
        title={removing ? `Remove room ${removing.number}?` : ''}
        message="Guests will no longer see this room. Rooms with current or upcoming bookings cannot be removed."
        confirmLabel="Remove room"
        cancelLabel="Keep room"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}

// ------------------------------------------------------------------ form
interface Preview {
  file: File;
  url: string;
}

function RoomFormModal({ room, onClose }: { room: Room | null; onClose: () => void }) {
  const qc = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(roomFormSchema),
    defaultValues: {
      number: room?.number ?? '',
      name: room?.name ?? '',
      type: room?.type ?? 'double',
      description: room?.description ?? '',
      pricePerNight: room?.pricePerNight ?? 100,
      capacity: room?.capacity ?? 2,
      status: room?.status ?? 'available',
    },
  });

  const [amenities, setAmenities] = useState<string[]>(room?.amenities ?? []);
  const [customAmenity, setCustomAmenity] = useState('');
  const [existing, setExisting] = useState<string[]>(room?.images ?? []);
  const [removed, setRemoved] = useState<string[]>([]);
  const [added, setAdded] = useState<Preview[]>([]);
  const [fileErrors, setFileErrors] = useState<string[]>([]);

  // free the preview blobs when the dialog closes
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach(URL.revokeObjectURL), []);

  const keptCount = existing.length - removed.length;
  const toggleAmenity = (a: string) => setAmenities((l) => (l.includes(a) ? l.filter((x) => x !== a) : [...l, a]));

  const addCustom = () => {
    const v = customAmenity.trim().toLowerCase().replace(/\s+/g, '_');
    if (v && !amenities.includes(v) && v.length <= 40) setAmenities((l) => [...l, v]);
    setCustomAmenity('');
  };

  const onFiles = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = '';
    const problems: string[] = [];
    const ok: Preview[] = [];
    for (const file of picked) {
      if (!IMAGE_TYPES.includes(file.type)) problems.push(`${file.name} is not a JPEG, PNG or WebP image.`);
      else if (file.size > IMAGE_MAX_BYTES) problems.push(`${file.name} is larger than 5 MB.`);
      else if (keptCount + added.length + ok.length >= IMAGE_MAX_COUNT)
        problems.push(`A room can have at most ${IMAGE_MAX_COUNT} photos. ${file.name} was not added.`);
      else {
        const url = URL.createObjectURL(file);
        urls.current.push(url);
        ok.push({ file, url });
      }
    }
    setFileErrors(problems);
    if (ok.length) setAdded((a) => [...a, ...ok]);
  };

  const onSubmit = async (values: Values) => {
    let saved: Room;
    try {
      const payload = { ...values, amenities };
      saved = room ? await api.patch<Room>(`/rooms/${room.id}`, payload) : await api.post<Room>('/rooms', payload);
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(errorMessage(e));
      return;
    }

    try {
      for (const url of removed) await api.delete(`/rooms/${saved.id}/images`, { url });
      if (added.length) {
        const fd = new FormData();
        added.forEach((p) => fd.append('images', p.file));
        await api.upload(`/rooms/${saved.id}/images`, fd);
      }
      toast.success(room ? `Room ${saved.number} updated` : `Room ${saved.number} added`);
    } catch (e) {
      toast.error(`Room ${saved.number} was saved, but the photos did not upload: ${errorMessage(e)} Edit the room to try again.`);
    }
    qc.invalidateQueries({ queryKey: ['rooms-manage'] });
    qc.invalidateQueries({ queryKey: ['rooms'] });
    qc.invalidateQueries({ queryKey: ['room', saved.id] });
    onClose();
  };

  return (
    <Modal open onClose={onClose} title={room ? `Edit room ${room.number}` : 'Add a room'} wide>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Room number" htmlFor="rf-number" error={errors.number?.message}>
            <input id="rf-number" {...register('number')} className={inputCls(!!errors.number)} />
          </Field>
          <Field label="Name" htmlFor="rf-name" error={errors.name?.message}>
            <input id="rf-name" {...register('name')} className={inputCls(!!errors.name)} />
          </Field>
          <Field label="Type" htmlFor="rf-type" error={errors.type?.message}>
            <select id="rf-type" {...register('type')} className={inputCls(!!errors.type)}>
              {roomTypes.map((t) => (
                <option key={t} value={t}>
                  {roomTypeLabel(t)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status" htmlFor="rf-status" error={errors.status?.message}>
            <select id="rf-status" {...register('status')} className={inputCls(!!errors.status)}>
              {roomStatuses.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0).toUpperCase() + s.slice(1)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Price per night (USD)" htmlFor="rf-price" error={errors.pricePerNight?.message}>
            <input
              id="rf-price"
              type="number"
              step="0.01"
              min="0"
              {...register('pricePerNight', { valueAsNumber: true })}
              className={inputCls(!!errors.pricePerNight)}
            />
          </Field>
          <Field label="Sleeps" htmlFor="rf-capacity" error={errors.capacity?.message}>
            <input
              id="rf-capacity"
              type="number"
              min="1"
              max="10"
              {...register('capacity', { valueAsNumber: true })}
              className={inputCls(!!errors.capacity)}
            />
          </Field>
        </div>

        <Field label="Description" htmlFor="rf-desc" error={errors.description?.message}>
          <textarea id="rf-desc" rows={3} {...register('description')} className={inputCls(!!errors.description)} />
        </Field>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Amenities</legend>
          <div className="flex flex-wrap gap-2">
            {[...new Set([...PRESET_AMENITIES, ...amenities])].map((a) => (
              <button
                key={a}
                type="button"
                aria-pressed={amenities.includes(a)}
                onClick={() => toggleAmenity(a)}
                className={cn(
                  'rounded-full border px-3 py-1 text-sm',
                  amenities.includes(a) ? 'border-enamel bg-enamel-soft text-enamel' : 'border-line text-muted hover:border-enamel',
                )}
              >
                {amenityLabel(a)}
              </button>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <label htmlFor="rf-custom" className="sr-only">
              Add another amenity
            </label>
            <input
              id="rf-custom"
              value={customAmenity}
              onChange={(e) => setCustomAmenity(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCustom();
                }
              }}
              placeholder="Another amenity, for example sea view"
              className={inputCls()}
            />
            <Button variant="secondary" onClick={addCustom}>
              Add
            </Button>
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Photos</legend>
          <p className="mb-3 text-xs text-muted">
            JPEG, PNG or WebP, up to 5 MB each, at most {IMAGE_MAX_COUNT} per room. The first photo is the cover.
          </p>
          <ul className="flex flex-wrap gap-3">
            {existing.map((url) => {
              const gone = removed.includes(url);
              return (
                <li key={url} className="relative">
                  <img src={url} alt="" className={cn('size-24 rounded-md object-cover', gone && 'opacity-30')} />
                  <button
                    type="button"
                    aria-label={gone ? 'Keep this photo' : 'Remove this photo'}
                    onClick={() => setRemoved((r) => (gone ? r.filter((u) => u !== url) : [...r, url]))}
                    className="absolute -right-2 -top-2 rounded-full bg-white p-1 shadow ring-1 ring-line hover:bg-rose-50"
                  >
                    {gone ? <Plus className="size-3.5" /> : <X className="size-3.5" />}
                  </button>
                </li>
              );
            })}
            {added.map((p) => (
              <li key={p.url} className="relative">
                <img src={p.url} alt={`Preview of ${p.file.name}`} className="size-24 rounded-md object-cover ring-2 ring-tide" />
                <button
                  type="button"
                  aria-label={`Remove ${p.file.name}`}
                  onClick={() => setAdded((a) => a.filter((x) => x.url !== p.url))}
                  className="absolute -right-2 -top-2 rounded-full bg-white p-1 shadow ring-1 ring-line hover:bg-rose-50"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
            {keptCount + added.length < IMAGE_MAX_COUNT && (
              <li>
                <label className="flex size-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line text-xs text-muted hover:border-enamel hover:text-enamel focus-within:outline focus-within:outline-2 focus-within:outline-tide">
                  <ImagePlus className="size-6" aria-hidden />
                  Add photos
                  <input type="file" accept={IMAGE_TYPES.join(',')} multiple onChange={onFiles} className="sr-only" />
                </label>
              </li>
            )}
          </ul>
          {fileErrors.length > 0 && (
            <ul role="alert" className="mt-3 space-y-1 text-xs font-medium text-rose-700">
              {fileErrors.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
        </fieldset>

        <div className="flex justify-end gap-3 border-t border-line pt-4">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {room ? 'Save changes' : 'Add room'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
