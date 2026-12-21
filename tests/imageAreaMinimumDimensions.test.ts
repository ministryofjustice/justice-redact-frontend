import { describe, expect, it } from "vitest";

import {
    MIN_IMAGE_AREA_WIDTH_PX,
    MIN_IMAGE_AREA_HEIGHT_PX,
    imageAreaTargetSize,
    normalizedImageArea,
} from "../app/review/imageAreaGeometry";

describe("Minimum image redaction dimensions", () => {
    const renderedWidth = 400;
    const renderedHeight = 200;

    function createArea(width: number, height: number) {
        return normalizedImageArea(
            { x: 0, y: 0 },
            {
                x: width / renderedWidth,
                y: height / renderedHeight,
            },
            renderedWidth,
            renderedHeight,
        );
    }

    it("uses an 8px minimum on each axis", () => {
        expect(MIN_IMAGE_AREA_WIDTH_PX).toBe(8);
        expect(MIN_IMAGE_AREA_HEIGHT_PX).toBe(8);
    });

    it.each([
        [8, 8],
        [8, 24],
        [24, 8],
        [8, 60],
        [10, 10],
        [20, 20],
        [400, 200],
    ])("accepts %s by %s", (width, height) => {
        expect(createArea(width, height)).not.toBeNull();
    });

    it.each([
        [7, 8],
        [8, 7],
        [7.99, 60],
        [60, 7.99],
        [0, 100],
        [100, 0],
    ])("rejects %s by %s", (width, height) => {
        expect(createArea(width, height)).toBeNull();
    });

    it("preserves up to 20px of padding in either direction", () => {
        const start = { x: -0.2, y: -0.2 };
        const end = { x: 1.2, y: 1.2 };

        const full = {
            x0: -0.05,
            y0: -0.1,
            x1: 1.05,
            y1: 1.1,
            drawnWidth: 400,
            drawnHeight: 200,
        };

        expect(
            normalizedImageArea(start, end, 400, 200),
        ).toEqual(full);

        expect(
            normalizedImageArea(end, start, 400, 200),
        ).toEqual(full);
    });

    it("accepts an 8px box with positive image coverage", () => {
        const start = { x: -7 / 400, y: 0 };
        const end = { x: 1 / 400, y: 8 / 200 };

        expect(
            normalizedImageArea(start, end, 400, 200),
        ).toEqual({
            x0: start.x,
            y0: 0,
            x1: end.x,
            y1: end.y,
            drawnWidth: 400,
            drawnHeight: 200,
        });

        expect(
            normalizedImageArea(
                { x: -6 / 400, y: 0 },
                end,
                400,
                200,
            ),
        ).toBeNull();

        expect(
            normalizedImageArea(
                start,
                { ...end, y: 7 / 200 },
                400,
                200,
            ),
        ).toBeNull();
    });

    it.each([
        [-20, 10, -1, 100],
        [-20, 10, 0, 100],
        [400, 10, 420, 100],
        [401, 10, 420, 100],
        [10, -20, 100, -1],
        [10, -20, 100, 0],
        [10, 200, 100, 220],
        [10, 201, 100, 220],
        [-20, -20, 0, 0],
        [400, 200, 420, 220],
    ])(
        "rejects padding-only rectangle (%i,%i) to (%i,%i)",
        (x0, y0, x1, y1) => {
            const start = { x: x0 / 400, y: y0 / 200 };
            const end = { x: x1 / 400, y: y1 / 200 };

            expect(
                normalizedImageArea(start, end, 400, 200),
            ).toBeNull();

            expect(
                normalizedImageArea(end, start, 400, 200),
            ).toBeNull();
        },
    );

    it.each([
        [8, 8, 24, 24],
        [8, 24, 24, 24],
        [8, 60, 24, 60],
        [60, 8, 60, 24],
        [20, 20, 24, 24],
        [23, 8, 25, 24],
        [8, 23, 24, 25],
        [8, 24.5, 24, 24.5],
    ])(
        "expands only short axes of %s by %s",
        (w, h, width, height) => {
            const rect = Object.freeze(
                createArea(w, h)!,
            );

            expect(
                imageAreaTargetSize(rect, 400, 200),
            ).toEqual({ width, height });
        },
    );

    it("recalculates the hit area without resizing the decision", () => {
        const rect = Object.freeze({
            x0: 0.8,
            y0: 0.5,
            x1: 0.86,
            y1: 0.62,
        });

        expect(
            imageAreaTargetSize(rect, 400, 200),
        ).toBeNull();

        expect(
            imageAreaTargetSize(rect, 800, 400),
        ).toBeNull();

        expect(
            imageAreaTargetSize(rect, 200, 100),
        ).toEqual({
            width: 24,
            height: 24,
        });

        expect(
            imageAreaTargetSize(rect, 0, 100),
        ).toBeNull();
    });

    it("accepts the exact minimum away from the image origin", () => {
        const result = normalizedImageArea(
            { x: 0.25, y: 0.25 },
            {
                x: 0.25 + 8 / renderedWidth,
                y: 0.25 + 8 / renderedHeight,
            },
            renderedWidth,
            renderedHeight,
        );

        expect(result).not.toBeNull();
    });

    it("accepts drawing in reverse directions", () => {
        const result = normalizedImageArea(
            { x: 0.5, y: 0.5 },
            {
                x: 0.5 - 8 / renderedWidth,
                y: 0.5 - 8 / renderedHeight,
            },
            renderedWidth,
            renderedHeight,
        );

        expect(result).not.toBeNull();
        expect(result!.x0).toBeLessThan(result!.x1);
        expect(result!.y0).toBeLessThan(result!.y1);
    });

    it("allows smaller draft rectangles before completion", () => {
        const result = normalizedImageArea(
            { x: 0, y: 0 },
            { x: 0.01, y: 0.01 },
            1,
            1,
            0,
        );

        expect(result).not.toBeNull();
    });

    it("still rejects zero-sized draft rectangles", () => {
        expect(
            normalizedImageArea(
                { x: 0.5, y: 0.5 },
                { x: 0.5, y: 0.5 },
                1,
                1,
                0,
            ),
        ).toBeNull();
    });

    it("validates minimum dimensions against rendered CSS pixels", () => {
        const start = { x: 0, y: 0 };
        const end = { x: 0.02, y: 0.04 };

        expect(
            normalizedImageArea(start, end, 400, 200),
        ).not.toBeNull();

        expect(
            normalizedImageArea(start, end, 200, 100),
        ).toBeNull();
    });

    it("preserves normalized coordinates without enlarging the area", () => {
        const start = { x: 0.1, y: 0.2 };
        const end = { x: 0.5, y: 0.6 };

        expect(
            normalizedImageArea(start, end, 400, 200),
        ).toEqual({
            x0: 0.1,
            y0: 0.2,
            x1: 0.5,
            y1: 0.6,
        });
    });
});
