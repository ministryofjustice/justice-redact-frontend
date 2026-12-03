import { describe, expect, it } from "vitest";

import {
    addNumberedImageArea,
    imageAreaCounterKey,
    restoreImageAreaNumbering,
} from "../app/review/imageAreaNumbering";

import type {
    NumberedReviewState,
    NewImageArea,
} from "../app/review/imageAreaNumbering";

import {
    buildApplyRedactionsRequest,
} from "../app/review/applyRedactions";

import {
    buildReviewStateFromPersistedDecisions,
} from "../app/review/redactionDecisionPersistence";

import type {
    ManualImageAreaDecision,
    PersistedImageAreaRedactionDecision,
    PersistedRedactionDecision,
} from "../app/review/types";

const KEY = imageAreaCounterKey(1, "image-1");

function emptyState(): NumberedReviewState {
    return {
        manualSelections: [],
        imageAreaCounters: {},
    };
}

function newArea(
    areaId: string,
    overrides: Partial<NewImageArea> = {},
): NewImageArea {
    return {
        documentId: "document-1",
        pageNumber: 1,
        imageId: "image-1",
        areaId,
        rect: {
            x0: 0.1,
            y0: 0.2,
            x1: 0.5,
            y1: 0.6,
        },
        ...overrides,
    };
}

function createFiveAreas(): NumberedReviewState {
    let state = emptyState();

    for (let index = 1; index <= 5; index++) {
        state = addNumberedImageArea(
            state,
            newArea(`area-${index}`),
        );
    }

    return state;
}

function removeAreas(
    state: NumberedReviewState,
    ids: string[],
): NumberedReviewState {
    return {
        ...state,
        manualSelections: state.manualSelections.filter(
            decision =>
                decision.kind !== "image_area" ||
                !ids.includes(decision.areaId),
        ),
    };
}

function areaNumbers(state: NumberedReviewState): number[] {
    return state.manualSelections
        .filter(
            (decision): decision is ManualImageAreaDecision =>
                decision.kind === "image_area",
        )
        .map(decision => decision.areaNumber);
}

function persistedArea(
    areaId: string,
    areaNumber?: number,
): PersistedImageAreaRedactionDecision {
    return {
        kind: "image_area",
        pageNumber: 1,
        imageId: "image-1",
        areaId,
        ...(areaNumber !== undefined ? { areaNumber } : {}),
        rect: newArea(areaId).rect,
        action: "redact",
        source: "manual",
    };
}

function roundTrip(
    state: NumberedReviewState,
): NumberedReviewState {
    const request = buildApplyRedactionsRequest(
        "document-1",
        state.manualSelections,
        {},
        state.imageAreaCounters,
    );

    const persisted = JSON.parse(JSON.stringify(request));

    return buildReviewStateFromPersistedDecisions(
        "document-1",
        persisted.decisions as PersistedRedactionDecision[],
        persisted.imageAreaCounters,
    );
}

