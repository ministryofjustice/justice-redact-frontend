import {
    describe,
    expect,
    it,
} from "vitest";

import {
    buildUndersizedDraftGeometry,
} from "../app/review/undersizedDraftGeometry";

function geometryAt(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
) {
    const geometry = buildUndersizedDraftGeometry(
        {
            x0: x0 / 256,
            y0: y0 / 128,
            x1: x1 / 256,
            y1: y1 / 128,
        },
        256,
        128,
    );

    if (!geometry) {
        throw new Error(
            "Expected valid decorative geometry.",
        );
    }

    return geometry;
}

function commands(path: string): string[] {
    return path.match(/M[^M]+/g)
        ?.map(command => command.trim()) ?? [];
}

describe("Undersized draft decorative geometry", () => {
    it("renders four independent fixed-length corners", () => {
        const geometry = geometryAt(23, 30, 101, 46);

        expect(commands(geometry.cornerPath)).toEqual([
            "M 23 35 V 30 H 28",
            "M 96 30 H 101 V 35",
            "M 23 41 V 46 H 28",
            "M 96 46 H 101 V 41",
        ]);

        expect(geometry.width).toBe(78);
        expect(geometry.height).toBe(16);
    });

    it("anchors 12px horizontal dashes with 4px gaps to fixed image coordinates", () => {
        const geometry = geometryAt(23, 30, 101, 46);

        expect(commands(geometry.dashPath)).toEqual([
            "M 32 30 H 44",
            "M 32 46 H 44",
            "M 48 30 H 60",
            "M 48 46 H 60",
            "M 64 30 H 76",
            "M 64 46 H 76",
            "M 80 30 H 92",
            "M 80 46 H 92",
        ]);
    });

    it("progressively reveals a partial dash without repositioning existing dashes", () => {
        const initial = geometryAt(23, 30, 101, 46);
        const partial = geometryAt(23, 30, 107, 46);
        const complete = geometryAt(23, 30, 117, 46);

        const originalCommands =
            commands(initial.dashPath);

        expect(originalCommands).toHaveLength(8);

        expect(commands(partial.dashPath)).toEqual([
            ...originalCommands,
            "M 96 30 H 98",
            "M 96 46 H 98",
        ]);

        expect(commands(complete.dashPath)).toEqual([
            ...originalCommands,
            "M 96 30 H 108",
            "M 96 46 H 108",
        ]);

        // Contracting restores the previous pattern.
        expect(
            geometryAt(23, 30, 101, 46).dashPath,
        ).toBe(initial.dashPath);
    });

    it("does not reposition existing dashes when expanding leftwards", () => {
        const initial = geometryAt(23, 30, 101, 46);
        const expanded = geometryAt(7, 30, 101, 46);

        expect(commands(expanded.dashPath)).toEqual([
            "M 16 30 H 28",
            "M 16 46 H 28",
            ...commands(initial.dashPath),
        ]);
    });

    it("does not reposition existing dashes when expanding upwards", () => {
        const initial = geometryAt(30, 23, 46, 101);
        const expanded = geometryAt(30, 7, 46, 101);

        expect(commands(expanded.dashPath)).toEqual([
            "M 30 16 V 28",
            "M 46 16 V 28",
            ...commands(initial.dashPath),
        ]);
    });

    it("keeps both opposite edges aligned to the same dash pattern", () => {
        const geometry = geometryAt(30, 23, 46, 101);

        expect(commands(geometry.dashPath)).toEqual([
            "M 30 32 V 44",
            "M 46 32 V 44",
            "M 30 48 V 60",
            "M 46 48 V 60",
            "M 30 64 V 76",
            "M 46 64 V 76",
            "M 30 80 V 92",
            "M 46 80 V 92",
        ]);
    });

    it("shortens corners when the rectangle is extremely small", () => {
        const geometry = geometryAt(20, 30, 24, 32);

        expect(commands(geometry.cornerPath)).toEqual([
            "M 20 31 V 30 H 22",
            "M 22 30 H 24 V 31",
            "M 20 31 V 32 H 22",
            "M 22 32 H 24 V 31",
        ]);

        expect(geometry.dashPath).toBe("");
    });

    it("preserves a genuine horizontal line with fixed ends", () => {
        const geometry = geometryAt(23, 30, 101, 30);

        expect(geometry.height).toBe(0);

        expect(commands(geometry.cornerPath)).toEqual([
            "M 23 30 H 28",
            "M 96 30 H 101",
        ]);

        expect(commands(geometry.dashPath)).toEqual([
            "M 32 30 H 44",
            "M 48 30 H 60",
            "M 64 30 H 76",
            "M 80 30 H 92",
        ]);
    });

    it("preserves a genuine vertical line with fixed ends", () => {
        const geometry = geometryAt(30, 23, 30, 101);

        expect(geometry.width).toBe(0);

        expect(commands(geometry.cornerPath)).toEqual([
            "M 30 23 V 28",
            "M 30 96 V 101",
        ]);

        expect(commands(geometry.dashPath)).toEqual([
            "M 30 32 V 44",
            "M 30 48 V 60",
            "M 30 64 V 76",
            "M 30 80 V 92",
        ]);
    });

    it("retains fixed CSS-pixel corner lengths after image resizing", () => {
        const rect = {
            x0: 0.125,
            y0: 0.25,
            x1: 0.5,
            y1: 0.5,
        };

        const before = JSON.stringify(rect);

        const original = buildUndersizedDraftGeometry(
            rect,
            256,
            128,
        )!;

        const resized = buildUndersizedDraftGeometry(
            rect,
            512,
            256,
        )!;

        expect(original.width).toBe(96);
        expect(original.height).toBe(32);

        expect(resized.width).toBe(192);
        expect(resized.height).toBe(64);

        expect(
            commands(original.cornerPath)[0],
        ).toBe(
            "M 32 37 V 32 H 37",
        );

        expect(
            commands(resized.cornerPath)[0],
        ).toBe(
            "M 64 69 V 64 H 69",
        );

        expect(JSON.stringify(rect)).toBe(before);
    });

    it("rejects zero-sized drafts", () => {
        expect(
            buildUndersizedDraftGeometry(
                {
                    x0: 0.5,
                    y0: 0.5,
                    x1: 0.5,
                    y1: 0.5,
                },
                400,
                200,
            ),
        ).toBeNull();
    });

    it("rejects invalid surface measurements and rectangle coordinates", () => {
        const rect = {
            x0: 0.1,
            y0: 0.1,
            x1: 0.2,
            y1: 0.2,
        };

        expect(
            buildUndersizedDraftGeometry(
                rect,
                0,
                200,
            ),
        ).toBeNull();

        expect(
            buildUndersizedDraftGeometry(
                rect,
                400,
                Number.NaN,
            ),
        ).toBeNull();

        expect(
            buildUndersizedDraftGeometry(
                {
                    ...rect,
                    x1: 1.2,
                },
                400,
                200,
            ),
        ).toBeNull();

        expect(
            buildUndersizedDraftGeometry(
                {
                    ...rect,
                    x0: 0.9,
                },
                400,
                200,
            ),
        ).toBeNull();
    });
});
