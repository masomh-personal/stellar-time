import { timeNanoseconds } from "./dates.js";
import { isDuration } from "./validation.js";

/**
 * Exact nanoseconds of a non-negative, time-only duration or duration object.
 * `purpose` completes the error message for calendar units.
 */
export function timeOnlyNanoseconds(
    duration: unknown,
    name: string,
    purpose: string
): bigint {
    if (
        !isDuration(duration) &&
        (typeof duration !== "object" ||
            duration === null ||
            Array.isArray(duration))
    ) {
        throw new TypeError(
            `Expected ${name} to be a Temporal.Duration or duration object.`
        );
    }
    const dur = isDuration(duration)
        ? duration
        : Temporal.Duration.from(duration as Temporal.DurationLike);
    if (
        dur.years !== 0 ||
        dur.months !== 0 ||
        dur.weeks !== 0 ||
        dur.days !== 0
    ) {
        throw new RangeError(
            `Expected a time-only ${name} (hours, minutes, seconds, milliseconds, microseconds, nanoseconds) for ${purpose}.`
        );
    }
    if (dur.sign < 0) {
        throw new RangeError(`Expected ${name} to be non-negative.`);
    }
    return timeNanoseconds(dur);
}
