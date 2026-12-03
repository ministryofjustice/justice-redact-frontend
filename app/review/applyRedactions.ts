import {
    assertWireTextRange,
    REVIEW_OFFSET_ENCODING,
} from "./textOffsets";

import type {
    ImageAreaCounters,
    ManualDecision,
    PageStatus,
} from "./types";

export function buildApplyRedactionsRequest(
    documentId: string,
    manualSelections: ManualDecision[],
    pageStatuses: Record<number, PageStatus>,
    imageAreaCounters?: ImageAreaCounters,
) {
    const pageDecisions = Object.entries(pageStatuses).map(
        ([pageNumber, status]) => ({
            kind: "page",
            pageNumber: Number(pageNumber),
            action: status === "exempted" ? "exempt" : "delete",
            source: "manual",
        })
    );

    return {
        documentId,
        ...(imageAreaCounters &&
            Object.keys(imageAreaCounters).length > 0
            ? { imageAreaCounters: { ...imageAreaCounters } }
            : {}),
        decisions: [
            ...manualSelections.map((selection) => {
                if (selection.kind === "text") {
                    if (selection.documentId !== documentId) {
                        throw new Error("Redaction document mismatch.");
                    }

                    assertWireTextRange(
                        selection.start,
                        selection.end,
                        selection.text,
                    );

                    return {
                        kind: "text",
                        offsetEncoding: REVIEW_OFFSET_ENCODING,
                        pageNumber: selection.pageNumber,
                        itemId: selection.itemId,
                        start: selection.start,
                        end: selection.end,
                        text: selection.text,
                        action: "redact",
                        source: "manual",
                        ...(selection.redactionGroupId
                            ? { redactionGroupId: selection.redactionGroupId }
                            : {}),
                    };
                }

                if (selection.kind === "table_cell") {
                    if (selection.documentId !== documentId) {
                        throw new Error("Redaction document mismatch.");
                    }

                    assertWireTextRange(
                        selection.start,
                        selection.end,
                        selection.text,
                    );

                    return {
                        kind: "table_cell",
                        offsetEncoding: REVIEW_OFFSET_ENCODING,
                        pageNumber: selection.pageNumber,
                        tableId: selection.tableId,
                        cellId: selection.cellId,
                        start: selection.start,
                        end: selection.end,
                        text: selection.text,
                        action: "redact",
                        source: "manual",
                        ...(selection.redactionGroupId
                            ? { redactionGroupId: selection.redactionGroupId }
                            : {}),
                    };
                }

                if (selection.kind === "image_area") {
                    return {
                        kind: "image_area",
                        pageNumber: selection.pageNumber,
                        imageId: selection.imageId,
                        areaId: selection.areaId,
                        areaNumber: selection.areaNumber,
                        rect: { ...selection.rect },
                        action: "redact",
                        source: "manual",
                    };
                }

                return {
                    kind: "image",
                    pageNumber: selection.pageNumber,
                    imageId: selection.imageId,
                    action: "redact",
                    source: "manual",
                };
            }),
            ...pageDecisions,
        ],
    };
}