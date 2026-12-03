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

function horizontalCommands(path: string): string[] {
    return commands(path).filter(command => command.includes(" H "));
}

function verticalCommands(path: string): string[] {
    return commands(path).filter(command => command.includes(" V "));
}

describe("Undersized draft decorative geometry", () => {
    it("renders four independent fixed-length corners", () => {
        const geometry = geometryAt(20, 30, 100, 50);

        expect(commands(geometry.cornerPath)).toEqual([
            "M 20 35 V 30 H 25",
            "M 95 30 H 100 V 35",
            "M 20 45 V 50 H 25",
            "M 95 50 H 100 V 45",
        ]);

        expect(geometry.width).toBe(80);
        expect(geometry.height).toBe(20);
    });

    it("anchors horizontal dashes to fixed image coordinates", () => {
        const geometry = geometryAt(20, 30, 100, 50);

        expect(horizontalCommands(geometry.dashPath)).toEqual([
            "M 32 30 H 44",
            "M 32 50 H 44",
            "M 48 30 H 60",
            "M 48 50 H 60",
            "M 64 30 H 76",
            "M 64 50 H 76",
            "M 80 30 H 91",
            "M 80 50 H 91",
        ]);

        expect(verticalCommands(geometry.dashPath)).toEqual([
            "M 20 39 V 41",
            "M 100 39 V 41",
        ]);
    });

    it("progressively reveals a partial dash without repositioning existing dashes", () => {
        // Begin at a complete dash boundary.
        const initial = geometryAt(20, 30, 101, 50);
        const partial = geometryAt(20, 30, 109, 50);
        const complete = geometryAt(20, 30, 117, 50);

        const originalCommands =
            horizontalCommands(initial.dashPath);

        expect(originalCommands).toHaveLength(8);

        expect(horizontalCommands(partial.dashPath)).toEqual([
            ...originalCommands,
            "M 96 30 H 100",
            "M 96 50 H 100",
        ]);

        expect(horizontalCommands(complete.dashPath)).toEqual([
            ...originalCommands,
            "M 96 30 H 108",
            "M 96 50 H 108",
        ]);
    });

    it("does not reposition existing dashes when expanding leftwards", () => {
        const initial = geometryAt(20, 30, 100, 50);
        const expanded = geometryAt(8, 30, 100, 50);

        expect(horizontalCommands(expanded.dashPath)).toEqual([
            "M 17 30 H 28",
            "M 17 50 H 28",
            ...horizontalCommands(initial.dashPath),
        ]);
    });

    it("does not reposition existing dashes when expanding upwards", () => {
        const initial = geometryAt(20, 20, 40, 100);
        const expanded = geometryAt(20, 8, 40, 100);

        expect(verticalCommands(expanded.dashPath)).toEqual([
            "M 20 17 V 28",
            "M 40 17 V 28",
            ...verticalCommands(initial.dashPath),
        ]);
    });

    it("keeps both opposite edges aligned to the same dash pattern", () => {
        const geometry = geometryAt(20, 20, 40, 100);

        expect(verticalCommands(geometry.dashPath)).toEqual([
            "M 20 32 V 44",
            "M 40 32 V 44",
            "M 20 48 V 60",
            "M 40 48 V 60",
            "M 20 64 V 76",
            "M 40 64 V 76",
            "M 20 80 V 91",
            "M 40 80 V 91",
        ]);

        expect(horizontalCommands(geometry.dashPath)).toEqual([]);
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
        const geometry = geometryAt(20, 30, 100, 30);

        expect(geometry.height).toBe(0);

        expect(commands(geometry.cornerPath)).toEqual([
            "M 20 30 H 25",
            "M 95 30 H 100",
        ]);

        expect(commands(geometry.dashPath)).toEqual([
            "M 32 30 H 44",
            "M 48 30 H 60",
            "M 64 30 H 76",
            "M 80 30 H 91",
        ]);
    });

    it("preserves a genuine vertical line with fixed ends", () => {
        const geometry = geometryAt(20, 20, 20, 100);

        expect(geometry.width).toBe(0);

        expect(commands(geometry.cornerPath)).toEqual([
            "M 20 20 V 25",
            "M 20 95 V 100",
        ]);

        expect(commands(geometry.dashPath)).toEqual([
            "M 20 32 V 44",
            "M 20 48 V 60",
            "M 20 64 V 76",
            "M 20 80 V 91",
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

        // The normalized redaction geometry is not mutated.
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
