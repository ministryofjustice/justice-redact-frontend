import { describe, expect, it } from "vitest";

import {
    buildSelectedTableCellRanges,
} from "../app/review/tableSelectionRanges";

import type {
    PersistedTextRedactionDecision,
    PersistedTableRedactionDecision,
    ReviewTableCell,
} from "../app/review/types";

import {
    assertWireTextRange,
    assertPersistedTextDecisionTargets,
    assertOffsetEncoding,
    assertReviewPageOffsets,
    isUtf16Boundary,
    isValidUtf16Range,
    isWellFormedUtf16,
} from "../app/review/textOffsets";

import {
    findInDocument,
    buildFindInDocumentExcerpt,
} from "../app/review/findInDocument";

import {
    buildApplyRedactionsRequest,
} from "../app/review/applyRedactions";

import {
    buildManualSelectionsFromContentRanges,
} from "../app/review/buildManualSelectionsFromContentRanges";

import type {
    ReviewPageData,
    ManualTextDecision,
} from "../app/review/types";


const EMOJI = "\u{1f600}";

function makePage(
    text: string,
    cellText = "",
): ReviewPageData {
    return {
        pageNumber: 1,
        pageId: "page_1",
        offsetEncoding: "utf16-v1",
        textItems: [
            {
                itemId: "item_1",
                text,
                renderText: text,
                bbox: null,
            },
        ],
        tables: [
            {
                tableId: "table_1",
                bbox: null,
                rows: [
                    {
                        rowIndex: 0,
                        cells: [
                            {
                                cellId: "cell_1",
                                tableId: "table_1",
                                rowIndex: 0,
                                colIndex: 0,
                                text: cellText,
                                renderText: cellText,
                                bbox: null,
                                isHeader: false,
                                isNumeric: false,
                            },
                        ],
                    },
                ],
            },
        ],
        images: [],
    };
}

function makeDecision(
    changes: Partial<ManualTextDecision> = {},
): ManualTextDecision {
    return {
        id: "decision_1",
        documentId: "document_1",
        kind: "text",
        pageNumber: 1,
        itemId: "item_1",
        start: 3,
        end: 4,
        text: "B",
        ...changes,
    };
}

describe("UTF-16 offset contract", () => {
    it("accepts exact Unicode character boundaries", () => {
        const text = `A${EMOJI}B`;

        expect(isUtf16Boundary(text, 0)).toBe(true);
        expect(isUtf16Boundary(text, 1)).toBe(true);
        expect(isUtf16Boundary(text, 2)).toBe(false);
        expect(isUtf16Boundary(text, 3)).toBe(true);
        expect(isUtf16Boundary(text, 4)).toBe(true);

        expect(isValidUtf16Range(text, 1, 3)).toBe(true);
        expect(isValidUtf16Range(text, 1, 2)).toBe(false);
        expect(isValidUtf16Range(text, 3, 4)).toBe(true);
    });

    it("rejects malformed Unicode strings", () => {
        expect(isWellFormedUtf16("\ud800")).toBe(false);
        expect(isWellFormedUtf16("\udfff")).toBe(false);
        expect(isWellFormedUtf16(EMOJI)).toBe(true);
    });

    it.each([-1, 1.5, NaN, Infinity, 100])(
        "rejects invalid source boundary %s",
        (offset) => {
            expect(isUtf16Boundary("ABC", offset)).toBe(false);
        },
    );

    it("rejects incorrect wire range lengths", () => {
        expect(() => {
            assertWireTextRange(1, 2, EMOJI);
        }).toThrow();

        expect(() => {
            assertWireTextRange(1, 3, EMOJI);
        }).not.toThrow();
    });

    it("rejects unversioned data", () => {
        expect(() => assertOffsetEncoding(undefined)).toThrow();
        expect(() => assertOffsetEncoding("codepoint-v1")).toThrow();
        expect(() => assertOffsetEncoding("utf16-v1")).not.toThrow();
    });

    it("rejects Python offsets in a UTF-16 Review text span", () => {
        const page = makePage(`A${EMOJI}B`);

        page.textItems[0].textSpans = [
            {
                text: "B",
                start: 2,
                end: 3,
                bbox: null,
                fontName: null,
                fontSize: null,
                isBold: false,
            },
        ];

        expect(() => assertReviewPageOffsets([page])).toThrow();

        page.textItems[0].textSpans[0].start = 3;
        page.textItems[0].textSpans[0].end = 4;

        expect(() => assertReviewPageOffsets([page])).not.toThrow();
    });

    it("sends the encoding and original UTF-16 offsets", () => {
        const request = buildApplyRedactionsRequest(
            "document_1",
            [makeDecision()],
            {},
        );

        expect(request.decisions[0]).toMatchObject({
            kind: "text",
            offsetEncoding: "utf16-v1",
            start: 3,
            end: 4,
            text: "B",
        });
    });

    it("rejects an invalid outgoing text range", () => {
        expect(() => {
            buildApplyRedactionsRequest(
                "document_1",
                [
                    makeDecision({
                        start: 1,
                        end: 2,
                        text: EMOJI,
                    }),
                ],
                {},
            );
        }).toThrow();
    });

    it("rejects a source range rather than clamping it", () => {
        const page = makePage(`A${EMOJI}B`);

        const result = buildManualSelectionsFromContentRanges(
            [
                {
                    kind: "text",
                    pageNumber: 1,
                    itemId: "item_1",
                    tableId: null,
                    cellId: null,
                    start: 3,
                    end: 99,
                },
            ],
            [page],
            "document_1",
            () => "decision_1",
        );

        expect(result).toEqual([]);
    });
});

