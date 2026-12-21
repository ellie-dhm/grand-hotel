import { Star } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn';

/** Read-only stars. Fractions round to the nearest half star visually. */
export function Stars({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          aria-hidden
          className={cn('size-4', value >= i - 0.25 ? 'fill-brass text-brass' : 'fill-transparent text-line')}
        />
      ))}
    </span>
  );
}

/** "4.5 (12 reviews)" or a quiet "No reviews yet". */
export function RatingSummary({ average, count }: { average?: number | null; count?: number }) {
  if (!count || average == null) return <span className="text-sm text-muted">No reviews yet</span>;
  return (
    <span className="inline-flex items-center gap-2 text-sm">
      <Stars value={average} />
      <span className="font-medium">{average.toFixed(1)}</span>
      <span className="text-muted">
        ({count} review{count === 1 ? '' : 's'})
      </span>
    </span>
  );
}

/** Accessible star picker: a radio group, so arrow keys work. */
export function StarInput({
  value,
  onChange,
  invalid,
  id,
}: {
  value: number;
  onChange: (n: number) => void;
  invalid?: boolean;
  id?: string;
}) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  const labels = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];
  return (
    <div>
      <div
        id={id}
        role="radiogroup"
        aria-label="Rating"
        aria-invalid={invalid}
        className="inline-flex gap-1"
        onMouseLeave={() => setHover(0)}
      >
        {[1, 2, 3, 4, 5].map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={value === i}
            aria-label={`${i} star${i === 1 ? '' : 's'}, ${labels[i - 1]}`}
            tabIndex={value === i || (value === 0 && i === 1) ? 0 : -1}
            onClick={() => onChange(i)}
            onMouseEnter={() => setHover(i)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange(Math.min(5, (value || 0) + 1));
              if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange(Math.max(1, (value || 2) - 1));
            }}
            className="rounded p-0.5"
          >
            <Star className={cn('size-8', shown >= i ? 'fill-brass text-brass' : 'fill-transparent text-line')} aria-hidden />
          </button>
        ))}
      </div>
      <p className="mt-1 h-5 text-sm text-muted" aria-live="polite">
        {shown ? labels[shown - 1] : ''}
      </p>
    </div>
  );
}
