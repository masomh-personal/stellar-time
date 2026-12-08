// Matches Big-O expressions like O(1), O(1)*, O(log n), O(log n + k), O(α(n)), O(V + E)
const BIGO_REGEX = /(?<![A-Za-z0-9_/])O\((?:[^()]+|\([^()]*\))+\)\*?/g;

const SKIP_TAGS = new Set([
    "pre",
    "code",
    "script",
    "style",
    "svg",
    "kbd",
    "samp",
]);

/**
 * @param {string} expr
 * @returns {"fast" | "log" | "param" | "linear"}
 */
export function classifyBigO(expr) {
    if (/^O\((?:1|α\(n\))\)\*?$/.test(expr)) return "fast";
    if (/^O\(log\b/.test(expr)) return "log";
    if (/^O\((?:m|k)(?:\s*\/\s*\d+)?\)\*?$/.test(expr)) return "param";
    return "linear";
}

/**
 * Splits a plain string into text and Big-O tokens for Astro templates.
 * @param {string} text
 * @returns {Array<{ value: string; tier?: "fast" | "log" | "param" | "linear" }>}
 */
export function splitBigO(text) {
    if (!text.includes("O(")) return [{ value: text }];

    /** @type {Array<{ value: string; tier?: "fast" | "log" | "param" | "linear" }>} */
    const parts = [];
    let lastIndex = 0;

    BIGO_REGEX.lastIndex = 0;
    let match;
    while ((match = BIGO_REGEX.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parts.push({ value: text.slice(lastIndex, match.index) });
        }
        const expr = match[0];
        parts.push({ value: expr, tier: classifyBigO(expr) });
        lastIndex = match.index + expr.length;
    }

    if (lastIndex === 0) return [{ value: text }];
    if (lastIndex < text.length) {
        parts.push({ value: text.slice(lastIndex) });
    }
    return parts;
}

/**
 * Wraps inline Big-O expressions in rendered HTML text nodes while skipping
 * code blocks, inline code, scripts, styles, SVGs, and already-styled badges.
 * @param {string} html
 * @returns {string}
 */
export function highlightBigOHtml(html) {
    if (!html.includes("O(")) return html;

    const parts = html.split(
        /(<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->|<(?:[^>"']|"[^"]*"|'[^']*')*>)/gi
    );
    /** @type {string[]} */
    const skipStack = [];

    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        if (!part) continue;

        if (part.startsWith("<")) {
            if (part.startsWith("<!--") || /^<(?:script|style)\b/i.test(part)) {
                continue;
            }
            if (part.startsWith("</")) {
                const closeMatch = /^<\/([a-zA-Z0-9-]+)/.exec(part);
                if (
                    closeMatch &&
                    skipStack.length > 0 &&
                    skipStack[skipStack.length - 1] ===
                        closeMatch[1].toLowerCase()
                ) {
                    skipStack.pop();
                }
            } else if (!part.endsWith("/>") && !part.startsWith("<!")) {
                const openMatch = /^<([a-zA-Z0-9-]+)/.exec(part);
                if (openMatch) {
                    const tag = openMatch[1].toLowerCase();
                    if (
                        SKIP_TAGS.has(tag) ||
                        /\bstellar-(?:bigo|cx-badge)\b/.test(part) ||
                        (skipStack.length > 0 &&
                            skipStack[skipStack.length - 1] === tag)
                    ) {
                        skipStack.push(tag);
                    }
                }
            }
            continue;
        }

        if (skipStack.length === 0 && part.includes("O(")) {
            parts[i] = part.replace(BIGO_REGEX, (expr) => {
                const tier = classifyBigO(expr);
                return `<span class="stellar-bigo stellar-bigo--${tier}">${expr}</span>`;
            });
        }
    }

    return parts.join("");
}
