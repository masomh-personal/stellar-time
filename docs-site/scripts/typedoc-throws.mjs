import { PageEvent, ReflectionKind } from "typedoc";

// Keep TypeDoc's rendered Markdown, including inline links and code spans.
export function load(app) {
    app.renderer.on(PageEvent.END, (page) => {
        if (page.model.kind !== ReflectionKind.Function) return;
        const tags = page.model.signatures.flatMap(
            (signature) => signature.comment?.getTags("@throws") ?? []
        );
        if (!tags.length) return;

        const items = new Set();
        let index = 0;
        const sections = page.contents.split(/(?=^#{2,3} )/m);
        const body = sections.filter((section) => {
            const heading = section.match(/^#{2,3} Throws\n/);
            if (!heading) return true;
            const type = tags[index++]?.typeAnnotation?.slice(1, -1);
            if (!type) throw new Error(`Missing @throws type in ${page.url}`);
            items.add(
                `- \`${type}\` — ${section.slice(heading[0].length).trim()}`
            );
            return false;
        });
        if (index !== tags.length)
            throw new Error(`Missing @throws in ${page.url}`);

        // Overloads share a page, so the section belongs outside any one signature.
        page.contents = `${body.join("").trimEnd()}\n\n## Throws\n\n${[...items].join("\n")}\n`;
    });
}
