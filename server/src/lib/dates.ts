const MS_PER_DAY = 86_400_000;

/** Today as YYYY-MM-DD (UTC). */
export const todayISO = () => new Date().toISOString().slice(0, 10);

export const isValidISODate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** Number of nights between two YYYY-MM-DD dates (check-out minus check-in). */
export const nightsBetween = (checkIn: string, checkOut: string) =>
  Math.round((Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / MS_PER_DAY);

/** Do the half-open ranges [aIn, aOut) and [bIn, bOut) overlap? Mirrors the DB constraint. */
export const rangesOverlap = (aIn: string, aOut: string, bIn: string, bOut: string) =>
  aIn < bOut && bIn < aOut;
