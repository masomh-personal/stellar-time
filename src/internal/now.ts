import {
    isInstant,
    isPlainDate,
    isPlainDateTime,
    isZonedDateTime,
} from "./validation.js";

/** A value paired with a reference "now" of a compatible Temporal class. */
export type NowPair =
    | {
          readonly kind: "exact";
          readonly value: Temporal.Instant | Temporal.ZonedDateTime;
          readonly now: Temporal.Instant | Temporal.ZonedDateTime;
      }
    | {
          readonly kind: "date";
          readonly value: Temporal.PlainDate;
          readonly now: Temporal.PlainDate;
      }
    | {
          readonly kind: "dateTime";
          readonly value: Temporal.PlainDateTime;
          readonly now: Temporal.PlainDateTime;
      };

/**
 * Validates `value` against `options.now`, reading the system clock when `now`
 * is omitted. `name` is the caller's parameter name for error messages.
 */
export function pairWithNow(
    value: unknown,
    now: unknown,
    name: "target" | "value"
): NowPair {
    if (isInstant(value) || isZonedDateTime(value)) {
        const ref = now === undefined ? Temporal.Now.instant() : now;
        if (!isInstant(ref) && !isZonedDateTime(ref)) {
            throw new TypeError(
                `Expected options.now to be a Temporal.Instant or Temporal.ZonedDateTime when ${name} is an Instant or ZonedDateTime.`
            );
        }
        return { kind: "exact", value, now: ref };
    }
    if (isPlainDate(value)) {
        const ref = now === undefined ? Temporal.Now.plainDateISO() : now;
        if (!isPlainDate(ref)) {
            throw new TypeError(
                `Expected options.now to be a Temporal.PlainDate when ${name} is a Temporal.PlainDate.`
            );
        }
        return { kind: "date", value, now: ref };
    }
    if (isPlainDateTime(value)) {
        const ref = now === undefined ? Temporal.Now.plainDateTimeISO() : now;
        if (!isPlainDateTime(ref)) {
            throw new TypeError(
                `Expected options.now to be a Temporal.PlainDateTime when ${name} is a Temporal.PlainDateTime.`
            );
        }
        return { kind: "dateTime", value, now: ref };
    }
    throw new TypeError(
        `Expected ${name} to be a Temporal.Instant, Temporal.ZonedDateTime, Temporal.PlainDate, or Temporal.PlainDateTime.`
    );
}
