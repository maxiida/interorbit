/** US federal holidays for a given year (observed dates, YYYY-MM-DD). */
export interface FederalHoliday {
  date: string
  label: string
}

function iso(year: number, month: number, day: number) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** The n-th given weekday (0 = Sunday) of a month; n = -1 means the last one. */
function nthWeekday(year: number, month: number, weekday: number, n: number) {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay()
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const last = new Date(Date.UTC(year, month - 1, lastDay)).getUTCDay()
  return lastDay - ((last - weekday + 7) % 7)
}

/** Fixed-date holidays move to Friday / Monday when they fall on a weekend. */
function observed(year: number, month: number, day: number) {
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  const shifted = new Date(Date.UTC(year, month - 1, day + (weekday === 6 ? -1 : weekday === 0 ? 1 : 0)))
  return iso(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate())
}

export function getUsFederalHolidays(year: number): FederalHoliday[] {
  return [
    { date: observed(year, 1, 1), label: "New Year's Day" },
    { date: iso(year, 1, nthWeekday(year, 1, 1, 3)), label: 'Martin Luther King Jr. Day' },
    { date: iso(year, 2, nthWeekday(year, 2, 1, 3)), label: "Presidents' Day" },
    { date: iso(year, 5, nthWeekday(year, 5, 1, -1)), label: 'Memorial Day' },
    { date: observed(year, 6, 19), label: 'Juneteenth' },
    { date: observed(year, 7, 4), label: 'Independence Day' },
    { date: iso(year, 9, nthWeekday(year, 9, 1, 1)), label: 'Labor Day' },
    { date: iso(year, 10, nthWeekday(year, 10, 1, 2)), label: 'Columbus Day' },
    { date: observed(year, 11, 11), label: 'Veterans Day' },
    { date: iso(year, 11, nthWeekday(year, 11, 4, 4)), label: 'Thanksgiving Day' },
    { date: observed(year, 12, 25), label: 'Christmas Day' },
  ]
}
