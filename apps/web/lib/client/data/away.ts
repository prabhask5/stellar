/**
 * What only the server has, and it does not say: asked again every few seconds, a query says each time that it
 * has not failed yet, and with no signal it does not even ask.
 */
export const isAway = (q: {
  data: unknown;
  isError: boolean;
  isPaused: boolean;
  errorUpdateCount: number;
}): boolean => q.data === undefined && (q.isError || q.isPaused || q.errorUpdateCount > 0);