describe("Unicode-safe Find in document", () => {
    it("returns source offsets after a supplementary character", () => {
        const page = makePage(`A${EMOJI}John`);

        const result = findInDocument([page], "John")[0];

        expect(result.segments[0]).toMatchObject({
            start: 3,
            end: 7,
        });

        expect(buildFindInDocumentExcerpt(result).match)
            .toBe("John");
    });

    it("does not shift offsets after capital dotted I", () => {
        const page = makePage("\u0130John");

        const result = findInDocument([page], "john")[0];

        expect(result.segments[0]).toMatchObject({
            start: 1,
            end: 5,
        });
    });

    it("preserves exact table-cell offsets", () => {
        const page = makePage(
            "Unrelated",
            `${EMOJI}\u0130John`,
        );

        const result = findInDocument([page], "john")[0];

        expect(result.segments[0]).toMatchObject({
            kind: "table_cell",
            start: 3,
            end: 7,
        });
    });

    it("maps normalised table whitespace to original text", () => {
        const page = makePage(
            "Unrelated",
            "John\n  Smith",
        );

        const result = findInDocument(
            [page],
            "John Smith",
        )[0];

        expect(result.segments[0]).toMatchObject({
            start: 0,
            end: 12,
        });

        expect(buildFindInDocumentExcerpt(result).match)
            .toBe("John Smith");
    });

    it("treats regex metacharacters as literal text", () => {
        const page = makePage("A [B] C");

        const result = findInDocument([page], "[B]");

        expect(result).toHaveLength(1);
        expect(result[0].segments[0]).toMatchObject({
            start: 2,
            end: 5,
        });
    });

    it("does not find a lone surrogate inside a character", () => {
        const page = makePage(EMOJI);

        expect(findInDocument([page], "\ud83d")).toEqual([]);
    });
});


