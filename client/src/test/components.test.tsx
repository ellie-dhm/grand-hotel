import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PriceBreakdown from '../components/PriceBreakdown';
import ProtectedRoute from '../components/ProtectedRoute';
import LoginPage from '../pages/LoginPage';

// Control who is "signed in" for each test
const auth = vi.hoisted(() => ({ value: { user: null as unknown, loading: false, login: vi.fn() } }));
vi.mock('../auth/AuthContext', () => ({ useAuth: () => auth.value }));

describe('PriceBreakdown', () => {
  const quote = { nights: 3, roomTotal: 330, servicesTotal: 36, discountPercent: 0, discountAmount: 0, subtotal: 366, tax: 36.6, total: 402.6 };

  it('shows nights, extras, tax and the total', () => {
    render(<PriceBreakdown quote={quote} taxRate={0.1} />);
    expect(screen.getByText('3 nights')).toBeInTheDocument();
    expect(screen.getByText('$330.00')).toBeInTheDocument();
    expect(screen.getByText('Extras')).toBeInTheDocument();
    expect(screen.getByText('Tax (10%)')).toBeInTheDocument();
    expect(screen.getByText('$402.60')).toBeInTheDocument();
  });

  it('hides the extras line when there are none and says "1 night" in the singular', () => {
    render(<PriceBreakdown quote={{ ...quote, nights: 1, servicesTotal: 0 }} taxRate={0.1} />);
    expect(screen.queryByText('Extras')).not.toBeInTheDocument();
    expect(screen.getByText('1 night')).toBeInTheDocument();
  });
});

describe('ProtectedRoute', () => {
  const renderAt = (roles?: ('guest' | 'receptionist' | 'admin')[]) =>
    render(
      <MemoryRouter initialEntries={['/private']}>
        <Routes>
          <Route path="/login" element={<p>Login page</p>} />
          <Route
            path="/private"
            element={
              <ProtectedRoute roles={roles}>
                <p>Secret content</p>
              </ProtectedRoute>
            }
          />
        </Routes>
      </MemoryRouter>,
    );

  it('sends a signed-out visitor to the login page', () => {
    auth.value = { user: null, loading: false, login: vi.fn() };
    renderAt();
    expect(screen.getByText('Login page')).toBeInTheDocument();
    expect(screen.queryByText('Secret content')).not.toBeInTheDocument();
  });

  it('blocks a guest from a staff-only page', () => {
    auth.value = { user: { id: '1', role: 'guest', fullName: 'G' }, loading: false, login: vi.fn() };
    renderAt(['admin']);
    expect(screen.getByText('You do not have access to this page')).toBeInTheDocument();
    expect(screen.queryByText('Secret content')).not.toBeInTheDocument();
  });

  it('lets an admin in', () => {
    auth.value = { user: { id: '1', role: 'admin', fullName: 'A' }, loading: false, login: vi.fn() };
    renderAt(['admin']);
    expect(screen.getByText('Secret content')).toBeInTheDocument();
  });
});

describe('Login form validation', () => {
  beforeEach(() => {
    auth.value = { user: null, loading: false, login: vi.fn() };
  });

  const renderLogin = () =>
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

  it('shows an error under each empty field and does not call the API', async () => {
    renderLogin();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(auth.value.login).not.toHaveBeenCalled();
  });

  it('submits valid details', async () => {
    renderLogin();
    await userEvent.type(screen.getByLabelText('Email'), 'guest@test.dev');
    await userEvent.type(screen.getByLabelText('Password'), 'Passw0rd1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    // the form validates asynchronously, so wait for the submit to go through
    await waitFor(() => expect(auth.value.login).toHaveBeenCalledWith('guest@test.dev', 'Passw0rd1'));
  });
});
