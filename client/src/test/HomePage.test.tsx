import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../lib/api';
import HomePage from '../pages/HomePage';
import type { Room } from '../lib/types';

// No real network: the API client is replaced by a mock
vi.mock('../lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  ApiError: class ApiError extends Error {
    constructor(
      public status: number,
      message: string,
      public details?: unknown,
    ) {
      super(message);
    }
  },
  tokenStore: { get: () => null, set: () => {}, clear: () => {} },
}));

const room: Room = {
  id: 'r1',
  number: '102',
  name: 'Classic Double',
  type: 'double',
  description: '',
  pricePerNight: 109,
  capacity: 2,
  amenities: ['wifi', 'tv', 'minibar', 'balcony'],
  images: [],
  status: 'available',
  isActive: true,
};

function renderHome(route = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// Braces matter: Vitest calls any function a beforeEach returns as cleanup, and the mock must not be one.
beforeEach(() => {
  vi.mocked(api.get).mockReset();
});

describe('Home / room search', () => {
  it('shows a loading skeleton, then the rooms with price and amenities', async () => {
    vi.mocked(api.get).mockResolvedValue([room]);
    renderHome();
    expect(screen.getByLabelText('Loading rooms')).toBeInTheDocument();

    expect(await screen.findByText('Classic Double')).toBeInTheDocument();
    expect(screen.getByText('102')).toBeInTheDocument(); // room number plate
    expect(screen.getByText('$109.00')).toBeInTheDocument();
    expect(screen.getByText('Wi-Fi, TV, Minibar and 1 more')).toBeInTheDocument();
  });

  it('shows an empty state when nothing matches', async () => {
    vi.mocked(api.get).mockResolvedValue([]);
    renderHome();
    expect(await screen.findByText('No rooms match your filters')).toBeInTheDocument();
  });

  it('shows an error state with a retry button when the server fails', async () => {
    vi.mocked(api.get).mockRejectedValue(new Error('The database is down'));
    renderHome();
    expect(await screen.findByText('We could not load this')).toBeInTheDocument();
    expect(screen.getByText('The database is down')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('blocks a search with only a check-in date and explains why', async () => {
    vi.mocked(api.get).mockResolvedValue([room]);
    renderHome();
    await screen.findByText('Classic Double');
    vi.mocked(api.get).mockClear();

    fireEvent.change(screen.getByLabelText('Check-in'), { target: { value: '2099-01-10' } });
    await userEvent.click(screen.getByRole('button', { name: /search rooms/i }));

    expect(await screen.findByText('Choose a check-out date')).toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalled(); // invalid searches never reach the server
  });

  it('passes the chosen dates to the API for a valid search', async () => {
    vi.mocked(api.get).mockResolvedValue([room]);
    renderHome();
    await screen.findByText('Classic Double');

    fireEvent.change(screen.getByLabelText('Check-in'), { target: { value: '2099-01-10' } });
    fireEvent.change(screen.getByLabelText('Check-out'), { target: { value: '2099-01-13' } });
    await userEvent.click(screen.getByRole('button', { name: /search rooms/i }));

    expect(await screen.findByText(/free for 3 nights/)).toBeInTheDocument();
    expect(api.get).toHaveBeenLastCalledWith('/rooms', expect.objectContaining({ checkIn: '2099-01-10', checkOut: '2099-01-13' }));
  });
});