describe("Strict table selection boundaries", () => {
    function makeCells(): ReviewTableCell[] {
        const template =
            makePage("").tables[0].rows[0].cells[0];

        return [
            {
                ...template,
                cellId: "first",
                colIndex: 0,
                text: `A${EMOJI}B`,
            },
            {
                ...template,
                cellId: "empty",
                colIndex: 1,
                text: "",
            },
            {
                ...template,
                cellId: "last",
                colIndex: 2,
                text: "CD",
            },
        ];
    }

    it("preserves valid selections across empty cells", () => {
        const cells = makeCells();

        expect(buildSelectedTableCellRanges(
            cells,
            "first",
            "last",
            () => 3,
            () => 1,
        )).toEqual([
            {
                cell: cells[0],
                start: 3,
                end: 4,
            },
            {
                cell: cells[2],
                start: 0,
                end: 1,
            },
        ]);
    });

    it("preserves the endpoint identity of reversed selections", () => {
        const cells = makeCells();

        expect(buildSelectedTableCellRanges(
            cells,
            "last",
            "first",
            () => 1,
            () => 3,
        )).toEqual([
            {
                cell: cells[0],
                start: 3,
                end: 4,
            },
            {
                cell: cells[2],
                start: 0,
                end: 1,
            },
        ]);
    });

    it("rejects the entire selection at a split surrogate", () => {
        expect(buildSelectedTableCellRanges(
            makeCells(),
            "first",
            "last",
            () => 2,
            () => 1,
        )).toBeNull();
    });

    it("rejects an out-of-range endpoint", () => {
        expect(buildSelectedTableCellRanges(
            makeCells(),
            "first",
            "last",
            () => 99,
            () => 1,
        )).toBeNull();
    });

    it("rejects an invalid offset in an empty endpoint cell", () => {
        expect(buildSelectedTableCellRanges(
            makeCells(),
            "empty",
            "last",
            () => 1,
            () => 1,
        )).toBeNull();
    });

    it("accepts a legitimate empty endpoint range", () => {
        const cells = makeCells();

        expect(buildSelectedTableCellRanges(
            cells,
            "first",
            "last",
            () => 4,
            () => 1,
        )).toEqual([
            {
                cell: cells[2],
                start: 0,
                end: 1,
            },
        ]);
    });

    it("accepts a complete supplementary character", () => {
        const cells = makeCells();

        expect(buildSelectedTableCellRanges(
            cells,
            "first",
            "first",
            () => 1,
            () => 3,
        )).toEqual([
            {
                cell: cells[0],
                start: 1,
                end: 3,
            },
        ]);
    });

    it("rejects ambiguous cell identities", () => {
        const cells = makeCells();

        expect(buildSelectedTableCellRanges(
            [...cells, cells[0]],
            "first",
            "last",
            () => 0,
            () => 1,
        )).toBeNull();
    });
});

describe("Persisted redaction source verification", () => {
    function savedText(
        changes: Partial<PersistedTextRedactionDecision> = {},
    ): PersistedTextRedactionDecision {
        return {
            kind: "text",
            pageNumber: 1,
            itemId: "item_1",
            start: 3,
            end: 4,
            text: "B",
            offsetEncoding: "utf16-v1",
            action: "redact",
            source: "manual",
            ...changes,
        };
    }

    function savedCell(
        changes: Partial<PersistedTableRedactionDecision> = {},
    ): PersistedTableRedactionDecision {
        return {
            kind: "table_cell",
            pageNumber: 1,
            tableId: "table_1",
            cellId: "cell_1",
            start: 2,
            end: 3,
            text: "X",
            offsetEncoding: "utf16-v1",
            action: "redact",
            source: "manual",
            ...changes,
        };
    }

    it("restores exact text and table decisions", () => {
        expect(() => assertPersistedTextDecisionTargets(
            [savedText(), savedCell()],
            [makePage(`A${EMOJI}B`, `${EMOJI}X`)],
        )).not.toThrow();
    });

    it("rejects matching lengths with different source text", () => {
        expect(() => assertPersistedTextDecisionTargets(
            [savedText({ text: "C" })],
            [makePage(`A${EMOJI}B`)],
        )).toThrow();
    });

    it("rejects offsets in a surrogate pair", () => {
        expect(() => assertPersistedTextDecisionTargets(
            [
                savedText({
                    start: 2,
                    end: 3,
                    text: "B",
                }),
            ],
            [makePage(`A${EMOJI}B`)],
        )).toThrow();
    });

    it("rejects missing source identities", () => {
        expect(() => assertPersistedTextDecisionTargets(
            [savedText({ itemId: "missing" })],
            [makePage(`A${EMOJI}B`)],
        )).toThrow();
    });

    it("rejects incorrect table ownership", () => {
        expect(() => assertPersistedTextDecisionTargets(
            [savedCell({ tableId: "another_table" })],
            [makePage("Text", `${EMOJI}X`)],
        )).toThrow();
    });

    it("rejects duplicate source identities", () => {
        const page = makePage(`A${EMOJI}B`);

        page.textItems.push({ ...page.textItems[0] });

        expect(() => assertPersistedTextDecisionTargets(
            [savedText()],
            [page],
        )).toThrow();
    });

    it("rejects an unversioned saved decision", () => {
        expect(() => assertPersistedTextDecisionTargets(
            [savedText({ offsetEncoding: undefined })],
            [makePage(`A${EMOJI}B`)],
        )).toThrow();
    });

    it("does not require source pages for an image decision", () => {
        expect(() => assertPersistedTextDecisionTargets(
            [
                {
                    kind: "image",
                    pageNumber: 1,
                    imageId: "image_1",
                    action: "redact",
                    source: "manual",
                },
            ],
            [],
        )).not.toThrow();
    });
});
