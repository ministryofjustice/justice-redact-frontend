import { describe, expect, it } from "vitest";

import {
    getCommittedPartialFindRedactionCount,
    type PartialFindRedactionAttempt,
} from "../app/review/findRedactionFeedback";

import type {
    ContentRange,
} from "../app/review/contentRangeUtils";

import type {
    ManualTextDecision,
} from "../app/review/types";


function range(
    start = 0,
    end = 3,
    pageNumber = 1,
): ContentRange {
    return {
        kind: "text",
        pageNumber,
        itemId: "item_1",
        tableId: null,
        cellId: null,
        start,
        end,
    };
}


function decision(
    start = 0,
    end = 3,
    pageNumber = 1,
): ManualTextDecision {
    return {
        id: `decision_${pageNumber}_${start}_${end}`,
        documentId: "document_1",
        kind: "text",
        pageNumber,
        itemId: "item_1",
        start,
        end,
        text: "Alice".slice(start, end),
    };
}


describe("Committed partial-search feedback", () => {
    it("does not report success before coverage exists", () => {
        const attempt: PartialFindRedactionAttempt = {
            rangesByResult: [[range()]],
            acceptedCount: 1,
        };

        expect(
            getCommittedPartialFindRedactionCount(
                attempt,
                [],
            ),
        ).toBeNull();
    });

    it("requires only the requested partial range", () => {
        const attempt: PartialFindRedactionAttempt = {
            rangesByResult: [[range(0, 3)]],
            acceptedCount: 1,
        };

        expect(
            getCommittedPartialFindRedactionCount(
                attempt,
                [decision(0, 3)],
            ),
        ).toBe(1);
    });

    it("rejects incomplete partial coverage", () => {
        const attempt: PartialFindRedactionAttempt = {
            rangesByResult: [[range(0, 3)]],
            acceptedCount: 1,
        };

        expect(
            getCommittedPartialFindRedactionCount(
                attempt,
                [decision(0, 2)],
            ),
        ).toBeNull();
    });

    it("requires coverage on the exact requested page", () => {
        const attempt: PartialFindRedactionAttempt = {
            rangesByResult: [[range(0, 3, 2)]],
            acceptedCount: 1,
        };

        expect(
            getCommittedPartialFindRedactionCount(
                attempt,
                [decision(0, 3, 1)],
            ),
        ).toBeNull();
    });

    it("requires complete coverage of every selected result", () => {
        const attempt: PartialFindRedactionAttempt = {
            rangesByResult: [
                [range(0, 3, 1)],
                [range(0, 3, 2)],
            ],
            acceptedCount: 2,
        };

        expect(
            getCommittedPartialFindRedactionCount(
                attempt,
                [decision(0, 3, 1)],
            ),
        ).toBeNull();

        expect(
            getCommittedPartialFindRedactionCount(
                attempt,
                [
                    decision(0, 3, 1),
                    decision(0, 3, 2),
                ],
            ),
        ).toBe(2);
    });

    it("supports overlapping results with fewer state changes", () => {
        const attempt: PartialFindRedactionAttempt = {
            rangesByResult: [
                [range(0, 3)],
                [range(1, 4)],
            ],
            acceptedCount: 1,
        };

        expect(
            getCommittedPartialFindRedactionCount(
                attempt,
                [decision(0, 4)],
            ),
        ).toBe(2);
    });

    it("rejects unsuccessful operations", () => {
        const attempt: PartialFindRedactionAttempt = {
            rangesByResult: [[range()]],
            acceptedCount: 0,
        };

        expect(
            getCommittedPartialFindRedactionCount(
                attempt,
                [decision()],
            ),
        ).toBeNull();
    });

    it("rejects a result with no reconstructed ranges", () => {
        expect(
            getCommittedPartialFindRedactionCount(
                {
                    rangesByResult: [[]],
                    acceptedCount: 1,
                },
                [decision()],
            ),
        ).toBeNull();
    });

    it("does not show success without an attempted operation", () => {
        expect(
            getCommittedPartialFindRedactionCount(
                null,
                [decision()],
            ),
        ).toBeNull();
    });
});
