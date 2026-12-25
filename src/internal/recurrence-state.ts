import type { RecurrenceRule, RecurrenceSet } from "../recurrence.js";

export interface ExdateLookup {
    readonly dates: ReadonlySet<string>;
    readonly instants: ReadonlySet<bigint>;
}

export interface RecurrenceSetState {
    readonly timeZone: string;
    readonly lookup: ExdateLookup;
}

// Keys brand values created by `recurrence`; values are built once per key.
export const recurrenceRules: WeakMap<RecurrenceRule, ExdateLookup> =
    new WeakMap();
export const recurrenceSets: WeakMap<RecurrenceSet, RecurrenceSetState> =
    new WeakMap();

export function isRecurrenceRule(value: unknown): value is RecurrenceRule {
    return (
        typeof value === "object" &&
        value !== null &&
        recurrenceRules.has(value as RecurrenceRule)
    );
}

export function assertRecurrence(
    value: unknown
): asserts value is RecurrenceRule | RecurrenceSet {
    if (
        !isRecurrenceRule(value) &&
        !(
            typeof value === "object" &&
            value !== null &&
            recurrenceSets.has(value as RecurrenceSet)
        )
    ) {
        throw new TypeError(
            "Expected a RecurrenceRule or RecurrenceSet created by stellar-time/recurrence."
        );
    }
}
