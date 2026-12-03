import { describe, expect, it } from "vitest";

import {
    imageDisplayWidths,
    MAX_IMAGE_WIDTH_PX,
    MIN_IMAGE_DISPLAY_SIZE_PX,
} from "../app/review/imageAreaGeometry";

describe("Responsive image display sizing", () => {
    it("retains the agreed display size thresholds", () => {
        expect(MIN_IMAGE_DISPLAY_SIZE_PX).toBe(260);
        expect(MAX_IMAGE_WIDTH_PX).toBe(940);
    });

    it.each([
        // Original width, original height,
        // preferred width, minimum responsive width.
        [800, 400, 800, 520],
        [600, 400, 600, 390],
        [400, 800, 400, 260],
        [500, 500, 500, 260],
        [260, 260, 260, 260],
        [400, 260, 400, 400],
        [260, 400, 260, 260],
        [100, 200, 130, 130],
        [200, 100, 260, 260],
        [150, 150, 260, 260],
        [200, 250, 208, 208],
        [250, 200, 260, 260],
        [400, 200, 520, 520],
        [200, 400, 260, 260],
        [800, 100, 940, 940],
        [2000, 1000, 940, 520],
        [1000, 2000, 940, 260],
    ])(
        "sizes a %spx by %spx image to preferred %spx and minimum %spx",
        (
            width,
            height,
            expectedPreferredWidth,
            expectedMinimumWidth,
        ) => {
            const result = imageDisplayWidths(width, height);

            expect(result.preferredWidth).toBeCloseTo(
                expectedPreferredWidth,
                8,
            );

            expect(result.minimumWidth).toBeCloseTo(
                expectedMinimumWidth,
                8,
            );

            expect(result.minimumWidth).toBeLessThanOrEqual(
                result.preferredWidth,
            );

            expect(result.preferredWidth).toBeLessThanOrEqual(
                MAX_IMAGE_WIDTH_PX,
            );
        },
    );

    it("preserves fallback image dimensions", () => {
        expect(
            imageDisplayWidths(200, 150, false),
        ).toEqual({
            preferredWidth: 200,
            minimumWidth: 200,
        });
    });

    it.each([
        [0, 400],
        [400, 0],
        [-100, 400],
        [400, -100],
        [Number.NaN, 400],
        [400, Number.POSITIVE_INFINITY],
    ])(
        "safely handles invalid image dimensions %s by %s",
        (width, height) => {
            expect(
                imageDisplayWidths(width, height),
            ).toEqual({
                preferredWidth: 200,
                minimumWidth: 200,
            });
        },
    );

    it("maintains the original aspect ratio at the responsive minimum", () => {
        const width = 800;
        const height = 400;

        const { minimumWidth } = imageDisplayWidths(
            width,
            height,
        );

        const minimumHeight = minimumWidth * height / width;

        expect(minimumWidth).toBe(520);
        expect(minimumHeight).toBe(260);

        expect(minimumWidth / minimumHeight).toBe(
            width / height,
        );
    });
});
