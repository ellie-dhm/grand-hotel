import { lazy, Suspense, useState } from 'react';
import { Skeleton, Tabs } from '../components/ui';
import { useDocumentTitle } from '../lib/hooks';

// Each tab is its own chunk, so the chart library only downloads when an admin opens Overview.
const Overview = lazy(() => import('./admin/Overview'));
const RoomsPanel = lazy(() => import('./admin/RoomsPanel'));
const ServicesPanel = lazy(() => import('./admin/ServicesPanel'));
const PricingPanel = lazy(() => import('./admin/PricingPanel'));
const UsersPanel = lazy(() => import('./admin/UsersPanel'));

type Tab = 'overview' | 'rooms' | 'services' | 'pricing' | 'people';

export default function AdminPage() {
  useDocumentTitle('Admin');
  const [tab, setTab] = useState<Tab>('overview');
  return (
    <div>
      <h1 className="display text-3xl sm:text-4xl">Administration</h1>
      <div className="mt-6">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'overview', label: 'Overview' },
            { id: 'rooms', label: 'Rooms and pricing' },
            { id: 'services', label: 'Services' },
            { id: 'pricing', label: 'Seasonal rates and codes' },
            { id: 'people', label: 'Staff and guests' },
          ]}
        />
      </div>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-96 w-full" />}>
          {tab === 'overview' && <Overview />}
          {tab === 'rooms' && <RoomsPanel />}
          {tab === 'services' && <ServicesPanel />}
          {tab === 'pricing' && <PricingPanel />}
          {tab === 'people' && <UsersPanel />}
        </Suspense>
      </div>
    </div>
  );
}
