import {
    addBusinessDays,
    addBusinessHours,
    businessHoursBetween,
    createBusinessCalendar,
    isBusinessDay,
} from "stellar-time/business";

const usCalendar = createBusinessCalendar({
    holidays: [
        { kind: "fixed", month: 7, day: 4, observance: "nearestWeekday" },
        { kind: "nthWeekday", month: 9, weekday: 1, nth: 1 }, // Labor Day
    ],
    workingHours: {
        start: Temporal.PlainTime.from("09:00"),
        end: Temporal.PlainTime.from("17:00"),
        timeZone: "America/New_York",
    },
});

const july3 = Temporal.PlainDate.from("2026-07-03"); // Observed Independence Day (Friday)
console.log(`2026-07-03 is business day: ${isBusinessDay(july3, usCalendar)}`);
console.log(
    `Next business day after July 2: ${addBusinessDays(
        Temporal.PlainDate.from("2026-07-02"),
        1,
        usCalendar
    ).toString()}`
);

const ticketOpened = Temporal.ZonedDateTime.from(
    "2026-07-02T15:00:00-04:00[America/New_York]"
);
const slaDue = addBusinessHours(ticketOpened, { hours: 4 }, usCalendar);
console.log(`4-hour SLA due: ${slaDue.toString()}`);
console.log(
    `Elapsed business hours: ${businessHoursBetween(ticketOpened, slaDue, usCalendar).toString()}`
);
