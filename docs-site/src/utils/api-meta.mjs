/**
 * Metadata for stellar-time modules used to render cohesive header chips,
 * cookbook links, and API links across example and generated API pages.
 * @type {Record<string, { category: string; accent: "sky" | "emerald" | "violet" | "amber"; subpath: string; apiHref: string; cookbookHref: string }>}
 */
export const MODULE_META = {
    probe: {
        category: "Core & Interop",
        accent: "sky",
        subpath: "stellar-time/probe",
        apiHref: "/api/functions/hastemporalsupport/",
        cookbookHref: "/guides/temporal-cookbook/#runtime-probing-and-interop",
    },
    compare: {
        category: "Core & Interop",
        accent: "sky",
        subpath: "stellar-time/compare",
        apiHref: "/api/functions/comparetemporal/",
        cookbookHref: "/guides/temporal-cookbook/#comparisons-and-clamping",
    },
    interop: {
        category: "Core & Interop",
        accent: "sky",
        subpath: "stellar-time/interop",
        apiHref: "/api/functions/fromdate/",
        cookbookHref: "/guides/temporal-cookbook/#runtime-probing-and-interop",
    },
    format: {
        category: "Formatting & Parsing",
        accent: "emerald",
        subpath: "stellar-time/format",
        apiHref: "/api/functions/format/",
        cookbookHref: "/guides/temporal-cookbook/#formatting-and-parsing",
    },
    parse: {
        category: "Formatting & Parsing",
        accent: "emerald",
        subpath: "stellar-time/parse",
        apiHref: "/api/functions/parseplaindate/",
        cookbookHref: "/guides/temporal-cookbook/#formatting-and-parsing",
    },
    relative: {
        category: "Formatting & Parsing",
        accent: "emerald",
        subpath: "stellar-time/relative",
        apiHref: "/api/functions/formatrelative/",
        cookbookHref: "/guides/temporal-cookbook/#relative-time-and-durations",
    },
    calendar: {
        category: "Calendars & Time Zones",
        accent: "violet",
        subpath: "stellar-time/calendar",
        apiHref: "/api/functions/monthgrid/",
        cookbookHref: "/guides/temporal-cookbook/#calendar-grids-and-dst-zones",
    },
    timezone: {
        category: "Calendars & Time Zones",
        accent: "violet",
        subpath: "stellar-time/timezone",
        apiHref: "/api/functions/intimezone/",
        cookbookHref: "/guides/temporal-cookbook/#calendar-grids-and-dst-zones",
    },
    interval: {
        category: "Scheduling & Recurrence",
        accent: "amber",
        subpath: "stellar-time/interval",
        apiHref: "/api/functions/daterange/",
        cookbookHref:
            "/guides/temporal-cookbook/#intervals-slas-and-recurrence",
    },
    business: {
        category: "Scheduling & Recurrence",
        accent: "amber",
        subpath: "stellar-time/business",
        apiHref: "/api/functions/createbusinesscalendar/",
        cookbookHref:
            "/guides/temporal-cookbook/#intervals-slas-and-recurrence",
    },
    recurrence: {
        category: "Scheduling & Recurrence",
        accent: "amber",
        subpath: "stellar-time/recurrence",
        apiHref: "/api/functions/createrecurrencerule/",
        cookbookHref:
            "/guides/temporal-cookbook/#intervals-slas-and-recurrence",
    },
    availability: {
        category: "Scheduling & Recurrence",
        accent: "amber",
        subpath: "stellar-time/availability",
        apiHref: "/api/functions/eachavailableslot/",
        cookbookHref:
            "/guides/temporal-cookbook/#intervals-slas-and-recurrence",
    },
    "cron-description": {
        category: "Scheduling & Recurrence",
        accent: "amber",
        subpath: "stellar-time/cron-description",
        apiHref: "/api/functions/describecron/",
        cookbookHref:
            "/guides/temporal-cookbook/#intervals-slas-and-recurrence",
    },
    cron: {
        category: "Scheduling & Recurrence",
        accent: "amber",
        subpath: "stellar-time/cron",
        apiHref: "/api/functions/parsecron/",
        cookbookHref:
            "/guides/temporal-cookbook/#intervals-slas-and-recurrence",
    },
};

/**
 * @param {string} routeId
 * @returns {{ category: string; accent: "sky" | "emerald" | "violet" | "amber"; subpath: string; links: Array<{ label: string; href: string }> } | null}
 */
export function getApiMeta(routeId) {
    const normalized = routeId.replace(/\/$/, "").toLowerCase();
    if (normalized.startsWith("examples/")) {
        const slug = normalized.slice("examples/".length);
        const mod = MODULE_META[/** @type {keyof typeof MODULE_META} */ (slug)];
        if (!mod) return null;
        return {
            category: mod.category,
            accent: mod.accent,
            subpath: mod.subpath,
            links: [
                { label: "API Reference", href: mod.apiHref },
                { label: "Cookbook Recipe", href: mod.cookbookHref },
            ],
        };
    }
    return null;
}
