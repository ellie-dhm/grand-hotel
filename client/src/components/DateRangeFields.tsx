import { addDays, todayISO } from '../lib/format';
import { Field, inputCls } from './ui';

/** Check-in / check-out inputs. Picking a check-in on or after the check-out clears the check-out. */
export default function DateRangeFields({
  checkIn,
  checkOut,
  onChange,
  errors,
  idPrefix = 'dates',
}: {
  checkIn: string;
  checkOut: string;
  onChange: (v: { checkIn: string; checkOut: string }) => void;
  errors?: { checkIn?: string; checkOut?: string };
  idPrefix?: string;
}) {
  const today = todayISO();
  return (
    <>
      <Field label="Check-in" htmlFor={`${idPrefix}-in`} error={errors?.checkIn}>
        <input
          id={`${idPrefix}-in`}
          type="date"
          min={today}
          value={checkIn}
          aria-invalid={!!errors?.checkIn}
          onChange={(e) => {
            const v = e.target.value;
            onChange({ checkIn: v, checkOut: checkOut && checkOut <= v ? '' : checkOut });
          }}
          className={inputCls(!!errors?.checkIn)}
        />
      </Field>
      <Field label="Check-out" htmlFor={`${idPrefix}-out`} error={errors?.checkOut}>
        <input
          id={`${idPrefix}-out`}
          type="date"
          min={addDays(checkIn || today, 1)}
          value={checkOut}
          aria-invalid={!!errors?.checkOut}
          onChange={(e) => onChange({ checkIn, checkOut: e.target.value })}
          className={inputCls(!!errors?.checkOut)}
        />
      </Field>
    </>
  );
}
