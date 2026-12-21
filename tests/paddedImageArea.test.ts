import { describe, expect, it } from "vitest";

import {
    normalizedImageArea,
    resizedArea,
    imageAreaTargetSize,
    validReviewArea,
} from "../app/review/imageAreaGeometry";

import {
    addNumberedImageArea,
} from "../app/review/imageAreaNumbering";

import {
    buildApplyRedactionsRequest,
} from "../app/review/applyRedactions";

import {
    buildReviewStateFromPersistedDecisions,
} from "../app/review/redactionDecisionPersistence";

import type {
    PersistedRedactionDecision,
} from "../app/review/types";

const full = {
    x0: -0.05,
    y0: -0.1,
    x1: 1.05,
    y1: 1.1,
    drawnWidth: 400,
    drawnHeight: 200,
};

describe("Padded image-area decisions", () => {
    it("preserves fixed padding distances when resized", () => {
        const before = JSON.stringify(full);

        for (const [width, height] of [
            [800, 400],
            [200, 100],
            [600, 300],
        ]) {
            const result = resizedArea(full, width, height);

            expect(result.x0 * width).toBeCloseTo(-20);
            expect(result.y0 * height).toBeCloseTo(-20);
            expect((result.x1 - 1) * width).toBeCloseTo(20);
            expect((result.y1 - 1) * height).toBeCloseTo(20);
        }

        expect(JSON.stringify(full)).toBe(before);
    });

    it("keeps the original aspect-relative image coverage", () => {
        const result = resizedArea(
            { ...full, x0: 0.25, y1: 0.75 },
            800,
            400,
        );

        expect(result.x0).toBe(0.25);
        expect(result.y1).toBe(0.75);
        expect(result.y0).toBeCloseTo(-20 / 400);
        expect(result.x1).toBeCloseTo(1 + 20 / 800);
    });

    it("retains target dimensions after resizing", () => {
        const rect = normalizedImageArea(
            { x: -7 / 400, y: 0 },
            { x: 1 / 400, y: 8 / 200 },
            400,
            200,
        )!;

        expect(imageAreaTargetSize(rect, 400, 200)).toEqual({
            width: 24,
            height: 24,
        });

        expect(imageAreaTargetSize(rect, 800, 400)).toEqual({
            width: 25,
            height: 24,
        });
    });

    it("preserves padded geometry through save and restore", () => {
        const state = addNumberedImageArea(
            {
                manualSelections: [],
                imageAreaCounters: {},
            },
            {
                documentId: "document-1",
                pageNumber: 1,
                imageId: "image-1",
                areaId: "area-1",
                rect: full,
            },
        );

        expect(state.manualSelections).toHaveLength(1);

        const request = buildApplyRedactionsRequest(
            "document-1",
            state.manualSelections,
            {},
        );

        const persisted = JSON.parse(
            JSON.stringify(request.decisions),
        ) as PersistedRedactionDecision[];

        const restored = buildReviewStateFromPersistedDecisions(
            "document-1",
            persisted,
        );

        expect(restored.manualSelections).toEqual(
            state.manualSelections,
        );
    });

    it("rejects areas that exceed the drawing boundary", () => {
        expect(validReviewArea({
            ...full,
            x0: -0.051,
        })).toBe(false);

        expect(validReviewArea({
            ...full,
            y1: 1.101,
        })).toBe(false);
    });

    it("rejects an outside area before allocating a number", () => {
        const state = {
            manualSelections: [],
            imageAreaCounters: {},
        };

        const result = addNumberedImageArea(state, {
            documentId: "document-1",
            pageNumber: 1,
            imageId: "image-1",
            areaId: "area-1",
            rect: {
                ...full,
                x1: 0,
            },
        });

        expect(result).toBe(state);
    });

    it("preserves the existing format for ordinary areas", () => {
        expect(normalizedImageArea(
            { x: 0.1, y: 0.2 },
            { x: 0.5, y: 0.6 },
            400,
            200,
        )).toEqual({
            x0: 0.1,
            y0: 0.2,
            x1: 0.5,
            y1: 0.6,
        });
    });
});
