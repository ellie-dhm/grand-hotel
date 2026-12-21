import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const HOTEL_NAME = 'Grand Hotel';
const CUR = '$';
const PAGE_W = 595.28; // A4
const PAGE_H = 841.89;
const M = 50;

// Standard PDF fonts only support Latin-1; replace anything else instead of crashing.
const safe = (s: unknown) => String(s ?? '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
const money = (n: number) => `${CUR}${Number(n).toFixed(2)}`;
const fmtDate = (iso: string) =>
  new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

/** Builds the invoice for a booking row as returned by BOOKING_SELECT (snake_case). */
export async function buildInvoicePdf(b: any): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${b.reference}`);
  pdf.setAuthor(HOTEL_NAME);

  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.11, 0.12, 0.15);
  const muted = rgb(0.45, 0.47, 0.52);
  const accent = rgb(0.09, 0.25, 0.45);
  const hairline = rgb(0.87, 0.88, 0.9);
  const right = PAGE_W - M;

  let page = pdf.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - M;

  const draw = (s: string, x: number, size = 10, f = font, color = ink) =>
    page.drawText(safe(s), { x, y, size, font: f, color });
  const drawRight = (s: string, xr: number, size = 10, f = font, color = ink) => {
    const t = safe(s);
    page.drawText(t, { x: xr - f.widthOfTextAtSize(t, size), y, size, font: f, color });
  };
  const rule = (yy: number) =>
    page.drawLine({ start: { x: M, y: yy }, end: { x: right, y: yy }, thickness: 0.7, color: hairline });
  const fit = (s: string, maxW: number, size = 10) => {
    let t = safe(s);
    while (t.length > 3 && font.widthOfTextAtSize(t, size) > maxW) t = t.slice(0, -4) + '...';
    return t;
  };
  const ensureSpace = (h: number) => {
    if (y - h < M + 60) {
      page = pdf.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - M;
    }
  };

  // ---- header ----
  y -= 14;
  draw(HOTEL_NAME, M, 22, bold, accent);
  drawRight('INVOICE', right, 22, bold);
  y -= 20;
  draw('Thank you for your stay', M, 9, font, muted);
  drawRight(`No. ${b.reference}`, right, 10, bold);
  y -= 13;
  const issued = String(b.checked_out_at ?? new Date().toISOString()).slice(0, 10);
  drawRight(`Issued ${fmtDate(issued)}`, right, 9, font, muted);

  // ---- guest + stay ----
  y -= 34;
  draw('BILLED TO', M, 8, bold, muted);
  draw('STAY', 320, 8, bold, muted);
  y -= 15;
  draw(b.guest?.full_name ?? 'Guest', M, 11, bold);
  draw(`Room ${b.room?.number} - ${b.room?.name}`, 320, 11, bold);
  y -= 14;
  draw(b.guest?.email ?? '', M, 10, font, muted);
  draw(`${fmtDate(b.check_in)} to ${fmtDate(b.check_out)}`, 320, 10, font, muted);
  y -= 13;
  if (b.guest?.phone) draw(b.guest.phone, M, 10, font, muted);
  draw(`${b.nights} night${b.nights === 1 ? '' : 's'}`, 320, 10, font, muted);

  // ---- line items ----
  y -= 38;
  draw('DESCRIPTION', M, 8, bold, muted);
  drawRight('QTY', 380, 8, bold, muted);
  drawRight('UNIT PRICE', 470, 8, bold, muted);
  drawRight('AMOUNT', right, 8, bold, muted);
  y -= 9;
  rule(y);

  const row = (desc: string, qty: number, unit: number, amount: number) => {
    ensureSpace(22);
    y -= 21;
    draw(fit(desc, 270), M);
    drawRight(String(qty), 380);
    drawRight(money(unit), 470);
    drawRight(money(amount), right);
  };

  const nights = Number(b.nights) || 1;
  row(`Accommodation - Room ${b.room?.number} (${b.room?.name})`, nights, Number(b.room_total) / nights, Number(b.room_total));
  for (const s of (b.booking_services ?? []) as any[]) {
    row(s.service?.name ?? 'Service', s.quantity, Number(s.unit_price), Number(s.unit_price) * s.quantity);
  }

  // ---- totals ----
  ensureSpace(110);
  y -= 14;
  rule(y);
  const discount = Number(b.discount_amount ?? 0);
  const subtotal = Number(b.room_total) - discount + Number(b.services_total);
  const taxPct = subtotal > 0 ? (Number(b.tax) / subtotal) * 100 : 0;
  y -= 20;
  if (discount > 0) {
    const label = `Discount ${b.discount_code ?? ''} (${Number(b.discount_percent)}%)`.replace(/\s+/g, ' ');
    draw(label, 340, 10, font, muted);
    drawRight('-' + money(discount), right);
    y -= 17;
  }
  draw('Subtotal', 340, 10, font, muted);
  drawRight(money(subtotal), right);
  y -= 17;
  draw(`Tax (${taxPct.toFixed(1).replace(/\.0$/, '')}%)`, 340, 10, font, muted);
  drawRight(money(Number(b.tax)), right);
  y -= 10;
  page.drawLine({ start: { x: 340, y }, end: { x: right, y }, thickness: 0.7, color: hairline });
  y -= 22;
  draw('Total', 340, 13, bold);
  drawRight(money(Number(b.total)), right, 15, bold, accent);

  // ---- footer ----
  page.drawText(safe(`${HOTEL_NAME} - invoice ${b.reference}`), { x: M, y: 32, size: 8, font, color: muted });

  // Plain (non-compressed) object table: opens in every viewer, including older or basic ones.
  return pdf.save({ useObjectStreams: false });
}
