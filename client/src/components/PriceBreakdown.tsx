import { fmtShort, money } from '../lib/format';
import type { NightlyRate, Quote } from '../lib/types';

/** Itemised price. The numbers always come from the server's quote, never recalculated here. */
export default function PriceBreakdown({
  quote,
  taxRate,
  nightly,
  discountCode,
}: {
  quote: Quote;
  taxRate: number;
  nightly?: NightlyRate[];
  discountCode?: string | null;
}) {
  const pct = `${(taxRate * 100).toFixed(1).replace(/\.0$/, '')}%`;
  const seasonal = (nightly ?? []).some((n) => n.rules.length > 0);
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between">
        <dt className="text-muted">
          {quote.nights} night{quote.nights === 1 ? '' : 's'}
        </dt>
        <dd>{money(quote.roomTotal)}</dd>
      </div>
      {seasonal && nightly && (
        <details className="rounded-md bg-brass-soft/60 px-3 py-2 text-xs">
          <summary className="cursor-pointer font-medium text-brass-ink">Rates change on some of your nights</summary>
          <ul className="mt-2 space-y-1">
            {nightly.map((n) => (
              <li key={n.date} className="flex justify-between gap-3">
                <span>
                  {fmtShort(n.date)}
                  {n.rules.length > 0 && <span className="text-muted">, {n.rules.join(' and ')}</span>}
                </span>
                <span className={n.rate !== n.baseRate ? 'font-medium' : ''}>{money(n.rate)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {quote.discountAmount > 0 && (
        <div className="flex justify-between text-emerald-800">
          <dt>
            Discount{discountCode ? ` ${discountCode}` : ''} ({quote.discountPercent}%)
          </dt>
          <dd>-{money(quote.discountAmount)}</dd>
        </div>
      )}
      {quote.servicesTotal > 0 && (
        <div className="flex justify-between">
          <dt className="text-muted">Extras</dt>
          <dd>{money(quote.servicesTotal)}</dd>
        </div>
      )}
      <div className="flex justify-between">
        <dt className="text-muted">Tax ({pct})</dt>
        <dd>{money(quote.tax)}</dd>
      </div>
      <div className="flex items-baseline justify-between border-t border-line pt-3">
        <dt className="font-medium">Total</dt>
        <dd className="display text-2xl">{money(quote.total)}</dd>
      </div>
    </dl>
  );
}
