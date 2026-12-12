/**
 * The nth (1..5) or last (-1) ISO `weekday` of a month, or null when the
 * month has no nth occurrence. Shared by business holidays and recurrence.
 */
export function nthWeekdayOfMonth(
    year: number,
    month: number,
    weekday: number,
    nth: number
): Temporal.PlainDate | null {
    const ym = Temporal.PlainYearMonth.from({ year, month });
    if (nth === -1) {
        const last = Temporal.PlainDate.from({
            year,
            month,
            day: ym.daysInMonth,
        });
        return last.subtract({ days: (last.dayOfWeek - weekday + 7) % 7 });
    }
    const first = Temporal.PlainDate.from({ year, month, day: 1 });
    const day = 1 + ((weekday - first.dayOfWeek + 7) % 7) + (nth - 1) * 7;
    return day > ym.daysInMonth
        ? null
        : Temporal.PlainDate.from({ year, month, day });
}