describe("Persistent image area numbering", () => {
    it("allocates independent sequential area numbers", () => {
        const state = createFiveAreas();

        expect(areaNumbers(state)).toEqual([1, 2, 3, 4, 5]);
        expect(state.imageAreaCounters).toEqual({ [KEY]: 5 });
    });

    it("preserves surviving numbers after deleting older areas", () => {
        const state = removeAreas(
            createFiveAreas(),
            ["area-2", "area-3", "area-4"],
        );

        expect(areaNumbers(state)).toEqual([1, 5]);
        expect(state.imageAreaCounters).toEqual({ [KEY]: 5 });

        const next = addNumberedImageArea(
            state,
            newArea("area-6"),
        );

        expect(areaNumbers(next)).toEqual([1, 5, 6]);
    });

    it("does not reuse a deleted highest number", () => {
        const state = removeAreas(
            createFiveAreas(),
            ["area-5"],
        );

        const next = addNumberedImageArea(
            state,
            newArea("area-6"),
        );

        expect(areaNumbers(next)).toEqual([1, 2, 3, 4, 6]);
        expect(next.imageAreaCounters).toEqual({ [KEY]: 6 });
    });

    it("preserves numbering after all areas are removed and restored", () => {
        const state = createFiveAreas();

        const restored = roundTrip({
            ...state,
            manualSelections: [],
        });

        expect(restored.manualSelections).toEqual([]);
        expect(restored.imageAreaCounters).toEqual({
            [KEY]: 5,
        });

        const next = addNumberedImageArea(
            restored,
            newArea("area-6"),
        );

        expect(areaNumbers(next)).toEqual([6]);
    });

    it("preserves gaps and geometry through serialization and restoration", () => {
        const state = removeAreas(
            createFiveAreas(),
            ["area-2", "area-3", "area-4"],
        );

        const restored = roundTrip(state);

        expect(restored.manualSelections).toEqual(
            state.manualSelections,
        );

        expect(restored.imageAreaCounters).toEqual({
            [KEY]: 5,
        });
    });

    it("uses independent counters for different images and pages", () => {
        let state = emptyState();

        state = addNumberedImageArea(state, newArea("a"));
        state = addNumberedImageArea(state, newArea("b"));

        state = addNumberedImageArea(
            state,
            newArea("c", { imageId: "image-2" }),
        );

        state = addNumberedImageArea(
            state,
            newArea("d", { pageNumber: 2 }),
        );

        expect(areaNumbers(state)).toEqual([1, 2, 1, 1]);

        expect(state.imageAreaCounters).toEqual({
            "1:image-1": 2,
            "1:image-2": 1,
            "2:image-1": 1,
        });
    });

    it("does not mutate the previous state or rectangle", () => {
        const original = emptyState();
        const area = newArea("a");

        const next = addNumberedImageArea(original, area);

        expect(original).toEqual(emptyState());
        expect(next).not.toBe(original);

        const created =
            next.manualSelections[0] as ManualImageAreaDecision;

        expect(created.rect).toEqual(area.rect);
        expect(created.rect).not.toBe(area.rect);
        expect(created.areaId).toBe("a");
    });

    it("does not allocate another number for a duplicate active identity", () => {
        const state = addNumberedImageArea(
            emptyState(),
            newArea("a"),
        );

        expect(
            addNumberedImageArea(state, newArea("a")),
        ).toBe(state);
    });

    it("does not allocate a number when a whole-image redaction exists", () => {
        const state: NumberedReviewState = {
            manualSelections: [{
                id: "whole-1",
                documentId: "document-1",
                kind: "image",
                pageNumber: 1,
                imageId: "image-1",
            }],
            imageAreaCounters: { [KEY]: 7 },
        };

        expect(
            addNumberedImageArea(state, newArea("a")),
        ).toBe(state);
    });

    it("does not allocate a number for zero-area geometry", () => {
        const state = emptyState();

        const area = newArea("a", {
            rect: {
                x0: 0.1,
                y0: 0.2,
                x1: 0.1,
                y1: 0.6,
            },
        });

        expect(
            addNumberedImageArea(state, area),
        ).toBe(state);
    });

    it("does not allocate beyond the safe integer limit", () => {
        const state: NumberedReviewState = {
            manualSelections: [],
            imageAreaCounters: {
                [KEY]: Number.MAX_SAFE_INTEGER,
            },
        };

        expect(
            addNumberedImageArea(state, newArea("a")),
        ).toBe(state);
    });

    it("assigns permanent numbers to legacy decisions in saved order", () => {
        const restored = buildReviewStateFromPersistedDecisions(
            "document-1",
            [
                persistedArea("a"),
                persistedArea("b"),
                persistedArea("c"),
            ],
        );

        expect(areaNumbers(restored)).toEqual([1, 2, 3]);
        expect(restored.imageAreaCounters).toEqual({ [KEY]: 3 });
    });

    it("reserves existing numbers before restoring legacy numbers", () => {
        const restored = buildReviewStateFromPersistedDecisions(
            "document-1",
            [
                persistedArea("legacy"),
                persistedArea("numbered", 5),
            ],
        );

        expect(areaNumbers(restored)).toEqual([6, 5]);
        expect(restored.imageAreaCounters).toEqual({ [KEY]: 6 });
    });

    it("rejects duplicate permanent area numbers", () => {
        expect(() =>
            restoreImageAreaNumbering(
                [
                    persistedArea("a", 5),
                    persistedArea("b", 5),
                ],
                { [KEY]: 5 },
            ),
        ).toThrow("Duplicate saved image area number.");
    });

    it("rejects numbering that exceeds the saved counter", () => {
        expect(() =>
            restoreImageAreaNumbering(
                [persistedArea("a", 5)],
                { [KEY]: 4 },
            ),
        ).toThrow("Saved image area number exceeds its counter.");
    });

    it("rejects missing numbers in explicitly numbered state", () => {
        expect(() =>
            restoreImageAreaNumbering(
                [persistedArea("a")],
                { [KEY]: 5 },
            ),
        ).toThrow("Saved image area number is missing.");
    });

    it("retains counters after page decisions remove active areas", () => {
        const state = createFiveAreas();

        const request = buildApplyRedactionsRequest(
            "document-1",
            [],
            { 1: "exempted" },
            state.imageAreaCounters,
        );

        const restored = buildReviewStateFromPersistedDecisions(
            "document-1",
            request.decisions as PersistedRedactionDecision[],
            request.imageAreaCounters,
        );

        expect(restored.manualSelections).toEqual([]);
        expect(restored.pageStatuses).toEqual({ 1: "exempted" });
        expect(restored.imageAreaCounters).toEqual({ [KEY]: 5 });
    });

    it("does not introduce empty numbering metadata into other requests", () => {
        expect(
            buildApplyRedactionsRequest(
                "document-1",
                [],
                { 1: "deleted" },
                {},
            ),
        ).toEqual({
            documentId: "document-1",
            decisions: [{
                kind: "page",
                pageNumber: 1,
                action: "delete",
                source: "manual",
            }],
        });
    });
});
