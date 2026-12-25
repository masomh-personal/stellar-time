import type { CronExpression, CronNthWeekday } from "./cron.js";
import {
    assertCronExpression,
    cronInternals,
    type CronInternal,
} from "./internal/cron-state.js";

const MONTHS = [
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
] as const;

const WEEKDAYS = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
] as const;

const ORDINALS = ["first", "second", "third", "fourth", "fifth"] as const;

// Beyond this many distinct times, describe the fields instead of listing them.
const MAX_LISTED_TIMES = 6;

function joinList(items: readonly string[]): string {
    const head = items.slice(0, -1).join(", ");
    return head ? `${head} and ${items.at(-1)!}` : items[0]!;
}

// Collapses runs of three or more consecutive values into "a through b".
function describeValues(
    values: readonly number[],
    name: (value: number) => string = String
): string {
    const parts: string[] = [];
    for (let i = 0; i < values.length;) {
        let j = i;
        while (values[j + 1] === values[j]! + 1) j++;
        if (j - i >= 2) {
            parts.push(`${name(values[i]!)} through ${name(values[j]!)}`);
        } else {
            for (let k = i; k <= j; k++) parts.push(name(values[k]!));
        }
        i = j + 1;
    }
    return joinList(parts);
}

// `n` when the values are exactly 0, n, 2n, … below `size`, with n above 1.
// n must divide `size`, or the last gap is shorter and "every n" would be wrong.
function stepOf(values: readonly number[], size: number): number | undefined {
    const step = values[1]! - values[0]!;
    return values[0] === 0 &&
        step > 1 &&
        size % step === 0 &&
        values.length === size / step &&
        values.every((value, i) => value === i * step)
        ? step
        : undefined;
}

function pad(value: number): string {
    return String(value).padStart(2, "0");
}

function describeUnit(
    values: readonly number[],
    size: number,
    unit: string
): string {
    if (values.length === size) return `every ${unit}`;
    const step = stepOf(values, size);
    if (step !== undefined) return `every ${step} ${unit}s`;
    return `at ${unit}${values.length > 1 ? "s" : ""} ${describeValues(values)}`;
}

function describeHours(hours: readonly number[]): string {
    const step = stepOf(hours, 24);
    if (step !== undefined) return `every ${step} hours`;
    const first = hours[0]!;
    if (hours.length > 1 && hours.at(-1)! - first === hours.length - 1) {
        return `from ${pad(first)}:00 through ${pad(hours.at(-1)!)}:59`;
    }
    return `during the ${joinList(hours.map((h) => `${pad(h)}:00`))} hour${hours.length > 1 ? "s" : ""}`;
}

// "At 09:00 and 17:00" when the schedule has few distinct times.
function listedTimes(cron: CronExpression): string | undefined {
    const { hours, minutes, seconds } = cron;
    if (
        seconds.length !== 1 ||
        hours.length * minutes.length > MAX_LISTED_TIMES
    ) {
        return undefined;
    }
    const suffix = seconds[0] === 0 ? "" : `:${pad(seconds[0]!)}`;
    return `At ${joinList(
        hours.flatMap((h) => minutes.map((m) => `${pad(h)}:${pad(m)}${suffix}`))
    )}`;
}

