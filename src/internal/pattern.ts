/** Rejects a `[` literal escape that is never closed. */
export function validateBrackets(
    pattern: string,
    kind: "format" | "parse"
): void {
    let inEscape = false;
    for (const ch of pattern) {
        if (ch === "[" && !inEscape) inEscape = true;
        else if (ch === "]" && inEscape) inEscape = false;
    }
    if (inEscape) {
        throw new RangeError(
            `Unclosed escape bracket "[" in ${kind} pattern: "${pattern}".`
        );
    }
}

/** Longest-match token grammar shared by `format` and `parse`. */
export const TOKEN_PATTERN: RegExp =
    /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|dd|DD|D|HH|H|hh|h|mm|m|ss|s|SSSSSSSSS|SSSSSS|SSS|A|a|ZZ|Z|zzz/g;

/** Whether `pattern` uses any of `tokens` outside `[...]` escapes. */
export function hasToken(pattern: string, tokens: readonly string[]): boolean {
    for (const [match] of pattern.matchAll(TOKEN_PATTERN)) {
        if (tokens.includes(match)) return true;
    }
    return false;
}
