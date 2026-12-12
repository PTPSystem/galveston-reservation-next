/**
 * Month key for an owner expense, using the same local calendar month as the
 * reports summary (`Date#getFullYear` / `Date#getMonth`).
 */
export function expenseYearMonth(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Accept only `YYYY-MM`. Anything else is treated as "no month filter". */
export function parseExpenseMonthParam(value: string | null | undefined): string | null {
  if (!value || !MONTH_RE.test(value)) return null;
  return value;
}

export function formatExpenseMonthLabel(yearMonth: string): string {
  const match = MONTH_RE.exec(yearMonth);
  if (!match) return yearMonth;
  const year = Number(match[1]);
  const month = Number(match[2]);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
