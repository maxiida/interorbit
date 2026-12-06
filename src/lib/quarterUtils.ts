import { getLocalQuarterLabel, getLocalQuarterStart, nowLocal, parseLocalDate } from '@/lib/appTime';

export function getCurrentQuarterStart(date = nowLocal()) {
  return getLocalQuarterStart(date);
}

export function getCurrentQuarterLabel(date = nowLocal()) {
  return getLocalQuarterLabel(date);
}

export function isUpdatedThisQuarter(value?: string | Date | null) {
  if (!value) return false;

  const date = parseLocalDate(value);
  if (!date) return false;

  return date >= getCurrentQuarterStart();
}
