import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, inputCls, Modal, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { applyServerErrors, errorMessage } from '../../lib/forms';
import { categoryLabel, money } from '../../lib/format';
import { serviceCategories, serviceFormSchema } from '../../lib/schemas';
import type { Service } from '../../lib/types';

type Values = z.infer<typeof serviceFormSchema>;

export default function ServicesPanel() {
  const qc = useQueryClient();
  const services = useQuery({ queryKey: ['services-manage'], queryFn: () => api.get<Service[]>('/services/manage') });
  const [editing, setEditing] = useState<Service | null | undefined>(undefined);
  const [removing, setRemoving] = useState<Service | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['services-manage'] });
    qc.invalidateQueries({ queryKey: ['services'] });
  };

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/services/${id}`),
    onSuccess: () => {
      toast.success('Service removed. Past bookings keep it on their invoice.');
      refresh();
      setRemoving(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setRemoving(null);
    },
  });
  const restore = useMutation({
    mutationFn: (id: string) => api.patch<Service>(`/services/${id}`, { isActive: true }),
    onSuccess: (s) => {
      toast.success(`${s.name} is available again`);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Extras guests can add to a booking, such as room service, laundry and spa.</p>
        <Button onClick={() => setEditing(null)}>
          <Plus className="size-4" aria-hidden /> Add service
        </Button>
      </div>

      {services.isPending ? (
        <Skeleton className="h-48 w-full" aria-busy="true" />
      ) : services.isError ? (
        <ErrorState error={services.error} onRetry={() => services.refetch()} />
      ) : services.data.length === 0 ? (
        <EmptyState
          title="No services yet"
          description="Add room service, laundry or spa options for guests to choose from."
          action={<Button onClick={() => setEditing(null)}>Add service</Button>}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[560px] text-left text-sm">
            <caption className="sr-only">Services</caption>
            <thead className="border-b border-line text-muted">
              <tr>
                <th scope="col" className="p-3 font-medium">Service</th>
                <th scope="col" className="p-3 font-medium">Category</th>
                <th scope="col" className="p-3 font-medium">Price</th>
                <th scope="col" className="p-3 font-medium">Availability</th>
                <th scope="col" className="p-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {services.data.map((s) => (
                <tr key={s.id}>
                  <td className="p-3">
                    <p className="font-medium">{s.name}</p>
                    {s.description && <p className="text-muted">{s.description}</p>}
                  </td>
                  <td className="p-3">{categoryLabel(s.category)}</td>
                  <td className="p-3">{money(s.price)}</td>
                  <td className="p-3">{s.isActive ? <Badge tone="green">Offered</Badge> : <Badge>Removed</Badge>}</td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}>
                        <Pencil className="size-4" aria-hidden /> Edit
                      </Button>
                      {s.isActive ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-rose-700 hover:bg-rose-50"
                          aria-label={`Remove ${s.name}`}
                          onClick={() => setRemoving(s)}
                        >
                          <Trash2 className="size-4" aria-hidden /> Remove
                        </Button>
                      ) : (
                        <Button variant="ghost" size="sm" loading={restore.isPending} onClick={() => restore.mutate(s.id)}>
                          Offer again
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing !== undefined && (
        <ServiceFormModal
          key={editing?.id ?? 'new'}
          service={editing}
          onClose={() => setEditing(undefined)}
          onSaved={refresh}
        />
      )}

      <ConfirmDialog
        open={!!removing}
        title={removing ? `Remove ${removing.name}?` : ''}
        message="Guests will no longer be able to add it. Bookings that already include it are not changed."
        confirmLabel="Remove service"
        cancelLabel="Keep service"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}

function ServiceFormModal({
  service,
  onClose,
  onSaved,
}: {
  service: Service | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({
    resolver: zodResolver(serviceFormSchema),
    defaultValues: {
      name: service?.name ?? '',
      category: service?.category ?? 'room_service',
      description: service?.description ?? '',
      price: service?.price ?? 10,
    },
  });

  const onSubmit = async (v: Values) => {
    try {
      if (service) await api.patch(`/services/${service.id}`, v);
      else await api.post('/services', v);
      toast.success(service ? `${v.name} updated` : `${v.name} added`);
      onSaved();
      onClose();
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(errorMessage(e));
    }
  };

  return (
    <Modal open onClose={onClose} title={service ? 'Edit service' : 'Add a service'}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Field label="Name" htmlFor="sf-name" error={errors.name?.message}>
          <input id="sf-name" {...register('name')} className={inputCls(!!errors.name)} />
        </Field>
        <Field label="Category" htmlFor="sf-cat" error={errors.category?.message}>
          <select id="sf-cat" {...register('category')} className={inputCls(!!errors.category)}>
            {serviceCategories.map((c) => (
              <option key={c} value={c}>
                {categoryLabel(c)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Price (USD)" htmlFor="sf-price" error={errors.price?.message}>
          <input
            id="sf-price"
            type="number"
            step="0.01"
            min="0"
            {...register('price', { valueAsNumber: true })}
            className={inputCls(!!errors.price)}
          />
        </Field>
        <Field label="Description" htmlFor="sf-desc" error={errors.description?.message}>
          <textarea id="sf-desc" rows={2} {...register('description')} className={inputCls(!!errors.description)} />
        </Field>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {service ? 'Save changes' : 'Add service'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
