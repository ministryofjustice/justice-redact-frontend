import {
    ReviewContentIntegrityError,
} from "../lib/documentFailures";

import type {
    ReviewPageData,
    ReviewResponse,
} from "./types";


const SHA256_PATTERN = /^[0-9a-f]{64}$/;

const IMAGE_ID_PATTERN =
    /^[A-Za-z0-9_-]{1,128}$/;


function requireIntegrity(
    condition: unknown,
): asserts condition {
    if (!condition) {
        throw new ReviewContentIntegrityError();
    }
}


function requireRecord(
    value: unknown,
): asserts value is Record<string, unknown> {
    requireIntegrity(
        typeof value === "object" &&
        value !== null &&
        !Array.isArray(value),
    );
}


function isNonEmptyString(
    value: unknown,
): value is string {
    return (
        typeof value === "string" &&
        value.length > 0
    );
}


function isNonNegativeInteger(
    value: unknown,
): value is number {
    return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value >= 0
    );
}


function isPositiveInteger(
    value: unknown,
): value is number {
    return (
        isNonNegativeInteger(value) &&
        value > 0
    );
}


function isFiniteNumber(
    value: unknown,
): value is number {
    return (
        typeof value === "number" &&
        Number.isFinite(value)
    );
}


export function isSha256(
    value: unknown,
): value is string {
    return (
        typeof value === "string" &&
        SHA256_PATTERN.test(value)
    );
}


function validateBounds(
    value: unknown,
    requirePositive = false,
): void {
    // Historical text and table records may omit bounds.
    // Image records always require valid positive geometry.
    if (
        !requirePositive &&
        (value === undefined || value === null)
    ) {
        return;
    }

    requireRecord(value);

    const {
        x0,
        y0,
        x1,
        y1,
    } = value;

    requireIntegrity(
        isFiniteNumber(x0) &&
        isFiniteNumber(y0) &&
        isFiniteNumber(x1) &&
        isFiniteNumber(y1),
    );

    requireIntegrity(
        requirePositive
            ? x1 > x0 && y1 > y0
            : x1 >= x0 && y1 >= y0,
    );
}


function addUniqueId(
    value: unknown,
    seen: Set<string>,
): void {
    requireIntegrity(
        isNonEmptyString(value) &&
        !seen.has(value),
    );

    seen.add(value);
}


function validateTextSpans(
    value: unknown,
): void {
    if (value === undefined || value === null) {
        return;
    }

    requireIntegrity(Array.isArray(value));

    for (const span of value) {
        requireRecord(span);

        requireIntegrity(
            typeof span.text === "string" &&
            isNonNegativeInteger(span.start) &&
            isNonNegativeInteger(span.end) &&
            span.end >= span.start &&
            typeof span.isBold === "boolean",
        );

        validateBounds(span.bbox);

        requireIntegrity(
            span.fontName === null ||
            span.fontName === undefined ||
            typeof span.fontName === "string",
        );

        requireIntegrity(
            span.fontSize === null ||
            span.fontSize === undefined ||
            isFiniteNumber(span.fontSize),
        );
    }
}


function validateTextRecord(
    record: Record<string, unknown>,
): void {
    requireIntegrity(
        typeof record.text === "string",
    );

    if (
        record.renderText !== undefined &&
        record.renderText !== null
    ) {
        requireIntegrity(
            typeof record.renderText === "string",
        );

        // A populated canonical text record must not be
        // replaced by entirely empty rendering content.
        requireIntegrity(
            record.text.trim().length === 0 ||
            record.renderText.trim().length > 0,
        );
    }

    validateBounds(record.bbox);
    validateTextSpans(record.textSpans);

    if (
        Array.isArray(record.textSpans) &&
        record.textSpans.length > 0 &&
        record.text.trim().length > 0
    ) {
        requireIntegrity(
            record.textSpans.some(
                span => (
                    typeof span.text === "string" &&
                    span.text.trim().length > 0
                ),
            ),
        );
    }
}


function validateTextItems(
    items: unknown[],
): void {
    const ids = new Set<string>();

    for (const item of items) {
        requireRecord(item);

        addUniqueId(item.itemId, ids);

        validateTextRecord(item);
    }
}


function validateTables(
    tables: unknown[],
): void {
    const tableIds = new Set<string>();

    for (const table of tables) {
        requireRecord(table);

        addUniqueId(table.tableId, tableIds);

        validateBounds(table.bbox);

        requireIntegrity(
            Array.isArray(table.rows),
        );

        const rowIndices = new Set<number>();
        const cellIds = new Set<string>();

        for (const row of table.rows) {
            requireRecord(row);

            requireIntegrity(
                isNonNegativeInteger(row.rowIndex) &&
                !rowIndices.has(row.rowIndex) &&
                Array.isArray(row.cells),
            );

            rowIndices.add(row.rowIndex);

            const columnIndices = new Set<number>();

            for (const cell of row.cells) {
                requireRecord(cell);

                addUniqueId(cell.cellId, cellIds);

                requireIntegrity(
                    cell.tableId === table.tableId &&
                    cell.rowIndex === row.rowIndex &&
                    isNonNegativeInteger(cell.colIndex) &&
                    !columnIndices.has(cell.colIndex),
                );

                columnIndices.add(cell.colIndex);

                validateTextRecord(cell);
            }
        }
    }
}


