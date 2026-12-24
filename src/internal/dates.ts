import { MAX_YEAR, MIN_YEAR, NS_PER_SECOND } from "./limits.js";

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

/** Days from 1970-01-01 to the ISO date of `date`. */
export function epochDay(date: Temporal.PlainDate): number {
    return new Temporal.PlainDate(1970, 1, 1).until(
        date.withCalendar("iso8601")
    ).days;
}

/** Whether an ISO year/month/day is inside `Temporal.PlainDate`'s range. */
export function isRepresentableDay(
    year: number,
    month: number,
    day: number
): boolean {
    const monthDay = month * 100 + day;
    return (
        year >= MIN_YEAR &&
        year <= MAX_YEAR &&
        !(year === MIN_YEAR && monthDay < 419) &&
        !(year === MAX_YEAR && monthDay > 913)
    );
}

/**
 * The extreme ISO years are partial. Returns a complete year in the same
 * 400-year Gregorian cycle for them, and `year` itself otherwise.
 */
export function completeYear(year: number): number {
    if (year === MAX_YEAR) return year - 400;
    return year === MIN_YEAR ? year + 400 : year;
}

/** Exact length of a duration's time fields; calendar fields are ignored. */
export function timeNanoseconds(duration: Temporal.Duration): bigint {
    return (
        BigInt(duration.hours) * 3_600n * NS_PER_SECOND +
        BigInt(duration.minutes) * 60n * NS_PER_SECOND +
        BigInt(duration.seconds) * NS_PER_SECOND +
        BigInt(duration.milliseconds) * 1_000_000n +
        BigInt(duration.microseconds) * 1_000n +
        BigInt(duration.nanoseconds)
    );
}
