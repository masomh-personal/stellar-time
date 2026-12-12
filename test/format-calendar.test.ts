import { expect, test } from "bun:test";
import { format } from "../src/format.js";

test("locale calendar extensions cannot change ISO month names", () => {
    const date = Temporal.PlainDate.from("2026-06-15");
    expect(format(date, "MM MMMM", { locale: "en-US-u-ca-hebrew" })).toBe(
        "06 June"
    );
    expect(format(date, "MMM MMMM", { locale: "fr-FR-u-ca-islamic" })).toBe(
        format(date, "MMM MMMM", { locale: "fr-FR" })
    );
});

test("explicit zone changes the local day without replacing its calendar", () => {
    const value = Temporal.ZonedDateTime.from(
        "2026-06-15T23:30[UTC]"
    ).withCalendar("hebrew");
    expect(
        format(value, "dddd MMMM D", {
            locale: "en-US-u-ca-gregory",
            timeZone: "Asia/Tokyo",
        })
    ).toBe("Tuesday Tamuz 1");
});

test("format options reject null and read zone once", () => {
    const instant = Temporal.Instant.from("2026-06-15T23:30Z");
    expect(() =>
        format(instant, "MM", { locale: null as never, timeZone: "UTC" })
    ).toThrow(TypeError);
    expect(() => format(instant, "MM", { timeZone: null as never })).toThrow(
        TypeError
    );
    let reads = 0;
    expect(
        format(instant, "DD", {
            get timeZone() {
                return ++reads === 1 ? "UTC" : "Asia/Tokyo";
            },
        })
    ).toBe("15");
});

for (const TZ of ["UTC", "Pacific/Apia", "America/Los_Angeles"]) {
    test(`plain calendar names on Apia's skipped Friday under TZ=${TZ}`, () => {
        const child = Bun.spawnSync({
            cmd: [
                "node",
                "--input-type=module",
                "-e",
                `
                import { registerHooks } from "node:module";
                import * as polyfill from "temporal-polyfill/full/implementation";
                // Resolve source ESM imports without requiring a prior build.
                registerHooks({ resolve(id, context, next) {
                    return next(id.startsWith(".") ? id.replace(/\\.js$/, ".ts") : id, context);
                } });
                for (const engine of [globalThis, polyfill]) {
                    if (!engine.Temporal) continue;
                    globalThis.Temporal = engine.Temporal;
                    Intl.DateTimeFormat = engine.Intl.DateTimeFormat;
                    const { format } = await import("./src/format.ts?polyfill=" + (engine === polyfill));
                    const date = Temporal.PlainDate.from("2011-12-30").withCalendar("hebrew");
                    for (const value of [date, date.toPlainDateTime()]) {
                        const actual = format(value, "dddd ddd dd MMMM MMM D", { locale: "en-US-u-ca-gregory" });
                        if (actual !== "Friday Fri F Tevet Tevet 4") throw Error(actual);
                    }
                }
            `,
            ],
            env: { ...process.env, TZ },
            cwd: `${import.meta.dir}/..`,
        });
        expect(child.exitCode, child.stderr.toString()).toBe(0);
    });
}
