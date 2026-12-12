// Sample ICU independently of Temporal's wall-time and transition resolution.
export function offsetReader(zone: string): (ms: number) => number {
    const format = new Intl.DateTimeFormat("en-US", {
        timeZone: zone,
        timeZoneName: "longOffset",
    });
    return (ms) => {
        const name = format
            .formatToParts(ms)
            .find((p) => p.type === "timeZoneName")?.value;
        if (name === "GMT") return 0;
        const match = /^GMT([+-])(\d\d):(\d\d)(?::(\d\d))?$/.exec(name ?? "");
        if (!match) throw new Error(`Unknown offset ${name} for ${zone}`);
        return (
            (match[1] === "+" ? 1000 : -1000) *
            (Number(match[2]) * 3600 +
                Number(match[3]) * 60 +
                Number(match[4] ?? 0))
        );
    };
}

export function* changes(
    zone: string,
    firstYear: number,
    lastYear: number
): Generator<{
    at: number;
    before: number;
    after: number;
}> {
    const offset = offsetReader(zone);
    const stride = 86400000;
    let left = Date.UTC(firstYear, 0, 1);
    let before = offset(left);
    for (
        let right = left + stride;
        right <= Date.UTC(lastYear + 1, 0, 1);
        right += stride
    ) {
        const after = offset(right);
        if (after !== before) {
            let high = right;
            while (high - left > 1) {
                const mid = Math.floor((high + left) / 2);
                if (offset(mid) === before) left = mid;
                else high = mid;
            }
            yield { at: high, before, after };
        }
        left = right;
        before = after;
    }
}
