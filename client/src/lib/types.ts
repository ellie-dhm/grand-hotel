export type Role = 'guest' | 'receptionist' | 'admin';
export type RoomType = 'single' | 'double' | 'twin' | 'suite' | 'family' | 'deluxe';
export type RoomStatus = 'available' | 'occupied' | 'cleaning' | 'maintenance';
export type BookingStatus = 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled';
export type ServiceCategory = 'room_service' | 'laundry' | 'spa' | 'other';

export interface User {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
  createdAt: string;
}

export interface Room {
  id: string;
  number: string;
  name: string;
  type: RoomType;
  description: string;
  pricePerNight: number;
  capacity: number;
  amenities: string[];
  images: string[];
  status: RoomStatus;
  isActive: boolean;
  /** From guest reviews; null until someone has reviewed the room */
  averageRating?: number | null;
  reviewCount?: number;
  /** Only on /rooms/manage: adds the date-dependent "booked" state */
  liveStatus?: RoomStatus | 'booked';
}

export interface Service {
  id: string;
  name: string;
  category: ServiceCategory;
  description: string;
  price: number;
  isActive: boolean;
}

export interface BookingServiceLine {
  id: string;
  quantity: number;
  unitPrice: number;
  service: { id: string; name: string; category: ServiceCategory };
}

export interface Booking {
  id: string;
  reference: string;
  guestId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  roomTotal: number;
  servicesTotal: number;
  discountCode: string | null;
  discountPercent: number;
  discountAmount: number;
  tax: number;
  total: number;
  status: BookingStatus;
  checkedInAt: string | null;
  checkedOutAt: string | null;
  room: Pick<Room, 'id' | 'number' | 'name' | 'type' | 'images' | 'pricePerNight' | 'status'>;
  guest: { id: string; fullName: string; email: string; phone: string | null };
  bookingServices: BookingServiceLine[];
  /** The guest's review of this stay, if they left one */
  review: { id: string; rating: number; comment: string } | null;
}

export interface Quote {
  nights: number;
  roomTotal: number;
  servicesTotal: number;
  discountPercent: number;
  discountAmount: number;
  subtotal: number;
  tax: number;
  total: number;
}

export interface NightlyRate {
  date: string;
  rate: number;
  baseRate: number;
  rules: string[];
}

export interface QuoteResponse {
  quote: Quote;
  nightly: NightlyRate[];
  discountCode: string | null;
  discountError: string | null;
  taxRate: number;
  available: boolean;
}

export interface Analytics {
  range: { from: string; to: string };
  summary: {
    totalRevenue: number;
    totalBookings: number;
    cancelledBookings: number;
    averageOccupancy: number;
  };
  occupancyOverTime: { day: string; occupied: number; totalRooms: number; rate: number }[];
  revenueByMonth: { month: string; revenue: number; bookings: number }[];
  bookingsByRoomType: { roomType: RoomType; bookings: number; revenue: number }[];
}

export interface Review {
  id: string;
  rating: number;
  comment: string;
  createdAt: string;
  guestName: string;
}

export interface PriceRule {
  id: string;
  name: string;
  percentChange: number;
  startDate: string | null;
  endDate: string | null;
  daysOfWeek: number[] | null;
  roomType: RoomType | null;
  isActive: boolean;
}

export interface DiscountCode {
  id: string;
  code: string;
  description: string;
  percentOff: number;
  validFrom: string | null;
  validUntil: string | null;
  maxUses: number | null;
  usedCount: number;
  isActive: boolean;
}
