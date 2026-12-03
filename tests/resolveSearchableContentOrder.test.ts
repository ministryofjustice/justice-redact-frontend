import { describe, expect, it } from "vitest";

import {
    resolveSearchableContentOrder,
} from "../app/review/resolveSearchableContentOrder";

import type { ReviewPageData } from "../app/review/types";

function fixture(): ReviewPageData {
    return {
        pageNumber: 1,
        textItems: [
            {
                itemId: "last",
                text: "Last",
                renderText: "Last",
                bbox: null,
            },
            {
                itemId: "first",
                text: "First",
                renderText: "First",
                bbox: null,
            },
        ],
        tables: [{
            tableId: "table",
            bbox: null,
            rows: [],
        }],
        images: [],
        searchOrder: [
            { kind: "text", itemId: "first" },
            { kind: "table", tableId: "table" },
            { kind: "text", itemId: "last" },
        ],
    };
}

describe("resolveSearchableContentOrder", () => {
    it("preserves text and table interleaving", () => {
        const page = fixture();

        expect(resolveSearchableContentOrder(page)).toEqual([
            { kind: "text", item: page.textItems[1] },
            { kind: "table", table: page.tables[0] },
            { kind: "text", item: page.textItems[0] },
        ]);
    });

    it("rejects incomplete ordering", () => {
        const page = fixture();

        page.searchOrder?.pop();

        expect(() => resolveSearchableContentOrder(page)).toThrow();
    });

    it("rejects duplicate references", () => {
        const page = fixture();

        page.searchOrder?.push({
            kind: "text",
            itemId: "first",
        });

        expect(() => resolveSearchableContentOrder(page)).toThrow();
    });

    it("preserves explicit legacy compatibility", () => {
        const page = fixture();

        delete page.searchOrder;

        expect(resolveSearchableContentOrder(page)).toBeNull();
    });

    it("projects full semantic layout when compact order is absent", () => {
        const page = fixture();

        delete page.searchOrder;

        page.layout = {
            version: 1,
            blocks: [
                { kind: "text", itemId: "first", role: "paragraph" },
                { kind: "table", tableId: "table" },
                { kind: "text", itemId: "last", role: "paragraph" },
            ],
        };

        expect(resolveSearchableContentOrder(page)).toEqual([
            { kind: "text", item: page.textItems[1] },
            { kind: "table", table: page.tables[0] },
            { kind: "text", item: page.textItems[0] },
        ]);
    });
});
