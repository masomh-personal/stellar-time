import { format, formatIsoWeekDate, formatRange } from "stellar-time/format";

const launch = Temporal.ZonedDateTime.from(
    "2026-06-15T14:05:09.042-04:00[America/New_York]"
);

console.log(format(launch, "dddd, MMMM D, YYYY [at] hh:mm A zzz"));
console.log(format(launch, "YYYY-MM-DD HH:mm:ss.SSS Z"));
console.log(
    format(launch.toInstant(), "YYYY-MM-DD HH:mm zzz", {
        timeZone: "Asia/Tokyo",
        locale: "en-US",
    })
);
console.log(
    format(launch.toPlainDate(), "dddd, D MMMM YYYY", { locale: "fr-FR" })
);

// Fractional seconds at micro/nanosecond precision (truncated, never rounded).
const precise = Temporal.PlainTime.from("14:05:09.123456789");
console.log(format(precise, "HH:mm:ss.SSSSSS"));
console.log(format(precise, "HH:mm:ss.SSSSSSSSS"));
// ISO 8601 week dates: the week year can differ from the calendar year.
console.log(formatIsoWeekDate(Temporal.PlainDate.from("2027-01-01")));
console.log(format(Temporal.PlainYearMonth.from("2026-06"), "MMMM YYYY"));

// A range shares what both ends have in common.
console.log(
    formatRange(
        Temporal.PlainDate.from("2026-06-15"),
        Temporal.PlainDate.from("2026-06-18"),
        { dateStyle: "long" }
    )
);
