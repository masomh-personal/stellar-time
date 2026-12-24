// TypeDoc runs on TypeScript 5.9, whose lib lacks these two `Intl` APIs.
// Delete this file once the docs site moves to a compiler that declares them.
declare namespace Intl {
    class DurationFormat {
        constructor(
            locales?: string,
            options?: {
                style?: "long" | "short" | "narrow" | "digital";
                secondsDisplay?: "always" | "auto";
            }
        );
        format(duration: object): string;
    }

    interface Locale {
        getWeekInfo?(): unknown;
    }
}
