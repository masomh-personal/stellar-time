const H2_SPLIT_RE = /(?=<div class="sl-heading-wrapper level-h2">)/g;
const H3_SPLIT_RE = /(?=<div class="sl-heading-wrapper level-h3">)/g;
const DEFINED_IN_RE = /<p>Defined in:\s*(<a [^>]+>[^<]+<\/a>)<\/p>/i;
const GET_SIG_RE =
    /<div class="sl-heading-wrapper level-h4"><h4[^>]*>Get Signature<\/h4>[\s\S]*?<\/div>\s*/gi;

const SECTION_ACCENTS = {
    constructors: "emerald",
    accessors: "violet",
    methods: "sky",
    properties: "amber",
};

const EXTERNAL_ARROW = `<svg width="11" height="11" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.5 11.5L11.5 4.5M11.5 4.5H6M11.5 4.5V10" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/**
 * Formats a TypeDoc "Defined in: <a>file:line</a>" link as a quiet source chip.
 * @param {string} anchorHtml
 */
function buildSourceChip(anchorHtml) {
    return anchorHtml.replace(
        /<a\s+([^>]+)>([^<]+)<\/a>/i,
        `<a $1 target="_blank" rel="noopener noreferrer" class="stellar-api-source"><span>$2</span>${EXTERNAL_ARROW}</a>`
    );
}

/**
 * Compacts TypeDoc's sprawling Type Parameters section into a solid-surface row list.
 * @param {string} sectionHtml
 */
function enhanceTypeParamsSection(sectionHtml) {
    const chunks = sectionHtml.split(H3_SPLIT_RE);
    if (chunks.length < 2) return sectionHtml;

    const headingChunk = chunks[0];
    const rows = [];

    for (let i = 1; i < chunks.length; i++) {
        const chunk = chunks[i];
        const h3Match =
            /<div class="sl-heading-wrapper level-h3"><h3 id="([^"]+)">([^<]+)<\/h3>[\s\S]*?<\/div>\s*/i.exec(
                chunk
            );
        if (!h3Match) continue;

        const [, id, name] = h3Match;
        let rest = chunk.slice(h3Match[0].length).trim();

        // TypeDoc emits `<p><code dir="auto">T</code></p>` or `<p><code dir="auto">T</code> <em>extends</em> ...</p>`
        let constraintHtml = "";
        const firstP = /^<p>([\s\S]*?)<\/p>\s*/i.exec(rest);
        if (firstP) {
            const inner = firstP[1].trim();
            const plainSelf = inner
                .replace(/<code[^>]*>/gi, "")
                .replace(/<\/code>/gi, "")
                .trim();
            if (plainSelf === name.trim()) {
                rest = rest.slice(firstP[0].length).trim();
            } else if (plainSelf.startsWith(name.trim())) {
                // Keep constraint (e.g. `T extends Comparable`) cleanly beside the pill
                constraintHtml = `<span class="stellar-typeparam-constraint">${inner}</span>`;
                rest = rest.slice(firstP[0].length).trim();
            }
        }

        const descHtml = rest
            .replace(/^<p>/i, "")
            .replace(/<\/p>$/i, "")
            .trim();

        rows.push(
            `<div id="${id}" class="stellar-typeparam-row">` +
                `<div class="stellar-typeparam-key">` +
                `<span class="stellar-typeparam-pill">${name}</span>` +
                constraintHtml +
                `</div>` +
                `<div class="stellar-typeparam-desc">${descHtml}</div>` +
                `</div>`
        );
    }

    if (rows.length === 0) return sectionHtml;
    return `${headingChunk}<div class="stellar-typeparam-list not-content">${rows.join("")}</div>`;
}

/**
 * Wraps each `<h3>` member under Constructors / Accessors / Methods / Properties
 * in a solid-surface member card with its source link moved into the card header.
 * @param {string} sectionHtml
 * @param {"sky" | "emerald" | "violet" | "amber"} accent
 */
function enhanceMembersSection(sectionHtml, accent) {
    const chunks = sectionHtml.split(H3_SPLIT_RE);
    if (chunks.length < 2) return sectionHtml;

    const headingChunk = chunks[0];
    const cards = [];

    for (let i = 1; i < chunks.length; i++) {
        let chunk = chunks[i].replace(/<hr\s*\/?>\s*$/i, "").trim();
        const h3Match =
            /<div class="sl-heading-wrapper level-h3">[\s\S]*?<\/div>\s*/i.exec(
                chunk
            );
        if (!h3Match) {
            cards.push(chunk);
            continue;
        }

        const h3Wrapper = h3Match[0];
        let body = chunk.slice(h3Wrapper.length).trim();

        // Remove redundant `Get Signature` h4 wrapper inside accessors and
        // promote child h5 headings (e.g. `Returns`) to h4 so heading levels
        // stay sequential (h3 -> h4) for accessibility.
        if (GET_SIG_RE.test(body)) {
            body = body
                .replace(GET_SIG_RE, "")
                .replace(/\blevel-h5\b/g, "level-h4")
                .replace(/<(\/?)h5(\b[^>]*)>/gi, "<$1h4$2>");
        }

        // Extract `Defined in: <a ...>file:line</a>` and promote to card header
        let sourceChip = "";
        const defMatch = DEFINED_IN_RE.exec(body);
        if (defMatch) {
            sourceChip = buildSourceChip(defMatch[1]);
            body = body.replace(DEFINED_IN_RE, "").trim();
        }

        cards.push(
            `<section class="stellar-api-member stellar-accent--${accent}">` +
                `<header class="stellar-api-member-header">` +
                `<div class="stellar-api-member-heading">${h3Wrapper}</div>` +
                (sourceChip
                    ? `<div class="stellar-api-member-source not-content">${sourceChip}</div>`
                    : "") +
                `</header>` +
                `<div class="stellar-api-member-body">${body}</div>` +
                `</section>`
        );
    }

    return `${headingChunk}${cards.join("")}`;
}

/**
 * Enhances generated TypeDoc API HTML with compact Type Parameters,
 * solid member cards, and clean source chips.
 * @param {string} html
 * @returns {string}
 */
export function enhanceApiHtml(html) {
    const sections = html.split(H2_SPLIT_RE);

    // Polish top-of-page `Defined in: ...` line in intro chunk
    if (sections.length > 0) {
        sections[0] = sections[0].replace(DEFINED_IN_RE, (_, anchor) => {
            return `<div class="stellar-api-top-source not-content"><span class="stellar-api-source-label">Source</span>${buildSourceChip(anchor)}</div>`;
        });
    }

    for (let i = 1; i < sections.length; i++) {
        const sec = sections[i];
        const h2IdMatch =
            /<div class="sl-heading-wrapper level-h2"><h2 id="([^"]+)">/i.exec(
                sec
            );
        if (!h2IdMatch) continue;
        const h2Id = h2IdMatch[1].toLowerCase();

        if (h2Id === "type-parameters") {
            sections[i] = enhanceTypeParamsSection(sec);
        } else if (h2Id in SECTION_ACCENTS) {
            sections[i] = enhanceMembersSection(
                sec,
                SECTION_ACCENTS[
                    /** @type {keyof typeof SECTION_ACCENTS} */ (h2Id)
                ]
            );
        }
    }

    return sections
        .join("")
        .replace(
            /<table\b[\s\S]*?<\/table>/gi,
            (tableHtml) =>
                `<div class="stellar-api-table-wrap">${tableHtml}</div>`
        );
}
