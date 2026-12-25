import type { CronExpression, CronNthWeekday } from "../cron.js";

export interface CronInternal {
    readonly secondSet: ReadonlySet<number>;
    readonly minuteSet: ReadonlySet<number>;
    readonly hourSet: ReadonlySet<number>;
    readonly domSet: ReadonlySet<number>;
    readonly monthSet: ReadonlySet<number>;
    readonly dowSet: ReadonlySet<number>;
    readonly domWildcard: boolean;
    readonly dowWildcard: boolean;
    readonly lastDom: boolean;
    readonly nthDow: readonly CronNthWeekday[];
    /** Runs in both passes of a repeated wall time. */
    readonly repeats: boolean;
}

export const cronInternals: WeakMap<CronExpression, CronInternal> =
    new WeakMap();

export function assertCronExpression(
    cron: unknown,
    name = "cron"
): asserts cron is CronExpression {
    if (
        typeof cron !== "object" ||
        cron === null ||
        !cronInternals.has(cron as CronExpression)
    ) {
        throw new TypeError(
            `Expected ${name} to be a CronExpression created by parseCron.`
        );
    }
}
