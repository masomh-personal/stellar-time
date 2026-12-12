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
