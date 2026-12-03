import { describe, expect, it } from "vitest";

import {
    buildManualSelectionsFromContentRanges,
} from "../app/review/buildManualSelectionsFromContentRanges";

import type { ReviewPageData } from "../app/review/types";

describe("whitespace content reconstruction", () => {
    it("retains an exact space left by disclosure", () => {
        const pages: ReviewPageData[] = [{
            pageNumber: 1,
            offsetEncoding: "utf16-v1",
            textItems: [{
                itemId: "item",
                text: "the ",
                renderText: "the ",
                bbox: null,
            }],
            tables: [],
            images: [],
        }];

        const result = buildManualSelectionsFromContentRanges(
            [{
                kind: "text",
                pageNumber: 1,
                itemId: "item",
                tableId: null,
                cellId: null,
                start: 3,
                end: 4,
            }],
            pages,
            "document",
            () => "decision",
        );

        expect(result).toEqual([{
            id: "decision",
            documentId: "document",
            kind: "text",
            pageNumber: 1,
            itemId: "item",
            start: 3,
            end: 4,
            text: " ",
        }]);
    });
});
