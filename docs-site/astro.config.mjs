import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";
import starlightTypeDoc, { typeDocSidebarGroup } from "starlight-typedoc";

/**
 * Starlight plugin that keeps the generated TypeDoc API subgroups
 * (Functions, Interfaces, Type Aliases) expanded by default so navigating
 * between API categories never collapses sibling branches or jumps sidebar scroll.
 */
function expandSidebarGroups(items) {
    if (!Array.isArray(items)) return items;
    return items.map((item) => {
        if (!item || typeof item !== "object" || !("items" in item)) {
            return item;
        }
        return {
            ...item,
            collapsed: false,
            items: expandSidebarGroups(item.items).map((child) =>
                child &&
                typeof child === "object" &&
                "autogenerate" in child &&
                child.autogenerate
                    ? {
                          ...child,
                          autogenerate: {
                              ...child.autogenerate,
                              collapsed: false,
                          },
                      }
                    : child
            ),
        };
    });
}

function expandApiSidebarPlugin() {
    return {
        name: "stellar-expand-api-sidebar",
        hooks: {
            "config:setup"({ config, updateConfig }) {
                if (!config.sidebar) return;
                updateConfig({
                    sidebar: expandSidebarGroups(config.sidebar),
                });
            },
        },
    };
}

export default defineConfig({
    site: "https://stellar-time.hamadeh.dev",
    // v1 published the generated API overview at /api/readme/.
    redirects: {
        "/api/readme": "/api/",
    },
    prefetch: {
        prefetchAll: true,
        defaultStrategy: "hover",
    },
    integrations: [
        starlight({
            title: "stellar-time",
            description:
                "The date and time toolkit for Temporal: formatting, parsing, calendars, business time, recurrence and cron.",
            pagination: false,
            favicon: "/favicon.svg",
            head: [
                {
                    tag: "link",
                    attrs: {
                        rel: "icon",
                        type: "image/svg+xml",
                        href: "/favicon.svg?v=2",
                    },
                },
            ],
            customCss: ["./src/styles/custom.css"],
            components: {
                Footer: "./src/components/Footer.astro",
                Head: "./src/components/Head.astro",
                Hero: "./src/components/Hero.astro",
                MarkdownContent: "./src/components/MarkdownContent.astro",
                PageTitle: "./src/components/PageTitle.astro",
                SiteTitle: "./src/components/SiteTitle.astro",
                TableOfContents: "./src/components/TableOfContents.astro",
            },
            social: [
                {
                    icon: "github",
                    label: "GitHub",
                    href: "https://github.com/masomh-personal/stellar-time",
                },
            ],
            plugins: [
                starlightTypeDoc({
                    entryPoints: ["../src/index.ts"],
                    tsconfig: "./tsconfig.typedoc.json",
                    output: "api",
                    sidebar: {
                        label: "API Reference",
                        collapsed: false,
                    },
                    typeDoc: {
                        plugin: ["./scripts/typedoc-throws.mjs"],
                        preservedTypeAnnotationTags: ["@throws"],
                        entryFileName: "index.md",
                        name: "API Reference",
                        excludeInternal: true,
                        excludePrivate: true,
                        readme: "none",
                        parametersFormat: "table",
                        propertyMembersFormat: "table",
                        interfacePropertiesFormat: "table",
                        typeDeclarationFormat: "table",
                    },
                }),
                expandApiSidebarPlugin(),
            ],
            sidebar: [
                {
                    label: "Guides",
                    items: [
                        {
                            label: "Getting Started",
                            slug: "guides/getting-started",
                        },
                        {
                            label: "Compatibility & Polyfill Setup",
                            slug: "guides/compatibility-and-setup",
                        },
                        {
                            label: "Migrating from v1",
                            slug: "guides/migrating-to-v2",
                        },
                        {
                            label: "Choosing a Module",
                            slug: "guides/choosing-a-module",
                        },
                        {
                            label: "Temporal Cookbook",
                            slug: "guides/temporal-cookbook",
                        },
                        {
                            label: "Design Contract",
                            slug: "guides/design-contract",
                        },
                        {
                            label: "Engineering & Testing",
                            slug: "guides/engineering-and-testing",
                        },
                        {
                            label: "Benchmarks",
                            slug: "guides/benchmarks",
                        },
                    ],
                },
                {
                    label: "Coming from another library",
                    items: [
                        {
                            label: "date-fns",
                            slug: "guides/migrating-from-date-fns",
                        },
                        {
                            label: "Moment",
                            slug: "guides/migrating-from-moment",
                        },
                        {
                            label: "Luxon",
                            slug: "guides/migrating-from-luxon",
                        },
                        {
                            label: "Day.js",
                            slug: "guides/migrating-from-dayjs",
                        },
                        {
                            label: "rrule",
                            slug: "guides/migrating-from-rrule",
                        },
                    ],
                },
                {
                    label: "Examples",
                    items: [
                        {
                            label: "Core & Interop",
                            items: [
                                { label: "probe", slug: "examples/probe" },
                                { label: "compare", slug: "examples/compare" },
                                { label: "interop", slug: "examples/interop" },
                            ],
                        },
                        {
                            label: "Formatting & Parsing",
                            items: [
                                { label: "format", slug: "examples/format" },
                                { label: "parse", slug: "examples/parse" },
                                {
                                    label: "relative",
                                    slug: "examples/relative",
                                },
                            ],
                        },
                        {
                            label: "Calendars & Time Zones",
                            items: [
                                {
                                    label: "calendar",
                                    slug: "examples/calendar",
                                },
                                {
                                    label: "timezone",
                                    slug: "examples/timezone",
                                },
                            ],
                        },
                        {
                            label: "Scheduling & Recurrence",
                            items: [
                                {
                                    label: "interval",
                                    slug: "examples/interval",
                                },
                                {
                                    label: "business",
                                    slug: "examples/business",
                                },
                                {
                                    label: "recurrence",
                                    slug: "examples/recurrence",
                                },
                                {
                                    label: "cron",
                                    slug: "examples/cron",
                                },
                                {
                                    label: "availability",
                                    slug: "examples/availability",
                                },
                                {
                                    label: "cron-description",
                                    slug: "examples/cron-description",
                                },
                                {
                                    label: "recurrence-description",
                                    slug: "examples/recurrence-description",
                                },
                                {
                                    label: "holidays",
                                    slug: "examples/holidays",
                                },
                            ],
                        },
                    ],
                },
                { label: "API Overview", slug: "api" },
                { label: "Changelog", slug: "changelog" },
                typeDocSidebarGroup,
            ],
        }),
    ],
});
