import { api } from './api';

/** Fetches a protected PDF with the auth header and checks it really is a PDF. */
export async function fetchPdf(path: string): Promise<Blob> {
  // The API returns the file as base64 inside normal JSON, which download managers leave alone.
  const { base64 } = await api.get<{ filename: string; base64: string }>(path);
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  if (bin.slice(0, 5) !== '%PDF-') throw new Error('The invoice could not be read. Please try again.');
  return new Blob([bytes], { type: 'application/pdf' });
}

/** Saves a blob to the user's computer. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/**
 * Shows a blob in a tab that was opened on click (browsers block tabs opened after an await),
 * so the PDF opens in the browser's own viewer without needing any other program.
 * Falls back to saving the file if the tab was blocked.
 */
export function viewBlob(blob: Blob, tab: Window | null, filename: string) {
  if (!tab) return saveBlob(blob, filename);
  tab.location.href = URL.createObjectURL(blob);
}

export async function downloadFile(path: string, filename: string) {
  saveBlob(await fetchPdf(path), filename);
}