function capitalize(text: string): string {
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function describeTime(cron: CronExpression): string {
    const listed = listedTimes(cron);
    if (listed !== undefined) return listed;
    const { hours, minutes, seconds } = cron;
    const onTheMinute = seconds.length === 1 && seconds[0] === 0;
    const allHours = hours.length === 24;
    if (onTheMinute && minutes.length === 1 && minutes[0] === 0) {
        const step = stepOf(hours, 24);
        if (allHours) return "Every hour";
        if (step !== undefined) return `Every ${step} hours`;
        if (hours.at(-1)! - hours[0]! === hours.length - 1) {
            return `Every hour from ${pad(hours[0]!)}:00 through ${pad(hours.at(-1)!)}:00`;
        }
    }
    const parts: string[] = [];
    if (!onTheMinute) parts.push(describeUnit(seconds, 60, "second"));
    // "every second" already says "every minute".
    if (onTheMinute || minutes.length !== 60) {
        parts.push(describeUnit(minutes, 60, "minute"));
    }
    if (!allHours) parts.push(describeHours(hours));
    else if (minutes.length !== 60 && stepOf(minutes, 60) === undefined) {
        parts.push("past every hour");
    }
    return capitalize(parts.join(", ").replace(", past", " past"));
}

function describeMonthDays(cron: CronExpression): string | undefined {
    const days = cron.daysOfMonth;
    if (days.length === 31) return undefined;
    const last = cron.lastDayOfMonth ? "the last day" : undefined;
    const numbered =
        days.length === 0
            ? undefined
            : `day${days.length > 1 ? "s" : ""} ${describeValues(days)}`;
    return `on ${joinList([numbered, last].filter((p) => p !== undefined))} of the month`;
}

function describeNth({ weekday, nth }: CronNthWeekday): string {
    return `the ${nth === -1 ? "last" : ORDINALS[nth - 1]!} ${WEEKDAYS[weekday]!}`;
}

function describeWeekdays(cron: CronExpression): string | undefined {
    const days = cron.daysOfWeek;
    if (days.length === 7) return undefined;
    const nth = (cron.nthDaysOfWeek ?? []).map(describeNth);
    const name = (day: number): string => WEEKDAYS[day % 7]!;
    // Monday-first order keeps "Friday through Sunday" together.
    const ordered = days.map((d) => d || 7).sort((a, b) => a - b);
    const named = days.length > 0 ? describeValues(ordered, name) : undefined;
    if (nth.length === 0) {
        return named!.includes(" through ") ? named : `on ${named!}`;
    }
    const all = joinList([named, ...nth].filter((part) => part !== undefined));
    return `on ${all} of the month`;
}

// Cron requires both day fields when either starts with "*", otherwise either.
function describeDays(
    cron: CronExpression,
    { domWildcard, dowWildcard }: CronInternal
): string | undefined {
    const month = describeMonthDays(cron);
    const week = describeWeekdays(cron);
    const either = !domWildcard && !dowWildcard;
    if (month === undefined || week === undefined) {
        // With "either", an unrestricted field matches every day.
        return either ? undefined : (month ?? week);
    }
    const weekly = week.startsWith("on ") ? week : `on ${week}`;
    return either ? `${month} or ${weekly}` : `${month}, only ${weekly}`;
}

/**
 * Explains a cron schedule in plain English, using a 24-hour clock and leaving
 * out the time zone. The wording may improve in minor releases, so show it to
 * people rather than parsing it.
 *
 * @param cron - A `CronExpression` created by `parseCron`.
 * @returns A sentence without a final period.
 * @throws {TypeError} If `cron` was not created by `parseCron`.
 * @example
 * ```ts
 * import { parseCron } from "stellar-time/cron";
 * import { describeCron } from "stellar-time/cron-description";
 *
 * describeCron(parseCron("0 9 * * MON-FRI")); // "At 09:00, Monday through Friday"
 * describeCron(parseCron("0/15 * * * *")); // "Every 15 minutes"
 * describeCron(parseCron("0 18 L * *")); // "At 18:00, on the last day of the month"
 * ```
 */
export function describeCron(cron: CronExpression): string {
    assertCronExpression(cron);
    const time = describeTime(cron);
    const days = describeDays(cron, cronInternals.get(cron)!);
    const months =
        cron.months.length === 12
            ? undefined
            : `in ${describeValues(cron.months, (m) => MONTHS[m - 1]!)}`;
    const daily =
        days === undefined && listedTimes(cron) !== undefined
            ? "every day"
            : undefined;
    const when = [daily, months].filter((part) => part !== undefined).join(" ");
    return [time, days, when || undefined]
        .filter((part) => part !== undefined)
        .join(", ");
}
