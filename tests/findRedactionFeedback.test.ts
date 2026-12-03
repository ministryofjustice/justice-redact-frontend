import { describe, expect, it } from "vitest";

import {
    getCommittedFindRedactionCount,
} from "../app/review/findRedactionFeedback";

import {
    findInDocument,
} from "../app/review/findInDocument";

import type {
    ManualTextDecision,
    ReviewPageData,
} from "../app/review/types";


const page: ReviewPageData = {
    pageNumber: 1,
    pageId: "page_1",
    offsetEncoding: "utf16-v1",
    textItems: [
        {
            itemId: "item_1",
            text: "Alice met Alice",
            renderText: "Alice met Alice",
            bbox: null,
        },
    ],
    tables: [],
    images: [],
};

function decision(
    start: number,
    end: number,
): ManualTextDecision {
    return {
        id: `decision_${start}_${end}`,
        documentId: "document_1",
        kind: "text",
        pageNumber: 1,
        itemId: "item_1",
        start,
        end,
        text: page.textItems[0].text.slice(
            start,
            end,
        ),
    };
}

describe("Find and Redact committed feedback", () => {
    const results = findInDocument(
        [page],
        "Alice",
    );

    const attempt = {
        results,
        acceptedCount: 2,
    };

    it("does not report a rejected replacement as success", () => {
        expect(
            getCommittedFindRedactionCount(
                attempt,
                [],
            ),
        ).toBeNull();
    });

    it("does not report incomplete coverage as success", () => {
        expect(
            getCommittedFindRedactionCount(
                attempt,
                [decision(0, 5)],
            ),
        ).toBeNull();
    });

    it("reports success when all requested results are covered", () => {
        expect(
            getCommittedFindRedactionCount(
                attempt,
                [
                    decision(0, 5),
                    decision(10, 15),
                ],
            ),
        ).toBe(2);
    });

    it("supports coverage spanning multiple selections", () => {
        expect(
            getCommittedFindRedactionCount(
                attempt,
                [
                    decision(0, 2),
                    decision(2, 5),
                    decision(10, 15),
                ],
            ),
        ).toBe(2);
    });

    it("rejects a partially accepted replacement plan", () => {
        expect(
            getCommittedFindRedactionCount(
                {
                    ...attempt,
                    acceptedCount: 1,
                },
                [
                    decision(0, 5),
                    decision(10, 15),
                ],
            ),
        ).toBeNull();
    });

    it("does not report success without an attempt", () => {
        expect(
            getCommittedFindRedactionCount(
                null,
                [],
            ),
        ).toBeNull();
    });
});
