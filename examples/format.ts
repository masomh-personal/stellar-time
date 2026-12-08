import { format } from "stellar-time/format";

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
