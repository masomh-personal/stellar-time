import {
    assertRecurrence,
    isRecurrenceRule,
} from "./internal/recurrence-state.js";
import type { RecurrenceRule, RecurrenceSet } from "./recurrence.js";

const WEEKDAYS = [
    "",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];
const MONTHS = [
    "",
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const UNITS = {
    daily: "day",
    weekly: "week",
    monthly: "month",
    yearly: "year",
};

function list(items: readonly string[]): string {
    if (items.length < 2) return items.join("");
    return `${items.slice(0, -1).join(", ")} and ${items.at(-1)!}`;
}

function ordinal(n: number): string {
    const tens = n % 100;
    const suffix =
        tens > 10 && tens < 14
            ? "th"
            : (["th", "st", "nd", "rd"][n % 10] ?? "th");
    return `${n}${suffix}`;
}

function position(n: number): string {
    if (n > 0) return ordinal(n);
    if (n === -1) return "last";
    return `${ordinal(-n)} to last`;
}

// -1 is "last", -2 "2nd to last". Positive positions sort first.
function positions(values: readonly number[]): string {
    const sorted = [...values].sort(
        (a, b) => Number(a < 0) - Number(b < 0) || (a < 0 ? b - a : a - b)
    );
    return list(sorted.map(position));
}

// Wall-clock text in the rule's zone. The zone itself is not named.
function clock(time: Temporal.PlainDateTime): string {
    const text = time.toPlainTime().toString();
    return text.endsWith(":00") && text.length === 8 ? text.slice(0, 5) : text;
}

function isoDate(value: Temporal.PlainDate): string {
    return value.withCalendar("iso8601").toString();
}

function dateTime(value: Temporal.ZonedDateTime, timeZone: string): string {
    const wall = value.withTimeZone(timeZone).toPlainDateTime();
    return `${isoDate(wall.toPlainDate())} ${clock(wall)}`;
}

function exclusions(
    values: RecurrenceRule["exdates"],
    timeZone: string
): string {
    if (values.length === 0) return "";
    const texts = values.map((value) =>
        "epochNanoseconds" in value ? dateTime(value, timeZone) : isoDate(value)
    );
    return `, except ${list(texts)}`;
}

function ordinalWeekdays(
    selectors: NonNullable<RecurrenceRule["nthWeekdays"]>
): string {
    const byDay = new Map<number, number[]>();
    for (const { weekday, nth } of selectors) {
        byDay.set(weekday, [...(byDay.get(weekday) ?? []), nth]);
    }
    return list(
        [...byDay].map(
            ([weekday, nth]) => `the ${positions(nth)} ${WEEKDAYS[weekday]!}`
        )
    );
}

// The day restrictions, including those a rule takes from its `dtstart`.
function dayClause(rule: RecurrenceRule): string {
    const { frequency, byWeekday, byMonthDay, byMonth, dtstart } = rule;
    const start = dtstart.toPlainDate().withCalendar("iso8601");
    const months = byMonth && list(byMonth.map((m) => MONTHS[m]!));
    const weekdays = byWeekday && list(byWeekday.map((d) => WEEKDAYS[d]!));
    const selectors =
        rule.nthWeekdays ?? (rule.nthWeekday ? [rule.nthWeekday] : undefined);
    if (selectors) {
        const wholeYear = frequency === "yearly" ? " of the year" : "";
        const scope = months ? ` of ${months}` : wholeYear;
        return ` on ${ordinalWeekdays(selectors)}${scope}`;
    }

    const dayNumbers = byMonthDay && `the ${positions(byMonthDay)}`;
    const inMonths = months ? ` in ${months}` : "";
    if (frequency === "daily") {
        const only = [
            weekdays && ` on ${weekdays}`,
            dayNumbers && ` on ${dayNumbers} of the month`,
            inMonths,
        ].join("");
        return only && `, only${only}`;
    }
    if (frequency === "weekly") {
        const days = weekdays ?? WEEKDAYS[start.dayOfWeek]!;
        const filter = dayNumbers ? `, only on ${dayNumbers} of the month` : "";
        return ` on ${days}${filter}${months ? `, only in ${months}` : ""}`;
    }

    const everyMonth = frequency === "yearly" ? " of every month" : "";
    const scope = months ? ` of ${months}` : everyMonth;
    if (weekdays) {
        const days = ` on every ${weekdays}`;
        return dayNumbers
            ? `${days} that falls on ${dayNumbers} day${scope || " of the month"}`
            : `${days}${inMonths}`;
    }
    if (dayNumbers) return ` on ${dayNumbers} day${scope}`;
    // Neither day selector: the day comes from `dtstart`.
    const day = `the ${ordinal(start.day)}`;
    if (months) return ` on ${day} of ${months}`;
    return frequency === "yearly"
        ? ` on ${MONTHS[start.month]!} ${start.day}`
        : ` on ${day}`;
}

function describeRule(rule: RecurrenceRule, anchored: boolean): string {
    const { frequency, interval, count, until, dtstart } = rule;
    const unit = UNITS[frequency];
    let text = interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`;
    text += dayClause(rule);
    if (rule.bySetPosition) {
        text += `, keeping only the ${positions(rule.bySetPosition)} of those dates in each ${unit}`;
    }
    text += ` at ${clock(dtstart.toPlainDateTime())}`;
    if (
        rule.weekStartsOn !== 1 &&
        frequency === "weekly" &&
        (interval > 1 || rule.bySetPosition)
    ) {
        text += `, with weeks starting on ${WEEKDAYS[rule.weekStartsOn]!}`;
    }
    // The start fixes what a count counts from and which periods an interval selects.
    if (interval > 1 || count !== undefined || anchored) {
        text += `, starting ${isoDate(dtstart.toPlainDate())}`;
    }
    if (count !== undefined) {
        text += `, ${count} ${count === 1 ? "time" : "times"}`;
    }
    if (until) {
        const end = until.toZonedDateTimeISO(dtstart.timeZoneId);
        text += `, until ${dateTime(end, dtstart.timeZoneId)}`;
    }
    return text + exclusions(rule.exdates, dtstart.timeZoneId);
}

function describeSet(set: RecurrenceSet): string {
    const { rules, rdates, exdates } = set;
    const anchored = rules.some(
        (rule) =>
            rule.dtstart.epochNanoseconds !== rules[0]!.dtstart.epochNanoseconds
    );
    const timeZone = rules[0]?.dtstart.timeZoneId ?? rdates[0]!.timeZoneId;
    const parts = rules.map((rule) => describeRule(rule, anchored));
    if (rdates.length > 0) {
        const extra = list(rdates.map((date) => dateTime(date, timeZone)));
        parts.push(`${parts.length > 0 ? "also on" : "On"} ${extra}`);
    }
    return parts.join("; ") + exclusions(exdates, timeZone);
}

/**
 * Describes a recurrence rule or set in English, without naming the time zone.
 * The wording is for people and may change between releases.
 *
 * @param rule - A `RecurrenceRule` or `RecurrenceSet`.
 * @returns The description.
 * @throws {TypeError} If `rule` is not a rule or set created by `stellar-time/recurrence`.
 * @example
 * ```ts
 * import { parseRRule } from "stellar-time/recurrence";
 * import { describeRecurrence } from "stellar-time/recurrence-description";
 *
 * const start = Temporal.ZonedDateTime.from("2026-06-02T09:00[UTC]");
 * describeRecurrence(parseRRule("FREQ=MONTHLY;BYDAY=1TU,3TU", start));
 * // "Every month on the 1st and 3rd Tuesday at 09:00"
 * ```
 */
export function describeRecurrence(
    rule: RecurrenceRule | RecurrenceSet
): string {
    assertRecurrence(rule);
    return isRecurrenceRule(rule)
        ? describeRule(rule, false)
        : describeSet(rule);
}
