import { LogOut, Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { isStaff, useAuth } from '../auth/AuthContext';
import { cn } from '../lib/cn';
import { Button } from './ui';

const navCls = ({ isActive }: { isActive: boolean }) =>
  cn(
    'rounded-md px-3 py-2 text-sm font-medium transition-colors',
    isActive ? 'bg-enamel-soft text-enamel' : 'text-muted hover:text-ink',
  );

export default function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const navigate = useNavigate();

  // close the mobile menu after navigating
  useEffect(() => setOpen(false), [pathname]);

  const links = [
    { to: '/', label: 'Rooms', show: true, end: true },
    { to: '/bookings', label: 'My bookings', show: !!user, end: false },
    { to: '/reception', label: 'Reception', show: isStaff(user), end: false },
    { to: '/admin', label: 'Admin', show: user?.role === 'admin', end: false },
  ].filter((l) => l.show);

  const signOut = () => {
    logout();
    navigate('/');
  };

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-40 border-b border-line bg-bone/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4">
          <Link to="/" className="flex items-center gap-2.5" aria-label="Grand Hotel home">
            <span className="plate text-sm">GH</span>
            <span className="display text-lg">Grand Hotel</span>
          </Link>

          <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end} className={navCls}>
                {l.label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            {user ? (
              <>
                <span className="text-sm text-muted">{user.fullName}</span>
                <Button variant="secondary" size="sm" onClick={signOut}>
                  <LogOut className="size-4" aria-hidden /> Sign out
                </Button>
              </>
            ) : (
              <>
                <Link to="/login" className="rounded-md px-3 py-2 text-sm font-medium text-enamel hover:bg-enamel-soft">
                  Sign in
                </Link>
                <Link
                  to="/signup"
                  className="rounded-md bg-enamel px-4 py-2 text-sm font-medium text-white hover:bg-enamel-dark"
                >
                  Create account
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="rounded-md p-2 text-ink hover:bg-enamel-soft md:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="size-6" /> : <Menu className="size-6" />}
          </button>
        </div>

        {open && (
          <div className="border-t border-line bg-bone px-4 pb-4 md:hidden">
            <nav aria-label="Mobile" className="flex flex-col gap-1 py-3">
              {links.map((l) => (
                <NavLink key={l.to} to={l.to} end={l.end} className={navCls}>
                  {l.label}
                </NavLink>
              ))}
            </nav>
            {user ? (
              <div className="flex items-center justify-between border-t border-line pt-3">
                <span className="text-sm text-muted">{user.fullName}</span>
                <Button variant="secondary" size="sm" onClick={signOut}>
                  Sign out
                </Button>
              </div>
            ) : (
              <div className="flex gap-3 border-t border-line pt-3">
                <Link to="/login" className="flex-1 rounded-md border border-line bg-white px-4 py-2.5 text-center text-sm font-medium">
                  Sign in
                </Link>
                <Link to="/signup" className="flex-1 rounded-md bg-enamel px-4 py-2.5 text-center text-sm font-medium text-white">
                  Create account
                </Link>
              </div>
            )}
          </div>
        )}
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:py-10">
        <Outlet />
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-6 text-sm text-muted sm:flex-row sm:justify-between">
          <p>Grand Hotel</p>
          <p>Need to change a booking? Sign in, or ask at the front desk.</p>
        </div>
      </footer>
    </div>
  );
}
