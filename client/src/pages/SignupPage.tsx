import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { toast } from 'sonner';
import type { z } from 'zod';
import { useAuth } from '../auth/AuthContext';
import { Button, Field, inputCls } from '../components/ui';
import { applyServerErrors, errorMessage } from '../lib/forms';
import { useDocumentTitle } from '../lib/hooks';
import { signupSchema } from '../lib/schemas';
import { homeFor } from './LoginPage';

type Values = z.infer<typeof signupSchema>;

export default function SignupPage() {
  useDocumentTitle('Create account');
  const { user, signup } = useAuth();
  const from = (useLocation().state as { from?: string } | null)?.from;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(signupSchema) });

  if (user) return <Navigate to={from ?? homeFor(user.role)} replace />;

  const onSubmit = async (v: Values) => {
    try {
      await signup({ fullName: v.fullName, email: v.email, password: v.password, phone: v.phone || undefined });
      toast.success('Welcome to Grand Hotel. Your account is ready.');
    } catch (e) {
      if (!applyServerErrors(e, setError)) toast.error(errorMessage(e));
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <h1 className="display text-3xl">Create your account</h1>
      <p className="mt-2 text-muted">
        Already have one?{' '}
        <Link to="/login" state={{ from }} className="font-medium text-enamel underline">
          Sign in
        </Link>
      </p>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-8 space-y-5 rounded-xl border border-line bg-white p-6">
        <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message}>
          <input id="fullName" autoComplete="name" aria-invalid={!!errors.fullName} {...register('fullName')} className={inputCls(!!errors.fullName)} />
        </Field>
        <Field label="Email" htmlFor="email" error={errors.email?.message}>
          <input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register('email')} className={inputCls(!!errors.email)} />
        </Field>
        <Field label="Phone (optional)" htmlFor="phone" error={errors.phone?.message}>
          <input id="phone" type="tel" autoComplete="tel" aria-invalid={!!errors.phone} {...register('phone')} className={inputCls(!!errors.phone)} />
        </Field>
        <Field label="Password" htmlFor="password" error={errors.password?.message} hint="At least 8 characters, with a letter and a number.">
          <input
            id="password"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.password}
            {...register('password')}
            className={inputCls(!!errors.password)}
          />
        </Field>
        <Field label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword?.message}>
          <input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            aria-invalid={!!errors.confirmPassword}
            {...register('confirmPassword')}
            className={inputCls(!!errors.confirmPassword)}
          />
        </Field>
        <Button type="submit" className="w-full py-3" loading={isSubmitting}>
          Create account
        </Button>
      </form>
    </div>
  );
}
