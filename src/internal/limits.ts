/** Shared Temporal range limits and calendar constants. */
export const NS_PER_SECOND = 1_000_000_000n;
export const DAY_NS: bigint = 86_400n * NS_PER_SECOND;
/** Days on either side of the epoch that `Temporal.Instant` can represent. */
export const MAX_DAY = 100_000_000n;
export const MAX_NS: bigint = MAX_DAY * DAY_NS;
/** The first and last days a `PlainDate` can hold, counted from the epoch. */
export const FIRST_DAY: number = -Number(MAX_DAY) - 1;
export const LAST_DAY: number = Number(MAX_DAY);

export const MIN_YEAR = -271821;
export const MAX_YEAR = 275760;

export const MAX_DAYS_IN_MONTH = [
    0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31,
] as const;

export const VALID_NTH: ReadonlySet<number> = new Set([1, 2, 3, 4, 5, -1]);
