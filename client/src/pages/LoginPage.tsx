import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import type { z } from 'zod';
import { useAuth } from '../auth/AuthContext';
import { Button, Field, inputCls } from '../components/ui';
import { applyServerErrors, errorMessage } from '../lib/forms';
import { useDocumentTitle } from '../lib/hooks';
import { loginSchema } from '../lib/schemas';
import type { Role } from '../lib/types';

type Values = z.infer<typeof loginSchema>;

export const homeFor = (role: Role) => (role === 'admin' ? '/admin' : role === 'receptionist' ? '/reception' : '/');

export default function LoginPage() {
  useDocumentTitle('Sign in');
  const { user, login } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(loginSchema) });

  if (user) return <Navigate to={from ?? homeFor(user.role)} replace />;

  const onSubmit = async (v: Values) => {
    try {
      await login(v.email, v.password);
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(errorMessage(e));
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <h1 className="display text-3xl">Sign in</h1>
      <p className="mt-2 text-muted">
        New here?{' '}
        <Link to="/signup" state={{ from }} className="font-medium text-enamel underline">
          Create an account
        </Link>
      </p>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-8 space-y-5 rounded-xl border border-line bg-white p-6">
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register('email')} className={inputCls(!!errors.email)} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message}>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            aria-invalid={!!errors.password}
            {...register('password')}
            className={inputCls(!!errors.password)}
          />
        </Field>
        <Button type="submit" className="w-full py-3" loading={isSubmitting}>
          Sign in
        </Button>
      </form>
    </div>
  );
}
