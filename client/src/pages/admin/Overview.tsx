import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState, ErrorState, Field, inputCls, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { cn } from '../../lib/cn';
import { addDays, fmtDate, fmtMonth, fmtShort, money, nightsBetween, roomTypeLabel, todayISO } from '../../lib/format';
import type { Analytics } from '../../lib/types';

const today = todayISO();
const year = today.slice(0, 4);

const PRESETS = [
  { id: 'around', label: '30 days either side', from: addDays(today, -30), to: addDays(today, 30) },
  { id: 'last30', label: 'Last 30 days', from: addDays(today, -29), to: today },
  { id: 'last90', label: 'Last 90 days', from: addDays(today, -89), to: today },
  { id: 'next30', label: 'Next 30 days', from: today, to: addDays(today, 29) },
  { id: 'year', label: 'This year', from: `${year}-01-01`, to: `${year}-12-31` },
];

const COLORS = { occupancy: '#2a6f93', revenue: '#10263b', types: '#a8843f', grid: '#d9dee2', axis: '#536172' };
const axisProps = { stroke: COLORS.axis, fontSize: 12, tickLine: false } as const;

export default function Overview() {
  const [range, setRange] = useState({ from: PRESETS[0].from, to: PRESETS[0].to });
  const [draft, setDraft] = useState(range);
  const [preset, setPreset] = useState('around');

  // The date range is the interactive filter: changing it refetches all three charts.
  const data = useQuery({
    queryKey: ['analytics', range],
    placeholderData: keepPreviousData,
    queryFn: () => api.get<Analytics>('/analytics', range),
  });

  let rangeError = '';
  if (!draft.from || !draft.to) rangeError = 'Choose both dates';
  else if (draft.to < draft.from) rangeError = 'The end date must be on or after the start date';
  else if (nightsBetween(draft.from, draft.to) > 366) rangeError = 'The range can be at most 366 days';

  const setCustom = (next: { from: string; to: string }) => {
    setDraft(next);
    setPreset('custom');
    if (next.from && next.to && next.to >= next.from && nightsBetween(next.from, next.to) <= 366) setRange(next);
  };

  return (
    <div className="space-y-8">
      <section aria-label="Date range" className="rounded-xl border border-line bg-white p-4">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Quick ranges">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                aria-pressed={preset === p.id}
                onClick={() => {
                  setPreset(p.id);
                  setDraft({ from: p.from, to: p.to });
                  setRange({ from: p.from, to: p.to });
                }}
                className={cn(
                  'rounded-md border px-3 py-1.5 text-sm font-medium transition-colors',
                  preset === p.id ? 'border-enamel bg-enamel-soft text-enamel' : 'border-line text-muted hover:border-enamel',
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex gap-3">
            <Field label="From" htmlFor="an-from" error={rangeError || undefined}>
              <input
                id="an-from"
                type="date"
                value={draft.from}
                onChange={(e) => setCustom({ ...draft, from: e.target.value })}
                className={inputCls(!!rangeError)}
              />
            </Field>
            <Field label="To" htmlFor="an-to">
              <input
                id="an-to"
                type="date"
                value={draft.to}
                onChange={(e) => setCustom({ ...draft, to: e.target.value })}
                className={inputCls(!!rangeError)}
              />
            </Field>
          </div>
        </div>
      </section>

      {data.isPending ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true" aria-label="Loading analytics">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : data.isError ? (
        <ErrorState error={data.error} onRetry={() => data.refetch()} />
      ) : (
        <Content a={data.data} loading={data.isFetching} />
      )}
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="display mt-1 text-3xl">{value}</p>
      {note && <p className="mt-1 text-xs text-muted">{note}</p>}
    </div>
  );
}

function ChartCard({ title, summary, children }: { title: string; summary: string; children: ReactNode }) {
  return (
    <figure className="rounded-xl border border-line bg-white p-4">
      <figcaption className="mb-4">
        <h2 className="display text-lg">{title}</h2>
        <p className="text-sm text-muted">{summary}</p>
      </figcaption>
      {children}
    </figure>
  );
}

function Content({ a, loading }: { a: Analytics; loading: boolean }) {
  const { summary: s } = a;
  const empty = a.revenueByMonth.length === 0;
  const peak = a.occupancyOverTime.reduce((m, d) => (d.rate > m.rate ? d : m), a.occupancyOverTime[0] ?? { rate: 0, day: '' });

  return (
    <div className={cn('space-y-6 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Revenue" value={money(s.totalRevenue)} note="Cancelled bookings excluded" />
        <Kpi label="Bookings" value={String(s.totalBookings)} />
        <Kpi label="Average occupancy" value={`${s.averageOccupancy}%`} />
        <Kpi label="Cancellations" value={String(s.cancelledBookings)} />
      </div>

      {empty && (
        <EmptyState
          title="No bookings in this range"
          description="Try a wider date range. Occupancy still shows below, and fills in as bookings arrive."
        />
      )}

      <ChartCard
        title="Occupancy over time"
        summary={
          peak.rate > 0
            ? `Share of rooms occupied each night. Busiest night: ${fmtDate(peak.day)} at ${peak.rate}%.`
            : 'Share of rooms occupied each night.'
        }
      >
        <div className="h-64" role="img" aria-label="Area chart of daily occupancy rate">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={a.occupancyOverTime} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="day" tickFormatter={fmtShort} minTickGap={36} {...axisProps} />
              <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} width={44} {...axisProps} />
              <Tooltip
                labelFormatter={(l) => fmtDate(String(l))}
                formatter={(v, _n, item) => [
                  `${v}% (${(item.payload as { occupied: number; totalRooms: number }).occupied} of ${(item.payload as { totalRooms: number }).totalRooms} rooms)`,
                  'Occupancy',
                ]}
              />
              <Area type="monotone" dataKey="rate" stroke={COLORS.occupancy} strokeWidth={2} fill={COLORS.occupancy} fillOpacity={0.14} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <ChartCard title="Revenue per month" summary="By month of arrival, including tax. Cancelled bookings excluded.">
          <div className="h-64" role="img" aria-label="Bar chart of revenue per month">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={a.revenueByMonth} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tickFormatter={fmtMonth} {...axisProps} />
                <YAxis tickFormatter={(v) => `$${v}`} width={56} {...axisProps} />
                <Tooltip
                  labelFormatter={(l) => fmtMonth(String(l))}
                  formatter={(v) => [money(Number(v)), 'Revenue']}
                  cursor={{ fill: '#e6edf3' }}
                />
                <Bar dataKey="revenue" fill={COLORS.revenue} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Bookings by room type" summary="Which kinds of room guests choose in this range.">
          <div className="h-64" role="img" aria-label="Bar chart of bookings by room type">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={a.bookingsByRoomType} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid stroke={COLORS.grid} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="roomType" tickFormatter={roomTypeLabel} {...axisProps} />
                <YAxis allowDecimals={false} width={32} {...axisProps} />
                <Tooltip
                  labelFormatter={(l) => `${roomTypeLabel(String(l))} rooms`}
                  formatter={(v, _n, item) => [
                    `${v} (${money((item.payload as { revenue: number }).revenue)})`,
                    'Bookings',
                  ]}
                  cursor={{ fill: '#f3ead6' }}
                />
                <Bar dataKey="bookings" fill={COLORS.types} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
