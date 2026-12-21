import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import type { z } from 'zod';
import { useAuth } from '../../auth/AuthContext';
import { BookingStatusBadge } from '../../components/StatusBadge';
import { Button, ConfirmDialog, EmptyState, ErrorState, Field, inputCls, Modal, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { applyServerErrors, errorMessage } from '../../lib/forms';
import { fmtDate, money } from '../../lib/format';
import { useDebounced } from '../../lib/hooks';
import { staffFormSchema } from '../../lib/schemas';
import type { Booking, Role, User } from '../../lib/types';

type StaffValues = z.infer<typeof staffFormSchema>;
const ROLE_LABEL: Record<Role, string> = { guest: 'Guest', receptionist: 'Receptionist', admin: 'Admin' };

export default function UsersPanel() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [role, setRole] = useState<'' | Role>('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim(), 300);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<User | null>(null);
  const [viewing, setViewing] = useState<User | null>(null);

  const users = useQuery({
    queryKey: ['users', role, q],
    queryFn: () => api.get<User[]>('/users', { role, q }),
  });

  const changeRole = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Role }) => api.patch<User>(`/users/${id}`, { role }),
    onSuccess: (u) => {
      toast.success(`${u.fullName} is now ${ROLE_LABEL[u.role].toLowerCase()}`);
      qc.invalidateQueries({ queryKey: ['users'] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/users/${id}`),
    onSuccess: () => {
      toast.success('Account deleted');
      qc.invalidateQueries({ queryKey: ['users'] });
      setRemoving(null);
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      setRemoving(null);
    },
  });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <Field label="Search" htmlFor="u-search" className="w-full sm:w-64">
          <input
            id="u-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name or email"
            className={inputCls()}
          />
        </Field>
        <Field label="Role" htmlFor="u-role" className="w-full sm:w-44">
          <select id="u-role" value={role} onChange={(e) => setRole(e.target.value as '' | Role)} className={inputCls()}>
            <option value="">Everyone</option>
            <option value="guest">Guests</option>
            <option value="receptionist">Receptionists</option>
            <option value="admin">Admins</option>
          </select>
        </Field>
        <Button className="sm:ml-auto" onClick={() => setAdding(true)}>
          <Plus className="size-4" aria-hidden /> Add staff member
        </Button>
      </div>

      {users.isPending ? (
        <Skeleton className="h-64 w-full" aria-busy="true" />
      ) : users.isError ? (
        <ErrorState error={users.error} onRetry={() => users.refetch()} />
      ) : users.data.length === 0 ? (
        <EmptyState title="No one matches" description="Try a different name or role." />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">Staff and guests</caption>
            <thead className="border-b border-line text-muted">
              <tr>
                <th scope="col" className="p-3 font-medium">Name</th>
                <th scope="col" className="p-3 font-medium">Role</th>
                <th scope="col" className="p-3 font-medium">Joined</th>
                <th scope="col" className="p-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.data.map((u) => (
                <tr key={u.id}>
                  <td className="p-3">
                    <p className="font-medium">{u.fullName}</p>
                    <p className="text-muted">{u.email}</p>
                  </td>
                  <td className="p-3">
                    <label className="sr-only" htmlFor={`role-${u.id}`}>
                      Role for {u.fullName}
                    </label>
                    <select
                      id={`role-${u.id}`}
                      value={u.role}
                      disabled={u.id === me?.id || changeRole.isPending}
                      onChange={(e) => changeRole.mutate({ id: u.id, role: e.target.value as Role })}
                      className={inputCls() + ' !w-auto !py-1.5'}
                    >
                      {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABEL[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-3 text-muted">{fmtDate(u.createdAt)}</td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="sm" onClick={() => setViewing(u)}>
                        Booking history
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-rose-700 hover:bg-rose-50"
                        disabled={u.id === me?.id}
                        aria-label={`Delete ${u.fullName}`}
                        onClick={() => setRemoving(u)}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted">Showing up to 200 people. Use search to narrow the list.</p>

      {adding && <StaffModal onClose={() => setAdding(false)} />}
      {viewing && <HistoryModal user={viewing} onClose={() => setViewing(null)} />}

      <ConfirmDialog
        open={!!removing}
        title={removing ? `Delete ${removing.fullName}?` : ''}
        message="This permanently deletes the account. People with bookings cannot be deleted."
        confirmLabel="Delete account"
        cancelLabel="Keep account"
        danger
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing.id)}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}

function StaffModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<StaffValues>({
    resolver: zodResolver(staffFormSchema),
    defaultValues: { fullName: '', email: '', phone: '', role: 'receptionist', password: '' },
  });

  const onSubmit = async (v: StaffValues) => {
    try {
      await api.post('/users/staff', { ...v, phone: v.phone || undefined });
      toast.success(`${v.fullName} can now sign in as ${ROLE_LABEL[v.role].toLowerCase()}`);
      qc.invalidateQueries({ queryKey: ['users'] });
      onClose();
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(errorMessage(e));
    }
  };

  return (
    <Modal open onClose={onClose} title="Add a staff member">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Field label="Full name" htmlFor="st-name" error={errors.fullName?.message}>
          <input id="st-name" {...register('fullName')} className={inputCls(!!errors.fullName)} />
        </Field>
        <Field label="Email" htmlFor="st-email" error={errors.email?.message}>
          <input id="st-email" type="email" {...register('email')} className={inputCls(!!errors.email)} />
        </Field>
        <Field label="Phone (optional)" htmlFor="st-phone" error={errors.phone?.message}>
          <input id="st-phone" type="tel" {...register('phone')} className={inputCls(!!errors.phone)} />
        </Field>
        <Field label="Role" htmlFor="st-role" error={errors.role?.message}>
          <select id="st-role" {...register('role')} className={inputCls(!!errors.role)}>
            <option value="receptionist">Receptionist</option>
            <option value="admin">Admin</option>
          </select>
        </Field>
        <Field
          label="Temporary password"
          htmlFor="st-pw"
          error={errors.password?.message}
          hint="At least 8 characters, with a letter and a number. Share it securely."
        >
          <input id="st-pw" type="password" autoComplete="new-password" {...register('password')} className={inputCls(!!errors.password)} />
        </Field>
        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={isSubmitting}>
            Add staff member
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function HistoryModal({ user, onClose }: { user: User; onClose: () => void }) {
  const history = useQuery({
    queryKey: ['user', user.id],
    queryFn: () => api.get<User & { bookings: Booking[] }>(`/users/${user.id}`),
  });

  return (
    <Modal open onClose={onClose} title={`${user.fullName}, booking history`} wide>
      {history.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : history.isError ? (
        <ErrorState error={history.error} onRetry={() => history.refetch()} />
      ) : history.data.bookings.length === 0 ? (
        <p className="text-sm text-muted">No bookings yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {history.data.bookings.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
              <div>
                <p className="font-medium">
                  Room {b.room.number}, {b.room.name}
                </p>
                <p className="text-muted">
                  {fmtDate(b.checkIn)} to {fmtDate(b.checkOut)}. Ref {b.reference}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-medium">{money(b.total)}</span>
                <BookingStatusBadge status={b.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
