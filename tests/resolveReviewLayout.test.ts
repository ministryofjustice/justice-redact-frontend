import { describe, expect, it } from "vitest";

import { resolveReviewLayout } from "../app/review/resolveReviewLayout";

import type {
    ReviewPageData,
    ReviewPageLayout,
} from "../app/review/types";

function fixture(): ReviewPageData {
    return {
        pageNumber: 1,
        offsetEncoding: "utf16-v1",
        textItems: [
            {
                itemId: "heading",
                text: "Heading",
                renderText: "Heading",
                bbox: null,
            },
            {
                itemId: "body",
                text: "Alice",
                renderText: "Alice",
                bbox: null,
            },
        ],
        tables: [],
        images: [],
        layout: {
            version: 1,
            blocks: [
                {
                    kind: "text",
                    itemId: "heading",
                    role: "heading",
                    headingLevel: 2,
                },
                {
                    kind: "text",
                    itemId: "body",
                    role: "paragraph",
                },
            ],
        },
    };
}

function layout(page: ReviewPageData): ReviewPageLayout {
    if (!page.layout) {
        throw new Error("Fixture layout missing");
    }

    return page.layout;
}

describe("resolveReviewLayout", () => {
    it("retains original canonical object identities", () => {
        const page = fixture();
        const result = resolveReviewLayout(page);

        expect(result[0].kind).toBe("text");

        if (result[0].kind !== "text") {
            throw new Error("Expected text node");
        }

        expect(result[0].item).toBe(page.textItems[0]);
        expect(result[0].headingLevel).toBe(2);
    });

    it("follows canonical layout order rather than array order", () => {
        const page = fixture();

        layout(page).blocks.reverse();

        const result = resolveReviewLayout(page);

        expect(result[0]).toMatchObject({
            kind: "text",
            itemId: "body",
        });
    });

    it("rejects missing canonical references", () => {
        const page = fixture();

        layout(page).blocks.pop();

        expect(() => resolveReviewLayout(page)).toThrow(
            "Incomplete Review layout coverage.",
        );
    });

    it("rejects duplicate references", () => {
        const page = fixture();
        const blocks = layout(page).blocks;

        blocks.push(blocks[0]);

        expect(() => resolveReviewLayout(page)).toThrow();
    });

    it("rejects unknown content references", () => {
        const page = fixture();

        layout(page).blocks[0] = {
            kind: "text",
            itemId: "unknown",
            role: "paragraph",
        };

        expect(() => resolveReviewLayout(page)).toThrow();
    });

    it("rejects unresolved or invalid heading levels", () => {
        const page = fixture();

        layout(page).blocks[0] = {
            kind: "text",
            itemId: "heading",
            role: "heading",
            headingLevel: 0,
        };

        expect(() => resolveReviewLayout(page)).toThrow();
    });

    it("resolves nested semantic groups", () => {
        const page = fixture();

        layout(page).blocks = [{
            kind: "group",
            role: "columns",
            children: [
                {
                    kind: "group",
                    role: "column",
                    children: [layout(page).blocks[0]],
                },
                {
                    kind: "group",
                    role: "column",
                    children: [layout(page).blocks[1]],
                },
            ],
        }];

        const result = resolveReviewLayout(page);

        expect(result).toHaveLength(1);
        expect(result[0]).toMatchObject({
            kind: "group",
            role: "columns",
        });
    });

    it("accepts a genuinely empty canonical page", () => {
        const page = fixture();

        page.textItems = [];
        layout(page).blocks = [];

        expect(resolveReviewLayout(page)).toEqual([]);
    });
});
