// @vitest-environment jsdom

import { renderHook, act } from "@testing-library/react";
import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    getRedactionRemoveMenuPosition,
    useRedactionRemoveMenuPosition,
} from "../features/documents/review/useRedactionRemoveMenuPosition";

const menu = {
    width: 180,
    height: 48,
};

const desktop = {
    width: 1280,
    height: 800,
};

const mobile = {
    width: 320,
    height: 640,
};

describe("getRedactionRemoveMenuPosition", () => {
    it("preserves the original cursor position when space is available", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 100, y: 200 },
                menu,
                desktop,
            ),
        ).toEqual({
            left: 100,
            top: 200,
        });
    });

    it("opens to the left near the right edge on desktop", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 1200, y: 200 },
                menu,
                desktop,
            ),
        ).toEqual({
            left: 1020,
            top: 200,
        });
    });

    it("opens to the left on a narrow viewport", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 280, y: 200 },
                menu,
                mobile,
            ),
        ).toEqual({
            left: 100,
            top: 200,
        });
    });

    it("still opens to the right on mobile when space is available", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 30, y: 200 },
                menu,
                mobile,
            ),
        ).toEqual({
            left: 30,
            top: 200,
        });
    });

    it("clamps horizontally when neither side fits", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 160, y: 200 },
                menu,
                mobile,
            ),
        ).toEqual({
            left: 132,
            top: 200,
        });
    });

    it("opens upwards near the bottom of the viewport", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 100, y: 780 },
                menu,
                desktop,
            ),
        ).toEqual({
            left: 100,
            top: 732,
        });
    });

    it("opens to the left and upwards near the bottom-right corner", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 300, y: 620 },
                menu,
                mobile,
            ),
        ).toEqual({
            left: 120,
            top: 572,
        });
    });

    it("preserves the minimum left and top gutter", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 0, y: 0 },
                menu,
                desktop,
            ),
        ).toEqual({
            left: 8,
            top: 8,
        });
    });

    it("positions a menu that fills the available viewport width", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 160, y: 200 },
                { width: 304, height: 48 },
                mobile,
            ),
        ).toEqual({
            left: 8,
            top: 200,
        });
    });

    it("clamps vertically when neither direction fits", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 30, y: 50 },
                { width: 180, height: 80 },
                { width: 320, height: 100 },
            ),
        ).toEqual({
            left: 30,
            top: 12,
        });
    });

    it("keeps the preferred position at the exact right-fit boundary", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 132, y: 200 },
                menu,
                mobile,
            ),
        ).toEqual({
            left: 132,
            top: 200,
        });
    });

    it("flips immediately after the right-fit boundary", () => {
        expect(
            getRedactionRemoveMenuPosition(
                { x: 1093, y: 200 },
                menu,
                desktop,
            ),
        ).toEqual({
            left: 913,
            top: 200,
        });
    });

    it("keeps the menu within viewport bounds across many anchor positions", () => {
        for (let x = 0; x <= mobile.width; x += 8) {
            for (let y = 0; y <= mobile.height; y += 16) {
                const position =
                    getRedactionRemoveMenuPosition(
                        { x, y },
                        menu,
                        mobile,
                    );

                expect(position.left).toBeGreaterThanOrEqual(8);
                expect(position.top).toBeGreaterThanOrEqual(8);

                expect(position.left + menu.width)
                    .toBeLessThanOrEqual(mobile.width - 8);

                expect(position.top + menu.height)
                    .toBeLessThanOrEqual(mobile.height - 8);
            }
        }
    });
});

describe("useRedactionRemoveMenuPosition", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    function setupMenu() {
        const button = document.createElement("button");

        vi.spyOn(
            button,
            "getBoundingClientRect",
        ).mockReturnValue({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 180,
            bottom: 48,
            width: 180,
            height: 48,
            toJSON: () => ({}),
        } as DOMRect);

        const viewportWidth = vi.spyOn(
            document.documentElement,
            "clientWidth",
            "get",
        ).mockReturnValue(1280);

        vi.spyOn(
            document.documentElement,
            "clientHeight",
            "get",
        ).mockReturnValue(800);

        return {
            button,
            ref: { current: button },
            viewportWidth,
        };
    }

    it("positions the menu using its measured dimensions", () => {
        const { button, ref } = setupMenu();

        const anchor = { x: 1200, y: 200 };

        const { unmount } = renderHook(() =>
            useRedactionRemoveMenuPosition(ref, anchor),
        );

        expect(
            button.style.getPropertyValue("--jr-remove-menu-x"),
        ).toBe("1020px");

        expect(
            button.style.getPropertyValue("--jr-remove-menu-y"),
        ).toBe("200px");

        unmount();
    });

    it("recalculates the position when the viewport changes", () => {
        const { button, ref, viewportWidth } = setupMenu();

        const anchor = { x: 280, y: 200 };

        const { unmount } = renderHook(() =>
            useRedactionRemoveMenuPosition(ref, anchor),
        );

        expect(
            button.style.getPropertyValue("--jr-remove-menu-x"),
        ).toBe("280px");

        viewportWidth.mockReturnValue(320);

        act(() => {
            window.dispatchEvent(new Event("resize"));
        });

        expect(
            button.style.getPropertyValue("--jr-remove-menu-x"),
        ).toBe("100px");

        unmount();
    });

    it("repositions when a new redaction is right-clicked", () => {
        const { button, ref } = setupMenu();

        const { rerender, unmount } = renderHook(
            ({ anchor }) =>
                useRedactionRemoveMenuPosition(ref, anchor),
            {
                initialProps: {
                    anchor: { x: 100, y: 200 },
                },
            },
        );

        rerender({
            anchor: { x: 1200, y: 780 },
        });

        expect(
            button.style.getPropertyValue("--jr-remove-menu-x"),
        ).toBe("1020px");

        expect(
            button.style.getPropertyValue("--jr-remove-menu-y"),
        ).toBe("732px");

        unmount();
    });

    it("cleans up the positioning properties when unmounted", () => {
        const { button, ref } = setupMenu();

        const anchor = { x: 1200, y: 200 };

        const { unmount } = renderHook(() =>
            useRedactionRemoveMenuPosition(ref, anchor),
        );

        unmount();

        expect(
            button.style.getPropertyValue("--jr-remove-menu-x"),
        ).toBe("");

        expect(
            button.style.getPropertyValue("--jr-remove-menu-y"),
        ).toBe("");
    });

    it("does nothing when the menu is closed", () => {
        const { button, ref } = setupMenu();

        const { unmount } = renderHook(() =>
            useRedactionRemoveMenuPosition(ref, null),
        );

        expect(
            button.style.getPropertyValue("--jr-remove-menu-x"),
        ).toBe("");

        unmount();
    });
});
