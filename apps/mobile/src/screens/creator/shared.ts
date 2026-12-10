import { HttpError } from '../../services/http';

/** A message a person can act on, from whatever a request threw. */
export function errorMessage(e: unknown): string {
  if (e instanceof HttpError) {
    if (e.isNetwork) return 'Could not reach the server. Check your connection and try again.';
    if (e.status >= 500 && e.status !== 503) return 'The server had a problem. Please try again in a moment.';
    return e.message;
  }
  return 'Something went wrong. Please try again.';
}

export const formatDate = (iso: string | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const formatDateTime = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
