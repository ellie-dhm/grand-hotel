import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, Field, inputCls, Modal, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { applyServerErrors, errorMessage } from '../../lib/forms';
import { fmtDate, roomTypeLabel } from '../../lib/format';
import { discountFormSchema, priceRuleFormSchema, WEEKDAYS } from '../../lib/schemas';
import type { DiscountCode, PriceRule } from '../../lib/types';

const ROOM_TYPES = ['single', 'double', 'twin', 'suite', 'family', 'deluxe'];

export default function PricingPanel() {
  return (
    <div className="space-y-12">
      <RulesSection />
      <CodesSection />
    </div>
  );
}

const describeWhen = (r: PriceRule) => {
  const parts: string[] = [];
  if (r.startDate || r.endDate) {
    parts.push(
      r.startDate && r.endDate
        ? `${fmtDate(r.startDate)} to ${fmtDate(r.endDate)}`
        : r.startDate
          ? `from ${fmtDate(r.startDate)}`
          : `until ${fmtDate(r.endDate!)}`,
    );
  }
  if (r.daysOfWeek?.length) parts.push(`${r.daysOfWeek.map((d) => WEEKDAYS[d]).join(', ')} nights`);
  return parts.join(', ');
};

// ------------------------------------------------------------------ rules
function RulesSection() {
  const qc = useQueryClient();
  const rules = useQuery({ queryKey: ['price-rules'], queryFn: () => api.get<PriceRule[]>('/pricing/rules') });
  const [editing, setEditing] = useState<PriceRule | null | undefined>(undefined);
  const [removing, setRemoving] = useState<PriceRule | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['price-rules'] });
    qc.invalidateQueries({ queryKey: ['quote'] });
  };

  const toggle = useMutation({
    mutationFn: (r: PriceRule) => api.patch(`/pricing/rules/${r.id}`, { isActive: !r.isActive }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/pricing/rules/${id}`),
    onSuccess: () => {
      toast.success('Rule deleted. Existing bookings keep the price they were given.');
      refresh();
      setRemoving(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setRemoving(null);
    },
  });

  return (
    <section aria-labelledby="rules-h">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="rules-h" className="display text-xl">
            Seasonal rates
          </h2>
          <p className="mt-1 max-w-xl text-sm text-muted">
            Raise or lower the nightly price on certain dates or days. If several rules match the same night, their
            percentages add up.
          </p>
        </div>
        <Button onClick={() => setEditing(null)}>
          <Plus className="size-4" aria-hidden /> Add rule
        </Button>
      </div>

      {rules.isPending ? (
        <Skeleton className="h-32 w-full" aria-busy="true" />
      ) : rules.isError ? (
        <ErrorState error={rules.error} onRetry={() => rules.refetch()} />
      ) : rules.data.length === 0 ? (
        <EmptyState
          title="No seasonal rates yet"
          description="Add a weekend rate or a peak season. Guests see the changed price when they pick their dates."
          action={<Button onClick={() => setEditing(null)}>Add rule</Button>}
        />
      ) : (
        <ul className="divide-y divide-line rounded-xl border border-line bg-white">
          {rules.data.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  {r.name}
                  <Badge tone={r.percentChange > 0 ? 'amber' : 'green'}>
                    {r.percentChange > 0 ? '+' : ''}
                    {r.percentChange}%
                  </Badge>
                  {!r.isActive && <Badge>Paused</Badge>}
                </p>
                <p className="text-sm text-muted">
                  {describeWhen(r)}
                  {r.roomType ? `, ${roomTypeLabel(r.roomType)} rooms only` : ', all room types'}
                </p>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" loading={toggle.isPending && toggle.variables?.id === r.id} onClick={() => toggle.mutate(r)}>
                  {r.isActive ? 'Pause' : 'Resume'}
                </Button>
                <Button variant="ghost" size="sm" aria-label={`Edit ${r.name}`} onClick={() => setEditing(r)}>
                  <Pencil className="size-4" aria-hidden /> Edit
                </Button>
                <Button variant="ghost" size="sm" className="text-rose-700 hover:bg-rose-50" aria-label={`Delete ${r.name}`} onClick={() => setRemoving(r)}>
                  <Trash2 className="size-4" aria-hidden /> Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing !== undefined && (
        <RuleModal key={editing?.id ?? 'new'} rule={editing} onClose={() => setEditing(undefined)} onSaved={refresh} />
      )}
      <ConfirmDialog
        open={!!removing}
        title={removing ? `Delete ${removing.name}?` : ''}
        message="New quotes stop using this rule. Bookings that already exist are not changed."
        confirmLabel="Delete rule"
        cancelLabel="Keep rule"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      />
    </section>
  );
}

type RuleValues = z.infer<typeof priceRuleFormSchema>;

function RuleModal({ rule, onClose, onSaved }: { rule: PriceRule | null; onClose: () => void; onSaved: () => void }) {
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RuleValues>({
    resolver: zodResolver(priceRuleFormSchema),
    defaultValues: {
      name: rule?.name ?? '',
      percentChange: rule?.percentChange ?? 15,
      startDate: rule?.startDate ?? '',
      endDate: rule?.endDate ?? '',
      daysOfWeek: rule?.daysOfWeek ?? [],
      roomType: rule?.roomType ?? '',
    },
  });

  const onSubmit = async (v: RuleValues) => {
    const body = {
      name: v.name,
      percentChange: v.percentChange,
      startDate: v.startDate || null,
      endDate: v.endDate || null,
      daysOfWeek: v.daysOfWeek.length ? v.daysOfWeek : null,
      roomType: v.roomType || null,
    };
    try {
      if (rule) await api.patch(`/pricing/rules/${rule.id}`, body);
      else await api.post('/pricing/rules', body);
      toast.success(rule ? 'Rule updated' : 'Rule added');
      onSaved();
      onClose();
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(errorMessage(e));
    }
  };

  return (
    <Modal open onClose={onClose} title={rule ? 'Edit seasonal rate' : 'Add a seasonal rate'}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Field label="Name" htmlFor="pr-name" error={errors.name?.message}>
          <input id="pr-name" {...register('name')} className={inputCls(!!errors.name)} />
        </Field>
        <Field
          label="Price change (%)"
          htmlFor="pr-pct"
          error={errors.percentChange?.message}
          hint="Use 15 for 15% more, or -10 for 10% less."
        >
          <input id="pr-pct" type="number" step="0.5" {...register('percentChange', { valueAsNumber: true })} className={inputCls(!!errors.percentChange)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From date" htmlFor="pr-start" error={errors.startDate?.message}>
            <input id="pr-start" type="date" {...register('startDate')} className={inputCls(!!errors.startDate)} />
          </Field>
          <Field label="Until date (included)" htmlFor="pr-end" error={errors.endDate?.message}>
            <input id="pr-end" type="date" {...register('endDate')} className={inputCls(!!errors.endDate)} />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium">Only on these nights (optional)</legend>
          <Controller
            control={control}
            name="daysOfWeek"
            render={({ field }) => (
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((label, d) => {
                  const on = field.value.includes(d);
                  return (
                    <label
                      key={label}
                      className={`cursor-pointer rounded-md border px-3 py-1.5 text-sm has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-tide ${on ? 'border-enamel bg-enamel text-white' : 'border-line bg-white'}`}
                    >
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={on}
                        onChange={() => field.onChange(on ? field.value.filter((x) => x !== d) : [...field.value, d].sort())}
                      />
                      {label}
                    </label>
                  );
                })}
              </div>
            )}
          />
          <p className="mt-1 text-xs text-muted">The night of Friday means the guest sleeps there Friday.</p>
        </fieldset>
        <Field label="Room type" htmlFor="pr-type">
          <select id="pr-type" {...register('roomType')} className={inputCls(false)}>
            <option value="">All room types</option>
            {ROOM_TYPES.map((t) => (
              <option key={t} value={t}>
                {roomTypeLabel(t)}
              </option>
            ))}
          </select>
        </Field>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {rule ? 'Save changes' : 'Add rule'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

// ------------------------------------------------------------------ codes
function CodesSection() {
  const qc = useQueryClient();
  const codes = useQuery({ queryKey: ['discount-codes'], queryFn: () => api.get<DiscountCode[]>('/pricing/codes') });
  const [editing, setEditing] = useState<DiscountCode | null | undefined>(undefined);
  const [removing, setRemoving] = useState<DiscountCode | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['discount-codes'] });

  const toggle = useMutation({
    mutationFn: (c: DiscountCode) => api.patch(`/pricing/codes/${c.id}`, { isActive: !c.isActive }),
    onSuccess: refresh,
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/pricing/codes/${id}`),
    onSuccess: () => {
      toast.success('Code deleted');
      refresh();
      setRemoving(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setRemoving(null);
    },
  });

  return (
    <section aria-labelledby="codes-h">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="codes-h" className="display text-xl">
            Discount codes
          </h2>
          <p className="mt-1 max-w-xl text-sm text-muted">
            A percentage off the room price. Guests enter the code on the booking page. Cancelling a booking gives its use back.
          </p>
        </div>
        <Button onClick={() => setEditing(null)}>
          <Plus className="size-4" aria-hidden /> Add code
        </Button>
      </div>

      {codes.isPending ? (
        <Skeleton className="h-32 w-full" aria-busy="true" />
      ) : codes.isError ? (
        <ErrorState error={codes.error} onRetry={() => codes.refetch()} />
      ) : codes.data.length === 0 ? (
        <EmptyState
          title="No discount codes yet"
          description="Create a code like WELCOME10 to share with guests."
          action={<Button onClick={() => setEditing(null)}>Add code</Button>}
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">Discount codes</caption>
            <thead className="border-b border-line text-muted">
              <tr>
                <th scope="col" className="p-3 font-medium">Code</th>
                <th scope="col" className="p-3 font-medium">Discount</th>
                <th scope="col" className="p-3 font-medium">Valid</th>
                <th scope="col" className="p-3 font-medium">Used</th>
                <th scope="col" className="p-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {codes.data.map((c) => (
                <tr key={c.id}>
                  <td className="p-3">
                    <p className="plate inline-block text-sm">{c.code}</p>
                    {c.description && <p className="mt-1 text-muted">{c.description}</p>}
                  </td>
                  <td className="p-3">{c.percentOff}% off</td>
                  <td className="p-3">
                    {c.validFrom || c.validUntil
                      ? `${c.validFrom ? fmtDate(c.validFrom) : 'now'} to ${c.validUntil ? fmtDate(c.validUntil) : 'no end'}`
                      : 'Always'}
                    {!c.isActive && (
                      <span className="ml-2">
                        <Badge>Paused</Badge>
                      </span>
                    )}
                  </td>
                  <td className="p-3">
                    {c.usedCount}
                    {c.maxUses ? ` of ${c.maxUses}` : ''}
                  </td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => toggle.mutate(c)}>
                        {c.isActive ? 'Pause' : 'Resume'}
                      </Button>
                      <Button variant="ghost" size="sm" aria-label={`Edit ${c.code}`} onClick={() => setEditing(c)}>
                        <Pencil className="size-4" aria-hidden /> Edit
                      </Button>
                      <Button variant="ghost" size="sm" className="text-rose-700 hover:bg-rose-50" aria-label={`Delete ${c.code}`} onClick={() => setRemoving(c)}>
                        <Trash2 className="size-4" aria-hidden /> Delete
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
        <CodeModal key={editing?.id ?? 'new'} code={editing} onClose={() => setEditing(undefined)} onSaved={refresh} />
      )}
      <ConfirmDialog
        open={!!removing}
        title={removing ? `Delete ${removing.code}?` : ''}
        message="Guests can no longer use this code. Bookings that already used it keep their discount."
        confirmLabel="Delete code"
        cancelLabel="Keep code"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      />
    </section>
  );
}

