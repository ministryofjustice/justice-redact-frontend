import { describe, expect, it } from "vitest";

import {
    addPartialFindRedactions,
} from "../features/documents/review/findRedactionOperations";

import {
    findInDocument,
} from "../app/review/findInDocument";

import type {
    ManualTextDecision,
    ReviewPageData,
} from "../app/review/types";


const DOCUMENT_ID = "document_1";


function createIds(): () => string {
    let counter = 0;

    return () => `generated_${++counter}`;
}


function makePage(
    pageNumber: number,
    text: string,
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


function existingDecision(
    changes: Partial<ManualTextDecision> = {},
): ManualTextDecision {
    return {
        id: "existing_1",
        documentId: DOCUMENT_ID,
        kind: "text",
        pageNumber: 1,
        itemId: "item_1",
        start: 0,
        end: 2,
        text: "Al",
        ...changes,
    };
}


describe("Atomic partial Find and Redact", () => {
    it("applies valid partial ranges across selected results", () => {
        const pages = [
            makePage(1, "Alice"),
            makePage(2, "Alice"),
        ];

        const results = findInDocument(
            pages,
            "Alice",
        );

        expect(results).toHaveLength(2);

        const result = addPartialFindRedactions(
            [],
            results,
            { start: 0, end: 3 },
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(result.addedResultCount).toBe(2);

        expect(result.nextSelections).toMatchObject([
            {
                pageNumber: 1,
                start: 0,
                end: 3,
                text: "Ali",
            },
            {
                pageNumber: 2,
                start: 0,
                end: 3,
                text: "Ali",
            },
        ]);
    });

    it("rolls back the entire operation if a later target is unavailable", () => {
        const pages = [
            makePage(1, "Alice"),
            makePage(2, "Alice"),
        ];

        const results = findInDocument(
            pages,
            "Alice",
        );

        expect(results).toHaveLength(2);

        const previous = [existingDecision()];

        const result = addPartialFindRedactions(
            previous,
            results,
            { start: 0, end: 3 },
            [pages[0]],
            DOCUMENT_ID,
            createIds(),
        );

        expect(result.addedResultCount).toBe(0);
        expect(result.nextSelections).toBe(previous);
    });

    it("rejects a partial surrogate-pair selection", () => {
        const pages = [
            makePage(1, "A\u{1f600}B"),
        ];

        const results = findInDocument(
            pages,
            "A\u{1f600}B",
        );

        expect(results).toHaveLength(1);

        const previous: ManualTextDecision[] = [];

        const result = addPartialFindRedactions(
            previous,
            results,
            { start: 1, end: 2 },
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(result.addedResultCount).toBe(0);
        expect(result.nextSelections).toBe(previous);
    });

    it("cannot absorb a redaction with incorrect source text", () => {
        const pages = [
            makePage(1, "Alice"),
        ];

        const results = findInDocument(
            pages,
            "Alice",
        );

        const previous = [
            existingDecision({
                text: "XX",
            }),
        ];

        const result = addPartialFindRedactions(
            previous,
            results,
            { start: 0, end: 3 },
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(result.addedResultCount).toBe(0);
        expect(result.nextSelections).toBe(previous);
    });

    it("does not mutate an already fully covered selection", () => {
        const pages = [
            makePage(1, "Alice"),
        ];

        const previous = [
            existingDecision({
                end: 3,
                text: "Ali",
            }),
        ];

        const result = addPartialFindRedactions(
            previous,
            findInDocument(pages, "Alice"),
            { start: 0, end: 3 },
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(result.addedResultCount).toBe(0);
        expect(result.nextSelections).toBe(previous);
    });

    it.each([
        { start: -1, end: 3 },
        { start: 0.5, end: 3 },
        { start: 0, end: Infinity },
        { start: 3, end: 1 },
    ])("rejects malformed selection boundaries", (range) => {
        const pages = [
            makePage(1, "Alice"),
        ];

        const previous = [existingDecision()];

        const result = addPartialFindRedactions(
            previous,
            findInDocument(pages, "Alice"),
            range,
            pages,
            DOCUMENT_ID,
            createIds(),
        );

        expect(result.addedResultCount).toBe(0);
        expect(result.nextSelections).toBe(previous);
    });
});
