import { describe, expect, it } from "bun:test";
import { format } from "../src/format.js";
import { parsePlainDate, parsePlainDateTime } from "../src/parse.js";

const LOCALES = [
    "en-US",
    "da-DK",
    "nl-NL",
    "de-DE",
    "fr-FR",
    "pl-PL",
    "ru-RU",
    "el-GR",
    "tr-TR",
    "az-AZ",
    "lt-LT",
    "ja-JP",
];

describe("Basics", () => {
    it.each(LOCALES)(
        "reads every long and short month name of %s back, in any case and normalization",
        (locale) => {
            for (const pattern of ["D MMMM YYYY", "D MMM YYYY"]) {
                for (let month = 1; month <= 12; month++) {
                    const date = Temporal.PlainDate.from({
                        year: 2026,
                        month,
                        day: 15,
                    });
                    const text = format(date, pattern, { locale });
                    const inputs = [
                        text,
                        text.toLocaleLowerCase(locale),
                        text.toLocaleUpperCase(locale),
                        text.normalize("NFD"),
                    ];
                    for (const input of inputs) {
                        const expected = date.toString();
                        const parsed = parsePlainDate(input, pattern, {
                            locale,
                        });
                        const result = parsed.toString();
                        expect(result, `${pattern}: ${input}`).toBe(expected);
                    }
                }
            }
        }
    );

    it.each([
        ["15 Auguſt 2026", "2026-08-15"],
        ["15 Aprıl 2026", "2026-04-15"],
        ["15 Auguﬆ 2026", "2026-08-15"],
        ["15 aUgUsT 2026", "2026-08-15"],
    ])("folds %s to an English month", (input, expected) => {
        const parsed = parsePlainDate(input, "D MMMM YYYY");
        const result = parsed.toString();
        expect(result).toBe(expected);
    });
});

describe("Edge Cases", () => {
    it("keeps the Turkish dotted and dotless I apart", () => {
        const options = { locale: "tr-TR" };
        const expected = "2026-04-15";
        const parsed = parsePlainDate("15 NİSAN 2026", "D MMMM YYYY", options);
        const result = parsed.toString();
        const dotless = () =>
            parsePlainDate("15 NISAN 2026", "D MMMM YYYY", options);
        expect(result).toBe(expected);
        expect(dotless).toThrow(RangeError);
    });

    it.each([
        ["en-US", "15 DE March 2026"],
        ["en-US", "15 de Marchh 2026"],
        ["en-US", "15 de  2026"],
        ["fr-FR", "15 DE mars 2026"],
    ])(
        "rejects a %s input %s with the pattern in the message",
        (locale, input) => {
            const pattern = "D [de] MMMM YYYY";
            const expected = new RangeError(
                `Input "${input}" does not match pattern "${pattern}".`
            );
            const parse = () => parsePlainDate(input, pattern, { locale });
            expect(parse).toThrow(expected);
        }
    );

    it("matches the period of a short name literally", () => {
        const options = { locale: "da-DK" };
        const expected = "2026-01-15";
        const parsed = parsePlainDate("15 JAN. 2026", "D MMM YYYY", options);
        const result = parsed.toString();
        const wildcard = () =>
            parsePlainDate("15 janx 2026", "D MMM YYYY", options);
        expect(result).toBe(expected);
        expect(wildcard).toThrow(RangeError);
    });

    it("gives back a shorter name when a literal needs the rest", () => {
        const expected = "2026-06-15";
        const parsed = parsePlainDate("June 15 2026", "MMM[e] D YYYY");
        const result = parsed.toString();
        expect(result).toBe(expected);
    });

    it.each([
        ["en-US", "September"],
        ["fr-FR", "septembre"],
    ])("reads escaped month tokens as literal text in %s", (locale, name) => {
        const pattern = "YY DD MMMM [MMMM] [MMM]";
        const options = { locale };
        const expected = "2026-09-15";
        const parsed = parsePlainDate(
            `26 15 ${name} MMMM MMM`,
            pattern,
            options
        );
        const result = parsed.toString();
        const names = () =>
            parsePlainDate(`26 15 ${name} ${name} ${name}`, pattern, options);
        expect(result).toBe(expected);
        expect(names).toThrow(RangeError);
    });

    it("accepts an input as long as the pattern allows", () => {
        const input = "-0001-12-31T23:59:59.123456789";
        const expected = "-000001-12-31T23:59:59.123456789";
        const parsed = parsePlainDateTime(
            input,
            "YYYY-MM-DD[T]HH:mm:ss.SSSSSSSSS"
        );
        const result = parsed.toString();
        expect(result).toBe(expected);
    });
});