type CodeValues = z.infer<typeof discountFormSchema>;

function CodeModal({ code, onClose, onSaved }: { code: DiscountCode | null; onClose: () => void; onSaved: () => void }) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CodeValues>({
    resolver: zodResolver(discountFormSchema),
    defaultValues: {
      code: code?.code ?? '',
      description: code?.description ?? '',
      percentOff: code?.percentOff ?? 10,
      validFrom: code?.validFrom ?? '',
      validUntil: code?.validUntil ?? '',
      maxUses: code?.maxUses ?? null,
    },
  });

  const onSubmit = async (v: CodeValues) => {
    const body = { ...v, validFrom: v.validFrom || null, validUntil: v.validUntil || null };
    try {
      if (code) await api.patch(`/pricing/codes/${code.id}`, body);
      else await api.post('/pricing/codes', body);
      toast.success(code ? `${v.code} updated` : `${v.code} added`);
      onSaved();
      onClose();
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(errorMessage(e));
    }
  };

  return (
    <Modal open onClose={onClose} title={code ? 'Edit discount code' : 'Add a discount code'}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Field label="Code" htmlFor="dc-code" error={errors.code?.message} hint="Letters, numbers, - and _. Guests can type it in any case.">
          <input id="dc-code" autoComplete="off" {...register('code')} className={`${inputCls(!!errors.code)} uppercase`} />
        </Field>
        <Field label="Percent off the room price" htmlFor="dc-pct" error={errors.percentOff?.message}>
          <input id="dc-pct" type="number" step="0.5" {...register('percentOff', { valueAsNumber: true })} className={inputCls(!!errors.percentOff)} />
        </Field>
        <Field label="Description" htmlFor="dc-desc" error={errors.description?.message}>
          <input id="dc-desc" {...register('description')} className={inputCls(!!errors.description)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valid from" htmlFor="dc-from" error={errors.validFrom?.message}>
            <input id="dc-from" type="date" {...register('validFrom')} className={inputCls(!!errors.validFrom)} />
          </Field>
          <Field label="Valid until" htmlFor="dc-until" error={errors.validUntil?.message}>
            <input id="dc-until" type="date" {...register('validUntil')} className={inputCls(!!errors.validUntil)} />
          </Field>
        </div>
        <Field label="Maximum uses" htmlFor="dc-max" error={errors.maxUses?.message} hint="Leave empty for unlimited.">
          <input
            id="dc-max"
            type="number"
            min="1"
            {...register('maxUses', { setValueAs: (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v)) })}
            className={inputCls(!!errors.maxUses)}
          />
        </Field>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {code ? 'Save changes' : 'Add code'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
