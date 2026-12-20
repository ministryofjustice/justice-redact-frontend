import {
    describe,
    expect,
    it,
} from "vitest";

import type {
    ReviewResponse,
    ReviewPageData,
    ReviewTable,
} from "../app/review/types";

import {
    ReviewContentIntegrityError,
} from "../app/lib/documentFailures";

import {
    validateReviewPagesResponse,
    validateReviewSearchResponse,
} from "../app/review/reviewDataIntegrity";


const documentId = "document-123";


function review(): ReviewResponse {
    return {
        documentId,
        filename: "example.pdf",
        status: "ready_for_review",
        pages: [],
        findings: [],
        subjectDetails: {
            subjectName: "",
            subjectPrisonNumber: "",
            otherPhrases: [],
        },
        summary: {
            totalPages: 1,
            totalFindings: 0,
        },
    };
}


function page(): ReviewPageData {
    return {
        pageNumber: 1,
        textItems: [],
        tables: [],
        images: [],
    };
}


function table(): ReviewTable {
    return {
        tableId: "table-1",
        bbox: {
            x0: 10,
            y0: 20,
            x1: 100,
            y1: 120,
        },
        rows: [
            {
                rowIndex: 0,
                cells: [
                    {
                        cellId: "cell-1",
                        tableId: "table-1",
                        rowIndex: 0,
                        colIndex: 0,
                        text: "Example table cell",
                        renderText: "Example table cell",
                        bbox: null,
                        isHeader: false,
                        isNumeric: false,
                    },
                ],
            },
        ],
    };
}


function validate(
    value: ReviewPageData,
) {
    return validateReviewPagesResponse(
        {
            pageStart: 1,
            pageEnd: 1,
            pages: [value],
        },
        review(),
        1,
        1,
    );
}


describe("Review content structure", () => {
    it("accepts genuine blank pages", () => {
        expect(
            validate(page()),
        ).toHaveLength(1);
    });

    it("accepts text and table content", () => {
        const value = page();

        value.textItems.push({
            itemId: "item-1",
            text: "Example text",
            renderText: "Example text",
            bbox: null,
        });

        value.tables.push(table());

        expect(validate(value))
            .toEqual([value]);
    });

    it("rejects missing table rows", () => {
        const value = page();

        const invalidTable = {
            ...table(),
            rows: null,
        } as unknown as ReviewTable;

        value.tables.push(invalidTable);

        expect(
            () => validate(value),
        ).toThrow(ReviewContentIntegrityError);
    });

    it("rejects duplicate cell identities", () => {
        const value = page();
        const content = table();

        content.rows[0].cells.push({
            ...content.rows[0].cells[0],
            colIndex: 1,
        });

        value.tables.push(content);

        expect(
            () => validate(value),
        ).toThrow(ReviewContentIntegrityError);
    });

    it("rejects empty rendering text replacing populated source text", () => {
        const value = page();

        value.textItems.push({
            itemId: "item-1",
            text: "Example text",
            renderText: "",
            bbox: null,
        });

        expect(
            () => validate(value),
        ).toThrow(ReviewContentIntegrityError);
    });

    it("rejects invalid text-span structures", () => {
        const value = page();

        value.textItems.push({
            itemId: "item-1",
            text: "Example",
            renderText: "Example",
            bbox: null,
            textSpans: [
                {
                    text: "Example",
                    start: 7,
                    end: 0,
                    bbox: null,
                    fontName: null,
                    fontSize: null,
                    isBold: false,
                },
            ],
        });

        expect(
            () => validate(value),
        ).toThrow(ReviewContentIntegrityError);
    });

    it("rejects invalid image geometry", () => {
        const value = page();

        value.images.push({
            imageId: "image-1",
            imageNumber: 1,
            imageRecordId: null,
            imageUrl:
                `/documents/${documentId}/images/image-1.png`,
            alt: null,
            bbox: {
                x0: 100,
                y0: 10,
                x1: 20,
                y1: 80,
            },
        });

        expect(
            () => validate(value),
        ).toThrow(ReviewContentIntegrityError);
    });

    it("accepts compact search pages", () => {
        const value = page();

        value.tables.push(table());

        expect(
            validateReviewSearchResponse(
                { pages: [value] },
                review(),
            ),
        ).toEqual([value]);
    });
});
