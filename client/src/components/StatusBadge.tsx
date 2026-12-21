import type { BookingStatus, RoomStatus } from '../lib/types';
import { Badge } from './ui';

const BOOKING: Record<BookingStatus, { label: string; tone: 'green' | 'sky' | 'neutral' | 'rose' }> = {
  confirmed: { label: 'Confirmed', tone: 'green' },
  checked_in: { label: 'Checked in', tone: 'sky' },
  checked_out: { label: 'Completed', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'rose' },
};

const ROOM: Record<RoomStatus | 'booked', { label: string; tone: 'green' | 'sky' | 'amber' | 'rose' | 'neutral' }> = {
  available: { label: 'Available', tone: 'green' },
  booked: { label: 'Booked', tone: 'sky' },
  occupied: { label: 'Occupied', tone: 'amber' },
  cleaning: { label: 'Cleaning', tone: 'neutral' },
  maintenance: { label: 'Maintenance', tone: 'rose' },
};

export const BookingStatusBadge = ({ status }: { status: BookingStatus }) => (
  <Badge tone={BOOKING[status].tone}>{BOOKING[status].label}</Badge>
);

export const RoomStatusBadge = ({ status }: { status: RoomStatus | 'booked' }) => (
  <Badge tone={ROOM[status].tone}>{ROOM[status].label}</Badge>
);
