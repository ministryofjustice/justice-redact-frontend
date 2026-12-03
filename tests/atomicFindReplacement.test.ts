import { describe, expect, it } from "vitest";

import {
    prepareFindRedactionReplacements,
    applyFindRedactionReplacements,
} from "../features/documents/review/findRedactionOperations";

import {
    findInDocument,
} from "../app/review/findInDocument";

import type {
    ManualDecision,
    ReviewPageData,
} from "../app/review/types";


const DOCUMENT_ID = "document_1";

function createIds() {
    let sequence = 0;

    return () => `generated_${++sequence}`;
}

function makePage(
    text: string,
    pageNumber = 1,
): ReviewPageData {
    return {
        pageNumber,
        pageId: `page_${pageNumber}`,
        offsetEncoding: "utf16-v1",
        textItems: [
            {
                itemId: `item_${pageNumber}`,
                text,
                renderText: text,
                bbox: null,
            },
        ],
        tables: [],
        images: [],
    };
}

function existingSelections(): ManualDecision[] {
    return [
        {
            id: "existing_text",
            documentId: DOCUMENT_ID,
            kind: "text",
            pageNumber: 1,
            itemId: "item_1",
            start: 6,
            end: 9,
            text: "Bob",
            redactionGroupId: "existing_group",
        },
        {
            id: "existing_image",
            documentId: DOCUMENT_ID,
            kind: "image",
            pageNumber: 1,
            imageId: "image_1",
        },
    ];
}


describe("Atomic Find redaction replacement", () => {
    it("preserves existing text and image redactions", () => {
        const pages = [makePage("Alice Bob Carol")];
        const previous = existingSelections();

        const plan = prepareFindRedactionReplacements(
            findInDocument(pages, "Alice"),
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(plan.resultCount).toBe(1);

        const next = applyFindRedactionReplacements(
            previous,
            plan,
            createIds(),
        );

        expect(next).toHaveLength(3);

        expect(next).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    kind: "text",
                    start: 0,
                    end: 5,
                    text: "Alice",
                }),
                expect.objectContaining({
                    kind: "text",
                    start: 6,
                    end: 9,
                    text: "Bob",
                }),
                previous[1],
            ]),
        );

        expect(previous).toHaveLength(2);
    });

    it("abandons a batch containing a missing source target", () => {
        const first = makePage("Alice Bob Carol", 1);
        const second = makePage("Alice", 2);

        const results = findInDocument(
            [first, second],
            "Alice",
        );

        expect(results).toHaveLength(2);

        const plan = prepareFindRedactionReplacements(
            results,
            [first],
            DOCUMENT_ID,
            createIds(),
        );

        expect(plan.resultCount).toBe(0);
        expect(plan.replacementSelections).toEqual([]);
        expect(plan.rangesToReplace).toEqual([]);

        const previous = existingSelections();

        expect(
            applyFindRedactionReplacements(
                previous,
                plan,
                createIds(),
            ),
        ).toBe(previous);
    });

    it("rejects a replacement whose source text changed", () => {
        const pages = [makePage("Alice Bob Carol")];

        const plan = prepareFindRedactionReplacements(
            findInDocument(pages, "Alice"),
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(plan.resultCount).toBe(1);

        const previous = existingSelections();

        const changedPlan = {
            ...plan,
            pages: [makePage("David Bob Carol")],
        };

        expect(
            applyFindRedactionReplacements(
                previous,
                changedPlan,
                createIds(),
            ),
        ).toBe(previous);
    });

    it("rejects a replacement whose source disappeared", () => {
        const pages = [makePage("Alice Bob Carol")];

        const plan = prepareFindRedactionReplacements(
            findInDocument(pages, "Alice"),
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(plan.resultCount).toBe(1);

        const previous = existingSelections();

        expect(
            applyFindRedactionReplacements(
                previous,
                {
                    ...plan,
                    pages: [],
                },
                createIds(),
            ),
        ).toBe(previous);
    });

    it("rejects inconsistent replacement coverage", () => {
        const pages = [makePage("Alice Bob Carol")];

        const plan = prepareFindRedactionReplacements(
            findInDocument(pages, "Alice"),
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(plan.resultCount).toBe(1);

        const previous = existingSelections();

        expect(
            applyFindRedactionReplacements(
                previous,
                {
                    ...plan,
                    rangesToReplace: [],
                },
                createIds(),
            ),
        ).toBe(previous);
    });
});
