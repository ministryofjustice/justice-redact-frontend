import {
    assertOffsetEncoding,
    assertWireTextRange,
} from "./textOffsets";

import {
    restoreImageAreaNumbering,
} from "./imageAreaNumbering";

import type {
    ImageAreaCounters,
    ManualDecision,
    PageStatus,
    PersistedRedactionDecision,
} from "./types";

export function buildReviewStateFromPersistedDecisions(
    documentId: string,
    decisions: PersistedRedactionDecision[],
    savedCounters?: ImageAreaCounters,
): {
    manualSelections: ManualDecision[];
    pageStatuses: Record<number, PageStatus>;
    imageAreaCounters: ImageAreaCounters;
} {
    const manualSelections: ManualDecision[] = [];
    const pageStatuses: Record<number, PageStatus> = {};

    const {
        numbersByIndex,
        imageAreaCounters,
    } = restoreImageAreaNumbering(
        decisions,
        savedCounters,
    );

    for (const [index, decision] of decisions.entries()) {
        if (decision.kind === "text") {
            assertOffsetEncoding(decision.offsetEncoding);

            assertWireTextRange(
                decision.start,
                decision.end,
                decision.text,
            );

            manualSelections.push({
                id: crypto.randomUUID(),
                documentId,
                kind: "text",
                pageNumber: decision.pageNumber,
                itemId: decision.itemId,
                start: decision.start,
                end: decision.end,
                text: decision.text,
                ...(decision.redactionGroupId
                    ? { redactionGroupId: decision.redactionGroupId }
                    : {}),
            });

            continue;
        }

        if (decision.kind === "table_cell") {
            assertOffsetEncoding(decision.offsetEncoding);

            assertWireTextRange(
                decision.start,
                decision.end,
                decision.text,
            );

            manualSelections.push({
                id: crypto.randomUUID(),
                documentId,
                kind: "table_cell",
                pageNumber: decision.pageNumber,
                tableId: decision.tableId,
                cellId: decision.cellId,
                start: decision.start,
                end: decision.end,
                text: decision.text,
                ...(decision.redactionGroupId
                    ? { redactionGroupId: decision.redactionGroupId }
                    : {}),
            });

            continue;
        }

        if (decision.kind === "image") {
            manualSelections.push({
                id: crypto.randomUUID(),
                documentId,
                kind: "image",
                pageNumber: decision.pageNumber,
                imageId: decision.imageId,
            });

            continue;
        }

        if (decision.kind === "image_area") {
            const areaNumber = numbersByIndex.get(index);

            if (areaNumber === undefined) {
                throw new Error(
                    "Unable to restore image area number.",
                );
            }

            manualSelections.push({
                id: decision.areaId,
                documentId,
                kind: "image_area",
                pageNumber: decision.pageNumber,
                imageId: decision.imageId,
                areaId: decision.areaId,
                areaNumber,
                rect: { ...decision.rect },
            });

            continue;
        }

        pageStatuses[decision.pageNumber] =
            decision.action === "exempt"
                ? "exempted"
                : "deleted";
    }

    return {
        manualSelections,
        pageStatuses,
        imageAreaCounters,
    };
}