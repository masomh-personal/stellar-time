import type { BusinessCalendar } from "../business.js";
import type { DayOfWeek } from "../calendar.js";

/** Wall-clock `[open, close)` nanoseconds from a date's midnight; `close` may pass the next one. */
export type WallWindow = readonly [open: bigint, close: bigint];

export interface InternalCalendarState {
    readonly weekendSet: ReadonlySet<DayOfWeek>;
    // Observed dates per year, as `month * 100 + day` keys.
    readonly holidayYearCache: Map<string, ReadonlySet<number>>;
    readonly timeZone: string;
    /** Whether any window runs past midnight. */
    readonly overnight: boolean;
    /** The windows that start on an ISO date, sorted and non-overlapping. */
    readonly windowsOn: (date: Temporal.PlainDate) => readonly WallWindow[];
}

export const calendarStates: WeakMap<BusinessCalendar, InternalCalendarState> =
    new WeakMap();

export function assertBusinessCalendar(
    calendar: unknown
): asserts calendar is BusinessCalendar {
    if (
        typeof calendar !== "object" ||
        calendar === null ||
        !calendarStates.has(calendar as BusinessCalendar)
    ) {
        throw new TypeError(
            "Expected calendar to be a BusinessCalendar created by createBusinessCalendar()."
        );
    }
}