function validateImages(
    images: unknown[],
    {
        documentId,
        versioned,
        imageIds,
    }: {
        documentId: string;
        versioned: boolean;
        imageIds: Set<string>;
    },
): void {
    for (const image of images) {
        requireRecord(image);

        requireIntegrity(
            isNonEmptyString(image.imageId) &&
            IMAGE_ID_PATTERN.test(image.imageId),
        );

        addUniqueId(
            image.imageId,
            imageIds,
        );

        validateBounds(
            image.bbox,
            true,
        );

        const expectedUrl =
            `/documents/${documentId}` +
            `/images/${image.imageId}.png`;

        requireIntegrity(
            image.imageUrl === expectedUrl,
        );

        if (
            versioned ||
            image.previewSha256 !== undefined
        ) {
            requireIntegrity(
                isSha256(image.previewSha256),
            );
        }

        if (
            versioned ||
            image.imageNumber !== undefined
        ) {
            requireIntegrity(
                isPositiveInteger(image.imageNumber),
            );
        }
    }
}


function validatePageSequence(
    pages: unknown,
    {
        documentId,
        pageStart,
        pageEnd,
        versioned,
        search = false,
    }: {
        documentId: string;
        pageStart: number;
        pageEnd: number;
        versioned: boolean;
        search?: boolean;
    },
): ReviewPageData[] {
    requireIntegrity(
        isPositiveInteger(pageStart) &&
        isPositiveInteger(pageEnd) &&
        pageEnd >= pageStart &&
        Array.isArray(pages) &&
        pages.length === pageEnd - pageStart + 1,
    );

    const imageIds = new Set<string>();

    for (
        let index = 0;
        index < pages.length;
        index += 1
    ) {
        const page = pages[index];

        requireRecord(page);

        requireIntegrity(
            page.pageNumber === pageStart + index &&
            Array.isArray(page.textItems) &&
            Array.isArray(page.tables) &&
            Array.isArray(page.images),
        );

        validateTextItems(
            page.textItems,
        );

        validateTables(
            page.tables,
        );

        if (search) {
            // Compact search data deliberately contains
            // no image preview records.
            requireIntegrity(
                page.images.length === 0,
            );
        } else {
            validateImages(
                page.images,
                {
                    documentId,
                    versioned,
                    imageIds,
                },
            );
        }
    }

    return pages as ReviewPageData[];
}


function validateProcessingAssets(
    assets: unknown,
): void {
    if (assets === undefined || assets === null) {
        return;
    }

    requireRecord(assets);

    requireIntegrity(
        isNonEmptyString(assets.jobId) &&
        (
            assets.layout === "job" ||
            (
                assets.layout === "claim" &&
                isNonEmptyString(assets.claimId)
            )
        ),
    );

    const hasIntegrityMetadata = (
        "reviewIntegrityVersion" in assets ||
        "reviewManifestSha256" in assets
    );

    if (hasIntegrityMetadata) {
        requireIntegrity(
            assets.layout === "claim" &&
            assets.reviewIntegrityVersion === 1 &&
            isSha256(assets.reviewManifestSha256),
        );
    }
}


export function validateReviewResponse(
    result: unknown,
    documentId: string,
): ReviewResponse {
    requireRecord(result);

    requireIntegrity(
        result.documentId === documentId &&
        typeof result.filename === "string" &&
        typeof result.status === "string" &&
        Array.isArray(result.pages) &&
        Array.isArray(result.findings),
    );

    requireRecord(result.summary);

    const totalPages =
        result.summary.totalPages;

    requireIntegrity(
        isPositiveInteger(totalPages) &&
        isNonNegativeInteger(
            result.summary.totalFindings,
        ) &&
        result.summary.totalFindings ===
            result.findings.length,
    );

    requireRecord(result.subjectDetails);

    requireIntegrity(
        typeof result.subjectDetails.subjectName === "string" &&
        typeof result.subjectDetails.subjectPrisonNumber === "string" &&
        Array.isArray(result.subjectDetails.otherPhrases) &&
        result.subjectDetails.otherPhrases.every(
            phrase => typeof phrase === "string",
        ),
    );

    const findingIds = new Set<string>();

    for (const finding of result.findings) {
        requireRecord(finding);

        addUniqueId(
            finding.id,
            findingIds,
        );

        requireIntegrity(
            isPositiveInteger(finding.pageNumber) &&
            finding.pageNumber <= totalPages,
        );
    }

    validateProcessingAssets(
        result.processingAssets,
    );

    return result as ReviewResponse;
}


function usesVersionedIntegrity(
    review: ReviewResponse,
): boolean {
    return (
        review.processingAssets?.reviewIntegrityVersion === 1
    );
}


export function validateReviewPagesResponse(
    response: unknown,
    review: ReviewResponse,
    pageStart: number,
    pageEnd: number,
): ReviewPageData[] {
    requireRecord(response);

    requireIntegrity(
        response.pageStart === pageStart &&
        response.pageEnd === pageEnd &&
        pageStart <= review.summary.totalPages,
    );

    return validatePageSequence(
        response.pages,
        {
            documentId: review.documentId,
            pageStart,
            pageEnd: Math.min(
                pageEnd,
                review.summary.totalPages,
            ),
            versioned: usesVersionedIntegrity(review),
        },
    );
}


export function validateReviewSearchResponse(
    response: unknown,
    review: ReviewResponse,
): ReviewPageData[] {
    requireRecord(response);

    return validatePageSequence(
        response.pages,
        {
            documentId: review.documentId,
            pageStart: 1,
            pageEnd: review.summary.totalPages,
            versioned: usesVersionedIntegrity(review),
            search: true,
        },
    );
}
