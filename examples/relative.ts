import {
    formatCalendarRelative,
    formatDuration,
    formatRelative,
} from "stellar-time/relative";

const now = Temporal.Instant.from("2026-06-15T16:00:00Z");

const deployAt = Temporal.Instant.from("2026-06-15T15:42:00Z");
const nextBackup = Temporal.Instant.from("2026-06-15T19:00:00Z");
const tomorrow = Temporal.PlainDate.from("2026-06-16");

console.log(`Deploy: ${formatRelative(deployAt, { now, locale: "en-US" })}`);
console.log(`Backup: ${formatRelative(nextBackup, { now, locale: "en-US" })}`);
console.log(
    `Reminder: ${formatRelative(tomorrow, {
        now: Temporal.PlainDate.from("2026-06-15"),
        locale: "en-US",
        numeric: "auto",
    })}`
);

const buildTime = Temporal.Duration.from({ minutes: 4, seconds: 18 });
console.log(
    `Build (short): ${formatDuration(buildTime, { locale: "en-US", style: "short" })}`
);
console.log(
    `Build (digital): ${formatDuration(buildTime, { locale: "en-US", style: "digital" })}`
);

// Calendar-aware differences use real month lengths instead of 30-day months.
const billing = Temporal.PlainDate.from("2026-01-31");
console.log(
    `Renewal: ${formatCalendarRelative(Temporal.PlainDate.from("2026-02-28"), {
        now: billing,
        unit: "month",
        locale: "en-US",
    })}`
);

// Calendar days ignore the clock: two hours apart, but on the next date.
const lateShift = Temporal.PlainDateTime.from("2026-06-15T23:00");
console.log(
    `Standup: ${formatCalendarRelative(lateShift.add({ hours: 2 }), {
        now: lateShift,
        unit: "day",
        locale: "en-US",
    })}`
);
