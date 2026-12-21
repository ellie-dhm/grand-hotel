import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import PriceBreakdown from '../components/PriceBreakdown';
import { RatingSummary, StarInput, Stars } from '../components/Stars';
import { discountFormSchema, priceRuleFormSchema, reviewFormSchema } from '../lib/schemas';
import type { Quote } from '../lib/types';
import { useState } from 'react';

const quote: Quote = {
  nights: 2,
  roomTotal: 215,
  servicesTotal: 0,
  discountPercent: 10,
  discountAmount: 21.5,
  subtotal: 193.5,
  tax: 19.35,
  total: 212.85,
};

describe('PriceBreakdown with seasonal rates and a code', () => {
  it('shows the discount line and the changed nightly rates', () => {
    render(
      <PriceBreakdown
        quote={quote}
        taxRate={0.1}
        discountCode="WELCOME10"
        nightly={[
          { date: '2027-03-04', rate: 100, baseRate: 100, rules: [] },
          { date: '2027-03-05', rate: 115, baseRate: 100, rules: ['Weekend'] },
        ]}
      />,
    );
    expect(screen.getByText(/Discount WELCOME10 \(10%\)/)).toBeInTheDocument();
    expect(screen.getByText('-$21.50')).toBeInTheDocument();
    expect(screen.getByText(/Rates change on some of your nights/)).toBeInTheDocument();
    expect(screen.getByText('$212.85')).toBeInTheDocument();
  });

  it('shows no seasonal note or discount when nothing applies', () => {
    render(
      <PriceBreakdown
        quote={{ ...quote, discountAmount: 0, discountPercent: 0 }}
        taxRate={0.1}
        nightly={[{ date: '2027-03-04', rate: 100, baseRate: 100, rules: [] }]}
      />,
    );
    expect(screen.queryByText(/Discount/)).toBeNull();
    expect(screen.queryByText(/Rates change/)).toBeNull();
  });
});

describe('stars', () => {
  it('describes the rating for screen readers', () => {
    render(<Stars value={4} />);
    expect(screen.getByRole('img', { name: '4 out of 5 stars' })).toBeInTheDocument();
  });

  it('says when a room has no reviews', () => {
    render(<RatingSummary average={null} count={0} />);
    expect(screen.getByText('No reviews yet')).toBeInTheDocument();
  });

  it('shows the average and the count', () => {
    render(<RatingSummary average={4.5} count={2} />);
    expect(screen.getByText('4.5')).toBeInTheDocument();
    expect(screen.getByText('(2 reviews)')).toBeInTheDocument();
  });

  it('the picker selects a rating by click', async () => {
    function Harness() {
      const [v, setV] = useState(0);
      return (
        <>
          <StarInput value={v} onChange={setV} />
          <output>{v}</output>
        </>
      );
    }
    render(<Harness />);
    await userEvent.click(screen.getByRole('radio', { name: /4 stars/ }));
    expect(screen.getByRole('status')).toHaveTextContent('4');
    expect(screen.getByRole('radio', { name: /4 stars/ })).toHaveAttribute('aria-checked', 'true');
  });
});

describe('bonus form rules (same limits as the server)', () => {
  it('review needs 1-5 stars and at most 1000 characters', () => {
    expect(reviewFormSchema.safeParse({ rating: 0, comment: '' }).success).toBe(false);
    expect(reviewFormSchema.safeParse({ rating: 6, comment: '' }).success).toBe(false);
    expect(reviewFormSchema.safeParse({ rating: 5, comment: 'x'.repeat(1001) }).success).toBe(false);
    expect(reviewFormSchema.safeParse({ rating: 5, comment: 'Lovely' }).success).toBe(true);
  });

  const rule = { name: 'Weekend', percentChange: 15, startDate: '', endDate: '', daysOfWeek: [5, 6], roomType: '' };
  it('a seasonal rule needs dates or days', () => {
    expect(priceRuleFormSchema.safeParse(rule).success).toBe(true);
    expect(priceRuleFormSchema.safeParse({ ...rule, daysOfWeek: [] }).success).toBe(false);
  });
  it('a seasonal rule cannot end before it starts or change nothing', () => {
    expect(priceRuleFormSchema.safeParse({ ...rule, startDate: '2027-02-01', endDate: '2027-01-01' }).success).toBe(false);
    expect(priceRuleFormSchema.safeParse({ ...rule, percentChange: 0 }).success).toBe(false);
  });

  const code = { code: 'summer20', description: '', percentOff: 20, validFrom: '', validUntil: '', maxUses: null };
  it('discount codes are upper-cased and limited to 100%', () => {
    const r = discountFormSchema.safeParse(code);
    expect(r.success && r.data.code).toBe('SUMMER20');
    expect(discountFormSchema.safeParse({ ...code, percentOff: 101 }).success).toBe(false);
    expect(discountFormSchema.safeParse({ ...code, code: 'a' }).success).toBe(false);
  });
});
