import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import type { Role } from '../lib/types';
import { EmptyState, Skeleton } from './ui';

/** Redirects signed-out visitors to /login (and back afterwards); blocks roles that are not allowed. */
export default function ProtectedRoute({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;

  if (roles && !roles.includes(user.role)) {
    return (
      <EmptyState
        title="You do not have access to this page"
        description="This area is only for hotel staff. If you think this is a mistake, ask an administrator to check your role."
        action={
          <Link to="/" className="rounded-md bg-enamel px-4 py-2.5 text-sm font-medium text-white">
            Back to rooms
          </Link>
        }
      />
    );
  }
  return <>{children}</>;
}
