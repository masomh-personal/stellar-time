import { eachAvailableSlot } from "stellar-time/availability";
import { createBusinessCalendar } from "stellar-time/business";
import { format } from "stellar-time/format";
import { zonedInterval } from "stellar-time/interval";

// Weekly hours with a lunch break, a half day and a holiday.
const day = [
    { start: "09:00", end: "12:00" },
    { start: "13:00", end: "17:00" },
];
const clinic = createBusinessCalendar({
    holidays: [{ kind: "fixed", month: 12, day: 25 }],
    workingSchedule: {
        timeZone: "America/New_York",
        weekly: { 1: day, 2: day, 3: day, 4: day, 5: day },
        overrides: [
            { date: "2026-12-24", windows: [{ start: "09:00", end: "12:00" }] },
        ],
    },
});

const at = (text: string): Temporal.ZonedDateTime =>
    Temporal.ZonedDateTime.from(`${text}[America/New_York]`);

// Existing appointments.
const busy = [
    zonedInterval(at("2026-12-24T09:45"), at("2026-12-24T10:30")),
    zonedInterval(at("2026-12-28T09:00"), at("2026-12-28T11:00")),
];

const slots = eachAvailableSlot(
    at("2026-12-24T00:00"),
    at("2026-12-28T12:00"),
    {
        calendar: clinic,
        busy,
        duration: { minutes: 30 },
        bufferAfter: { minutes: 10 },
        minimumNotice: { hours: 1 },
        now: at("2026-12-24T08:15"),
    }
);

for (const slot of slots) {
    console.log(
        `${format(slot.start, "ddd D MMM, HH:mm")}–${format(slot.end, "HH:mm")}`
    );
}
