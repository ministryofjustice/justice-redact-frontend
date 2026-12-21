// @vitest-environment jsdom

import { useRef, useState } from "react";

import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";

import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import ImageRedactionFrame from "../app/review/components/ImageRedactionFrame";

import {
    addNumberedImageArea,
    imageAreaCounterKey,
} from "../app/review/imageAreaNumbering";

import type {
    NumberedReviewState,
} from "../app/review/imageAreaNumbering";

import type {
    ImageAreaRect,
    ManualImageAreaDecision,
    ReviewImage,
} from "../app/review/types";

afterEach(cleanup);

const image: ReviewImage = {
    imageId: "image-1",
    imageRecordId: null,
    imageUrl: "/preview.png",
    alt: "Case image",
    bbox: {
        x0: 0,
        y0: 0,
        x1: 300,
        y1: 150,
    },
};

const firstArea: ManualImageAreaDecision = {
    id: "area-1",
    documentId: "document-1",
    kind: "image_area",
    pageNumber: 1,
    imageId: "image-1",
    areaId: "area-1",
    areaNumber: 1,
    rect: {
        x0: 0.1,
        y0: 0.2,
        x1: 0.5,
        y1: 0.6,
    },
};

const secondArea: ManualImageAreaDecision = {
    ...firstArea,
    id: "area-2",
    areaId: "area-2",
    areaNumber: 2,
    rect: {
        x0: 0.3,
        y0: 0.4,
        x1: 0.8,
        y1: 0.9,
    },
};

function prepareSurface(container: HTMLElement) {
    const surface = container.querySelector(
        ".jr-review-image-frame",
    ) as HTMLDivElement;

    Object.defineProperty(surface, "getBoundingClientRect", {
        configurable: true,
        value: () => ({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 400,
            bottom: 200,
            width: 400,
            height: 200,
        }),
    });

    fireEvent.load(container.querySelector("img")!);

    return surface;
}

function Harness({
    initialAreas = [],
    initialCounter = 0,
    initialWhole = false,
    preview = false,
    redact = true,
    onAdd = vi.fn(),
    onRemove = vi.fn(),
}: {
    initialAreas?: ManualImageAreaDecision[];
    initialCounter?: number;
    initialWhole?: boolean;
    preview?: boolean;
    redact?: boolean;
    onAdd?: (
        pageNumber: number,
        imageId: string,
        rect: ImageAreaRect,
    ) => void;
    onRemove?: (
        pageNumber: number,
        imageId: string,
        areaId: string,
    ) => void;
}) {
    const lastAllocated = initialAreas.reduce(
        (maximum, area) => Math.max(maximum, area.areaNumber),
        initialCounter,
    );

    const [state, setState] = useState<NumberedReviewState>({
        manualSelections: initialAreas,
        imageAreaCounters: lastAllocated > 0
            ? { [imageAreaCounterKey(1, image.imageId)]: lastAllocated }
            : {},
    });

    const areas = state.manualSelections.filter(
        (decision): decision is ManualImageAreaDecision =>
            decision.kind === "image_area",
    );

    const [whole, setWhole] = useState(initialWhole);
    const nextId = useRef(lastAllocated + 1);

    return (
        <ImageRedactionFrame
            image={image}
            pageNumber={1}
            imageNumber={1}
            isPreviewMode={preview}
            isRedactMode={redact}
            isManuallyRedacted={whole}
            areas={areas}
            onToggle={() => setWhole(previous => !previous)}
            onAddArea={(pageNumber, imageId, rect) => {
                onAdd(pageNumber, imageId, rect);

                const id = `area-${nextId.current++}`;

                setState(previous =>
                    addNumberedImageArea(previous, {
                        areaId: id,
                        documentId: "document-1",
                        pageNumber,
                        imageId,
                        rect,
                    }),
                );

                return id;
            }}
            onRemoveArea={(pageNumber, imageId, areaId) => {
                onRemove(pageNumber, imageId, areaId);

                setState(previous => ({
                    ...previous,
                    manualSelections: previous.manualSelections.filter(
                        area =>
                            area.kind !== "image_area" ||
                            area.areaId !== areaId,
                    ),
                }));
            }}
        />
    );
}

function removeButton() {
    return screen.getByRole("button", {
        name: "Remove redaction",
    }) as HTMLButtonElement;
}

function areaButton(number: number) {
    return screen.getByRole("button", {
        name: `Redaction area ${number}`,
    }) as HTMLButtonElement;
}

function pointerClick(
    target: HTMLElement,
    x: number,
    y: number,
) {
    const event = {
        button: 0,
        clientX: x,
        clientY: y,
        pointerId: 1,
        isPrimary: true,
    };

    fireEvent.pointerDown(target, event);
    fireEvent.pointerUp(target, event);
}

describe("Design-aligned image-area editor", () => {
    it("renders the required image heading and controls", () => {
        const { container } = render(<Harness />);

        const heading = screen.getByRole("heading", {
            name: "Image 1",
            level: 2,
        });

        const img = container.querySelector("img");

        expect(img?.getAttribute("aria-labelledby")).toBe(
            heading.id,
        );

        // Whole-image redaction requires a successfully
        // loaded image preview.

        fireEvent.load(
            document.querySelector<HTMLImageElement>(
                "img.jr-review-image",
            )!,
        );


        expect(
            screen.getByText("How to redact areas of the image"),
        ).toBeTruthy();

        expect(
            container.querySelector("details")?.open,
        ).toBe(false);
    });

    it("does not allow drawing before the image has loaded", () => {
        const { container } = render(<Harness />);

        const surface = container.querySelector(
            ".jr-review-image-frame",
        ) as HTMLDivElement;

        expect(surface.getAttribute("aria-disabled")).toBe("true");

        prepareSurface(container);

        expect(surface.getAttribute("aria-disabled")).toBe("false");
    });

    it("creates an area after exactly two corner clicks", () => {
        const onAdd = vi.fn();

        const { container } = render(<Harness onAdd={onAdd} />);
        const surface = prepareSurface(container);

        pointerClick(surface, 40, 40);

        expect(onAdd).not.toHaveBeenCalled();

        pointerClick(surface, 200, 120);

        expect(onAdd).toHaveBeenCalledTimes(1);

        expect(onAdd).toHaveBeenCalledWith(
            1,
            "image-1",
            {
                x0: 0.1,
                y0: 0.2,
                x1: 0.5,
                y1: 0.6,
            },
        );

        expect(areaButton(1).getAttribute("aria-expanded")).toBe(
            "false",
        );

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 1 created.",
        );
    });

    it("does not render the SVG crosshair for mouse movement", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        const bounds = surface.getBoundingClientRect();

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "mouse",
            clientX: bounds.left + 50,
            clientY: bounds.top + 50,
        });

        expect(
            container.querySelector(".jr-image-area-crosshair"),
        ).toBeNull();
    });


    it("renders independent corners and image-anchored dashes for an undersized rectangle", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        pointerClick(surface, 40, 40);

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "mouse",
            clientX: 140,
            clientY: 46,
        });

        const draft = container.querySelector(
            ".jr-image-area-draft--too-small",
        );

        expect(draft).not.toBeNull();

        expect(draft?.getAttribute("viewBox")).toBe(
            "0 0 400 200",
        );

        expect(draft?.getAttribute("aria-hidden")).toBe(
            "true",
        );

        expect(draft?.getAttribute("focusable")).toBe(
            "false",
        );

        const corners = draft?.querySelector(
            ".jr-image-area-draft__corners",
        );

        const dashes = draft?.querySelector(
            ".jr-image-area-draft__dashes",
        );

        const background = draft?.querySelector(
            ".jr-image-area-draft__background",
        );

        const inner = draft?.querySelector(
            ".jr-image-area-draft__inner rect",
        );

        expect(corners).not.toBeNull();
        expect(dashes).not.toBeNull();
        expect(background).not.toBeNull();
        expect(inner).not.toBeNull();

        expect(
            corners?.getAttribute("d"),
        ).toContain(
            "M 40 43 V 40 H 45",
        );

        expect(
            corners?.getAttribute("d"),
        ).toContain(
            "M 135 40 H 140 V 43",
        );

        expect(
            dashes?.getAttribute("d"),
        ).toContain(
            "M 64 40 H 76",
        );

        expect(
            Number(inner?.getAttribute("width")),
        ).toBeCloseTo(100);

        expect(
            Number(inner?.getAttribute("height")),
        ).toBeCloseTo(6);

        expect(onAdd).not.toHaveBeenCalled();
    });

    it("retains existing dash positions while extending an undersized draft", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        pointerClick(surface, 40, 40);

        function moveTo(x: number) {
            fireEvent.pointerMove(surface, {
                pointerId: 1,
                pointerType: "mouse",
                clientX: x,
                clientY: 46,
            });

            const path = container.querySelector(
                ".jr-image-area-draft__dashes",
            )?.getAttribute("d") ?? "";

            return path.match(/M[^M]+/g)
                ?.map(command => command.trim()) ?? [];
        }

        const initial = moveTo(136);
        const expanded = moveTo(152);

        // Separate horizontal and vertical segments.
        // Horizontal expansion must not reposition
        // existing dashes along the horizontal edges.
        const initialHorizontal = initial.filter(
            command => command.includes(" H "),
        );

        const expandedHorizontal = expanded.filter(
            command => command.includes(" H "),
        );

        const initialVertical = initial.filter(
            command => command.includes(" V "),
        );

        const expandedVertical = expanded.filter(
            command => command.includes(" V "),
        );

        // Existing horizontal segments remain anchored
        // to their original image coordinates.
        expect(initialHorizontal).toEqual([
            "M 49 40 H 60",
            "M 49 46 H 60",
            "M 64 40 H 76",
            "M 64 46 H 76",
            "M 80 40 H 92",
            "M 80 46 H 92",
            "M 96 40 H 108",
            "M 96 46 H 108",
            "M 112 40 H 124",
            "M 112 46 H 124",
        ]);

        // Expansion progressively reveals another
        // dash on each horizontal edge.
        expect(expandedHorizontal).toEqual([
            ...initialHorizontal,
            "M 128 40 H 140",
            "M 128 46 H 140",
        ]);

        // Six pixels leave no space between the vertical corners.
        expect(initialVertical).toEqual([]);
        expect(expandedVertical).toEqual([]);

        expect(expanded.length).toBeGreaterThan(
            initial.length,
        );

        // Shrinking restores the previous pattern exactly.
        expect(moveTo(136)).toEqual(initial);
    });

    it("renders a genuine keyboard draft line without a rectangular background", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        act(() => surface.focus());

        fireEvent.keyDown(surface, {
            key: "Enter",
        });

        fireEvent.keyDown(surface, {
            key: "ArrowRight",
        });

        const draft = container.querySelector(
            ".jr-image-area-draft--too-small",
        );

        expect(draft).not.toBeNull();

        expect(
            draft?.querySelector("rect"),
        ).toBeNull();

        const line = draft?.querySelector(
            ".jr-image-area-draft__inner line",
        );

        expect(line).not.toBeNull();

        expect(
            Number(line?.getAttribute("x1")),
        ).toBeCloseTo(200);

        expect(
            Number(line?.getAttribute("x2")),
        ).toBeCloseTo(240);

        expect(
            Number(line?.getAttribute("y1")),
        ).toBeCloseTo(100);

        expect(
            Number(line?.getAttribute("y2")),
        ).toBeCloseTo(100);

        expect(
            draft?.querySelector(
                ".jr-image-area-draft__corners",
            ),
        ).not.toBeNull();

        expect(
            container.querySelector(
                '.jr-image-area-crosshair[data-drawing="true"]',
            ),
        ).not.toBeNull();

        fireEvent.keyDown(surface, {
            key: "Escape",
        });

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small",
            ),
        ).toBeNull();
    });

    it("updates the draft SVG when image dimensions change without changing validity", () => {
        const originalObserver = Object.getOwnPropertyDescriptor(
            globalThis,
            "ResizeObserver",
        );

        let notifyResize: (() => void) | undefined;

        class MockResizeObserver {
            constructor(callback: ResizeObserverCallback) {
                notifyResize = () => callback(
                    [],
                    this as unknown as ResizeObserver,
                );
            }

            observe() {}
            unobserve() {}
            disconnect() {}
        }

        Object.defineProperty(globalThis, "ResizeObserver", {
            configurable: true,
            writable: true,
            value: MockResizeObserver,
        });

        try {
            const { container, unmount } = render(
                <Harness />,
            );

            const surface = prepareSurface(container);

            pointerClick(surface, 40, 40);

            fireEvent.pointerMove(surface, {
                pointerId: 1,
                pointerType: "mouse",
                clientX: 140,
                clientY: 43,
            });

            const getDraft = () => container.querySelector(
                ".jr-image-area-draft--too-small",
            );

            expect(getDraft()?.getAttribute("viewBox")).toBe(
                "0 0 400 200",
            );

            expect(notifyResize).toBeDefined();

            Object.defineProperty(
                surface,
                "getBoundingClientRect",
                {
                    configurable: true,
                    value: () => ({
                        x: 0,
                        y: 0,
                        left: 0,
                        top: 0,
                        right: 800,
                        bottom: 400,
                        width: 800,
                        height: 400,
                    }),
                },
            );

            act(() => {
                notifyResize?.();
            });

            // The rectangle is still undersized because
            // its height has increased from 3px to 6px.
            expect(getDraft()).not.toBeNull();

            expect(getDraft()?.getAttribute("viewBox")).toBe(
                "0 0 800 400",
            );

            const inner = getDraft()?.querySelector(
                ".jr-image-area-draft__inner rect",
            );

            expect(
                Number(inner?.getAttribute("width")),
            ).toBeCloseTo(200);

            expect(
                Number(inner?.getAttribute("height")),
            ).toBeCloseTo(6);

            const corners = getDraft()?.querySelector(
                ".jr-image-area-draft__corners",
            )?.getAttribute("d");

            // The corner remains 5 CSS pixels long,
            // rather than doubling with the image.
            expect(corners).toContain(
                "M 80 83 V 80 H 85",
            );

            unmount();
        } finally {
            if (originalObserver) {
                Object.defineProperty(
                    globalThis,
                    "ResizeObserver",
                    originalObserver,
                );
            } else {
                Reflect.deleteProperty(
                    globalThis,
                    "ResizeObserver",
                );
            }
        }
    });

    it("clips white draft strokes to the exterior of the rectangle", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        pointerClick(surface, 40, 40);

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "mouse",
            clientX: 140,
            clientY: 46,
        });

        const draft = container.querySelector(
            ".jr-image-area-draft--too-small",
        );

        expect(draft).not.toBeNull();

        const clip = draft?.querySelector("clipPath");
        const clipGeometry = clip?.querySelector("path");

        expect(clip).not.toBeNull();
        expect(clip?.id).toBeTruthy();

        expect(
            clip?.getAttribute("clipPathUnits"),
        ).toBe("userSpaceOnUse");

        expect(
            clipGeometry?.getAttribute("clip-rule"),
        ).toBe("evenodd");

        // The exterior region includes the image boundary
        // and excludes the exact draft rectangle.
        expect(
            clipGeometry?.getAttribute("d"),
        ).toBe(
            "M -8 -8 H 408 V 208 H -8 Z " +
            "M 40 40 H 140 V 46 H 40 Z",
        );

        const outer = draft?.querySelector(
            ".jr-image-area-draft__outer",
        );

        const inner = draft?.querySelector(
            ".jr-image-area-draft__inner",
        );

        const background = draft?.querySelector(
            ".jr-image-area-draft__background",
        );

        expect(
            outer?.getAttribute("clip-path"),
        ).toBe(`url(#${clip?.id})`);

        // Both decorative white paths are clipped.
        expect(
            outer?.querySelector(
                ".jr-image-area-draft__corners",
            ),
        ).not.toBeNull();

        expect(
            outer?.querySelector(
                ".jr-image-area-draft__dashes",
            ),
        ).not.toBeNull();

        // Neither the dark border nor the background
        // should be clipped.
        expect(inner).not.toBeNull();
        expect(background).not.toBeNull();

        expect(
            inner?.hasAttribute("clip-path"),
        ).toBe(false);

        expect(
            background?.hasAttribute("clip-path"),
        ).toBe(false);
    });

    it("updates the exterior clip when the draft reaches an image boundary", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        pointerClick(surface, 40, 40);

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "mouse",
            clientX: 140,
            clientY: 46,
        });

        const initialClip = container.querySelector(
            ".jr-image-area-draft--too-small clipPath",
        );

        expect(initialClip).not.toBeNull();

        const clipId = initialClip?.id;

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "mouse",
            clientX: 400,
            clientY: 46,
        });

        const expandedClip = container.querySelector(
            ".jr-image-area-draft--too-small clipPath",
        );

        expect(expandedClip?.id).toBe(clipId);

        expect(
            expandedClip
                ?.querySelector("path")
                ?.getAttribute("d"),
        ).toBe(
            "M -8 -8 H 408 V 208 H -8 Z " +
            "M 40 40 H 400 V 46 H 40 Z",
        );

        // The exterior region still extends beyond
        // the image's right-hand boundary.
    });

    it("does not clip single-axis draft lines", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        act(() => surface.focus());

        fireEvent.keyDown(surface, {
            key: "Enter",
        });

        fireEvent.keyDown(surface, {
            key: "ArrowRight",
        });

        const draft = container.querySelector(
            ".jr-image-area-draft--too-small",
        );

        expect(draft).not.toBeNull();

        expect(
            draft?.querySelector("clipPath"),
        ).toBeNull();

        const outer = draft?.querySelector(
            ".jr-image-area-draft__outer",
        );

        expect(outer).not.toBeNull();

        expect(
            outer?.hasAttribute("clip-path"),
        ).toBe(false);

        expect(
            draft?.querySelector(
                ".jr-image-area-draft__inner line",
            ),
        ).not.toBeNull();
    });

    it("uses independent exterior clipping IDs for multiple images", () => {
        const { container } = render(
            <>
                <div data-testid="first-image">
                    <Harness />
                </div>
                <div data-testid="second-image">
                    <Harness />
                </div>
            </>,
        );

        const first = container.querySelector(
            '[data-testid="first-image"]',
        ) as HTMLElement;

        const second = container.querySelector(
            '[data-testid="second-image"]',
        ) as HTMLElement;

        const firstSurface = prepareSurface(first);
        const secondSurface = prepareSurface(second);

        // Use the pointer-move draft lifecycle without
        // transferring focus between image surfaces.
        for (const surface of [
            firstSurface,
            secondSurface,
        ]) {
            fireEvent.pointerDown(surface, {
                button: 0,
                pointerId: 1,
                isPrimary: true,
                clientX: 40,
                clientY: 40,
            });

            fireEvent.pointerMove(surface, {
                pointerId: 1,
                isPrimary: true,
                clientX: 140,
                clientY: 46,
            });
        }

        const firstClip = first.querySelector("clipPath");
        const secondClip = second.querySelector("clipPath");

        // Focus changes can cancel an unfinished draft.
        // If so, verify uniqueness across the two
        // independently mounted component instances.
        expect(secondClip?.id).toBeTruthy();

        const secondId = secondClip?.id;

        if (firstClip) {
            expect(firstClip.id).not.toBe(secondId);
        } else {
            pointerClick(firstSurface, 40, 40);

            fireEvent.pointerMove(firstSurface, {
                pointerId: 1,
                pointerType: "mouse",
                clientX: 140,
                clientY: 46,
            });

            const restoredFirstClip =
                first.querySelector("clipPath");

            expect(restoredFirstClip?.id).toBeTruthy();

            expect(
                restoredFirstClip?.id,
            ).not.toBe(secondId);
        }
    });

    it("renders an undersized draft during two-click drawing", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);
        const bounds = surface.getBoundingClientRect();

        const start = {
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            button: 0,
            clientX: bounds.left + 40,
            clientY: bounds.top + 40,
        };

        fireEvent.pointerDown(surface, start);
        fireEvent.pointerUp(surface, start);

        fireEvent.pointerMove(surface, {
            ...start,
            clientX: bounds.left + 60,
            clientY: bounds.top + 47,
        });

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small",
            ),
        ).not.toBeNull();

        expect(
            container.querySelector(".jr-image-area--draft"),
        ).toBeNull();

        expect(onAdd).not.toHaveBeenCalled();
    });

    it("changes an undersized draft to the valid orange state", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);
        const bounds = surface.getBoundingClientRect();

        const start = {
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            button: 0,
            clientX: bounds.left + 40,
            clientY: bounds.top + 40,
        };

        fireEvent.pointerDown(surface, start);
        fireEvent.pointerUp(surface, start);

        fireEvent.pointerMove(surface, {
            ...start,
            clientX: bounds.left + 60,
            clientY: bounds.top + 47,
        });

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small",
            ),
        ).not.toBeNull();

        fireEvent.pointerMove(surface, {
            ...start,
            clientX: bounds.left + 100,
            clientY: bounds.top + 100,
        });

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small",
            ),
        ).toBeNull();

        expect(
            container.querySelector(".jr-image-area--draft"),
        ).not.toBeNull();

        expect(onAdd).not.toHaveBeenCalled();
    });

    it("discards an undersized second click and starts a fresh area", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);
        const bounds = surface.getBoundingClientRect();

        function clickAt(x: number, y: number) {
            const event = {
                pointerId: 1,
                pointerType: "mouse",
                isPrimary: true,
                button: 0,
                clientX: bounds.left + x,
                clientY: bounds.top + y,
            };

            fireEvent.pointerDown(surface, event);
            fireEvent.pointerUp(surface, event);
        }

        clickAt(40, 40);
        clickAt(47, 48);

        expect(onAdd).not.toHaveBeenCalled();

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small",
            ),
        ).toBeNull();

        expect(
            container.querySelector(".jr-image-area--draft"),
        ).toBeNull();

        expect(
            container.querySelector(
                ".jr-review-image-area-overlay",
            )?.getAttribute("data-drawing"),
        ).toBe("false");

        // This must be a fresh first corner, rather than
        // the opposite corner of the rejected rectangle.
        clickAt(100, 80);

        expect(onAdd).not.toHaveBeenCalled();

        clickAt(160, 140);

        expect(onAdd).toHaveBeenCalledTimes(1);
    });

    it("discards an undersized drag without saving a decision", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);
        const bounds = surface.getBoundingClientRect();

        const start = {
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            button: 0,
            clientX: bounds.left + 40,
            clientY: bounds.top + 40,
        };

        const end = {
            ...start,
            clientX: bounds.left + 60,
            clientY: bounds.top + 47,
        };

        fireEvent.pointerDown(surface, start);
        fireEvent.pointerMove(surface, end);

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small",
            ),
        ).not.toBeNull();

        fireEvent.pointerUp(surface, end);

        expect(onAdd).not.toHaveBeenCalled();

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small",
            ),
        ).toBeNull();

        expect(
            container.querySelector(
                ".jr-review-image-area-overlay",
            )?.getAttribute("data-drawing"),
        ).toBe("false");
    });

    it.each([
        ["ArrowRight", "ArrowDown"],
        ["ArrowDown", "ArrowRight"],
        ["ArrowLeft", "ArrowUp"],
        ["ArrowUp", "ArrowLeft"],
    ])(
        "renders a single-axis draft line after %s",
        (firstDirection, secondDirection) => {
            const onAdd = vi.fn();

            const { container } = render(
                <Harness onAdd={onAdd} />,
            );

            const surface = prepareSurface(container);

            fireEvent.focus(surface);
            fireEvent.keyDown(surface, { key: "Enter" });

            fireEvent.keyDown(surface, {
                key: firstDirection,
            });

            const draft = container.querySelector(
                ".jr-image-area-draft--too-small",
            );

            expect(draft).not.toBeNull();

            expect(
                draft?.querySelector("line"),
            ).not.toBeNull();

            expect(
                draft?.querySelector("rect"),
            ).toBeNull();

            expect(onAdd).not.toHaveBeenCalled();

            fireEvent.keyDown(surface, {
                key: secondDirection,
            });

            expect(
                container.querySelector(
                    ".jr-image-area-draft--too-small",
                ),
            ).toBeNull();

            expect(
                container.querySelector(
                    ".jr-image-area--draft",
                ),
            ).not.toBeNull();

            fireEvent.keyDown(surface, { key: "Enter" });

            expect(onAdd).toHaveBeenCalledTimes(1);
        },
    );

    it("never saves a horizontal or vertical line as a redaction", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        fireEvent.focus(surface);

        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).not.toHaveBeenCalled();

        expect(screen.getByRole("status").textContent).toBe(
            "Choose an area at least 8 pixels wide and 8 pixels high.",
        );
    });

    it("clears an undersized draft line when Escape is pressed", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        fireEvent.focus(surface);

        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small line",
            ),
        ).not.toBeNull();

        fireEvent.keyDown(surface, { key: "Escape" });

        expect(
            container.querySelector(
                ".jr-image-area-draft--too-small",
            ),
        ).toBeNull();

        expect(onAdd).not.toHaveBeenCalled();
    });

    it("does not display the drawing crosshair for touch input", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "touch",
            clientX: 100,
            clientY: 80,
            isPrimary: true,
        });

        expect(
            container.querySelector(".jr-image-area-crosshair"),
        ).toBeNull();
    });

    it("allows Escape to cancel mouse-based two-click drawing", () => {
        const onAdd = vi.fn();

        const { container } = render(<Harness onAdd={onAdd} />);
        const surface = prepareSurface(container);

        pointerClick(surface, 40, 40);

        expect(document.activeElement).toBe(surface);

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "mouse",
            clientX: 200,
            clientY: 120,
        });

        expect(
            container.querySelector(".jr-image-area--draft"),
        ).not.toBeNull();

        fireEvent.keyDown(surface, { key: "Escape" });

        expect(
            container.querySelector(".jr-image-area--draft"),
        ).toBeNull();

        expect(onAdd).not.toHaveBeenCalled();

        // The next click must start a new rectangle,
        // not complete the cancelled rectangle.
        pointerClick(surface, 200, 120);

        expect(onAdd).not.toHaveBeenCalled();
    });

    it("discards an interrupted pointer gesture", () => {
        const onAdd = vi.fn();

        const { container } = render(<Harness onAdd={onAdd} />);
        const surface = prepareSurface(container);

        fireEvent.pointerDown(surface, {
            button: 0,
            pointerId: 1,
            pointerType: "mouse",
            clientX: 40,
            clientY: 40,
            isPrimary: true,
        });

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "mouse",
            clientX: 200,
            clientY: 120,
        });

        fireEvent.pointerCancel(surface, {
            pointerId: 1,
            pointerType: "mouse",
        });

        expect(
            container.querySelector(".jr-image-area--draft"),
        ).toBeNull();

        expect(
            container.querySelector(".jr-image-area-crosshair"),
        ).toBeNull();

        fireEvent.pointerUp(surface, {
            button: 0,
            pointerId: 1,
            clientX: 200,
            clientY: 120,
        });

        expect(onAdd).not.toHaveBeenCalled();
    });

    it("discards a gesture if pointer capture is unexpectedly lost", () => {
        const onAdd = vi.fn();

        const { container } = render(<Harness onAdd={onAdd} />);
        const surface = prepareSurface(container);

        fireEvent.pointerDown(surface, {
            button: 0,
            pointerId: 1,
            clientX: 40,
            clientY: 40,
            isPrimary: true,
        });

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            clientX: 200,
            clientY: 120,
        });

        fireEvent.lostPointerCapture(surface, {
            pointerId: 1,
        });

        expect(
            container.querySelector(".jr-image-area--draft"),
        ).toBeNull();

        fireEvent.pointerUp(surface, {
            button: 0,
            pointerId: 1,
            clientX: 200,
            clientY: 120,
        });

        expect(onAdd).not.toHaveBeenCalled();
    });

    it("creates an area using one pointer drag", () => {
        const onAdd = vi.fn();

        const { container } = render(<Harness onAdd={onAdd} />);
        const surface = prepareSurface(container);

        fireEvent.pointerDown(surface, {
            button: 0,
            pointerId: 1,
            clientX: 40,
            clientY: 40,
            isPrimary: true,
        });

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            clientX: 200,
            clientY: 120,
            isPrimary: true,
        });

        fireEvent.pointerUp(surface, {
            button: 0,
            pointerId: 1,
            clientX: 200,
            clientY: 120,
            isPrimary: true,
        });

        expect(onAdd).toHaveBeenCalledTimes(1);
        expect(areaButton(1)).toBeTruthy();
    });

    function expectCrosshairVariant(
        container: HTMLElement,
        isDrawing: boolean,
    ) {
        const crosshair = container.querySelector(
            ".jr-image-area-crosshair",
        ) as SVGElement | null;

        expect(crosshair).not.toBeNull();

        if (!crosshair) {
            throw new Error("Expected an SVG crosshair.");
        }

        expect(crosshair.getAttribute("data-drawing")).toBe(
            String(isDrawing),
        );

        expect(crosshair.getAttribute("width")).toBe("30");
        expect(crosshair.getAttribute("height")).toBe("30");

        expect(crosshair.getAttribute("viewBox")).toBe(
            "0 0 30 30",
        );

        expect(crosshair.getAttribute("aria-hidden")).toBe(
            "true",
        );

        expect(crosshair.getAttribute("focusable")).toBe(
            "false",
        );

        const armLength = isDrawing ? "9" : "7";

        const farArmStart = isDrawing
            ? "20.5"
            : "22.5";

        const fill = isDrawing
            ? "#FFFFFF"
            : "#0B0C0C";

        const stroke = isDrawing
            ? "#0B0C0C"
            : "#FFFFFF";

        const rectangles = Array.from(
            crosshair.querySelectorAll("rect"),
        );

        expect(rectangles).toHaveLength(4);

        expect(
            rectangles.map(rectangle => [
                rectangle.getAttribute("x"),
                rectangle.getAttribute("y"),
                rectangle.getAttribute("width"),
                rectangle.getAttribute("height"),
            ]),
        ).toEqual([
            ["0.5", "14", armLength, "2"],
            ["14", "0.5", "2", armLength],
            ["14", farArmStart, "2", armLength],
            [farArmStart, "14", armLength, "2"],
        ]);

        const centre = crosshair.querySelector("circle");

        expect(centre?.getAttribute("cx")).toBe("15");
        expect(centre?.getAttribute("cy")).toBe("15");
        expect(centre?.getAttribute("r")).toBe("1.5");

        const shapes = crosshair.querySelectorAll(
            "rect, circle",
        );

        expect(shapes).toHaveLength(5);

        shapes.forEach(shape => {
            expect(shape.getAttribute("fill")).toBe(fill);
            expect(shape.getAttribute("stroke")).toBe(stroke);
        });

        return crosshair;
    }

    it("uses the supplied default crosshair on keyboard focus", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        act(() => surface.focus());

        const crosshair = expectCrosshairVariant(
            container,
            false,
        );

        expect(crosshair.style.left).toBe("50%");
        expect(crosshair.style.top).toBe("50%");
    });

    it("retains the default crosshair when moving before drawing", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        act(() => surface.focus());

        fireEvent.keyDown(surface, {
            key: "ArrowRight",
        });

        expectCrosshairVariant(container, false);
    });

    it("changes to the drawing crosshair immediately after the first Enter", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        act(() => surface.focus());

        const initialCrosshair = expectCrosshairVariant(
            container,
            false,
        );

        fireEvent.keyDown(surface, { key: "Enter" });

        const drawingCrosshair = expectCrosshairVariant(
            container,
            true,
        );

        // Preserve the same SVG element and its position.
        expect(drawingCrosshair).toBe(initialCrosshair);
        expect(drawingCrosshair.style.left).toBe("50%");
        expect(drawingCrosshair.style.top).toBe("50%");

        expect(onAdd).not.toHaveBeenCalled();
    });

    it("retains the drawing crosshair while moving the second corner", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        act(() => surface.focus());

        fireEvent.keyDown(surface, { key: "Enter" });

        fireEvent.keyDown(surface, {
            key: "ArrowRight",
        });

        expectCrosshairVariant(container, true);

        fireEvent.keyDown(surface, {
            key: "ArrowDown",
        });

        expectCrosshairVariant(container, true);
    });

    it("returns to the default crosshair after successful completion", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        act(() => surface.focus());

        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, { key: "ArrowDown" });

        expectCrosshairVariant(container, true);

        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).toHaveBeenCalledTimes(1);

        expectCrosshairVariant(container, false);
    });

    it("retains the drawing crosshair after an invalid keyboard completion", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        act(() => surface.focus());

        fireEvent.keyDown(surface, { key: "Enter" });

        fireEvent.keyDown(surface, {
            key: "ArrowRight",
            shiftKey: true,
        });

        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).not.toHaveBeenCalled();
        expectCrosshairVariant(container, true);

        // Preserve the first corner and complete a 10x10px area.
        fireEvent.keyDown(surface, {
            key: "ArrowDown",
            shiftKey: true,
        });

        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).toHaveBeenCalledTimes(1);
        expectCrosshairVariant(container, false);
    });

    it("returns to the default crosshair when drawing is cancelled with Escape", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        act(() => surface.focus());

        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, { key: "ArrowDown" });

        expectCrosshairVariant(container, true);

        fireEvent.keyDown(surface, { key: "Escape" });

        expect(onAdd).not.toHaveBeenCalled();
        expectCrosshairVariant(container, false);
    });

    it("centres the crosshair when the image receives keyboard focus", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        act(() => surface.focus());

        const crosshair = container.querySelector(
            ".jr-image-area-crosshair",
        ) as SVGElement;

        expect(crosshair.style.left).toBe("50%");
        expect(crosshair.style.top).toBe("50%");
        expect(screen.getByRole("status").textContent).toBe(
            "Image 1 focussed. Cursor at centre of image.",
        );
    });

    it("uses 40px arrow movements and 10px Shift-arrow movements", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        fireEvent.focus(surface);

        // Start drawing from the centre.
        fireEvent.keyDown(surface, { key: "Enter" });

        // Standard movement: 40 CSS pixels.
        fireEvent.keyDown(surface, {
            key: "ArrowRight",
        });

        expect(screen.getByRole("status").textContent).toBe(
            "Cursor moved right 40 pixels.",
        );

        // Four fine movements of 10 CSS pixels each
        // produce a valid 40x40px area.
        for (let index = 0; index < 4; index++) {
            fireEvent.keyDown(surface, {
                key: "ArrowDown",
                shiftKey: true,
            });

            expect(screen.getByRole("status").textContent).toBe(
                "Cursor moved down 10 pixels.",
            );
        }

        expect(onAdd).not.toHaveBeenCalled();

        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).toHaveBeenCalledTimes(1);

        const [pageNumber, imageId, rect] =
            onAdd.mock.calls[0];

        expect(pageNumber).toBe(1);
        expect(imageId).toBe("image-1");

        // The test surface measures 400x200 CSS pixels.
        expect(rect.x0).toBeCloseTo(0.5, 8);
        expect(rect.y0).toBeCloseTo(0.5, 8);
        expect(rect.x1).toBeCloseTo(0.6, 8);
        expect(rect.y1).toBeCloseTo(0.7, 8);

        expect((rect.x1 - rect.x0) * 400)
            .toBeCloseTo(40, 8);

        expect((rect.y1 - rect.y0) * 200)
            .toBeCloseTo(40, 8);

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 1 created.",
        );
    });

    it("announces reaching an edge and attempting to move beyond it", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        fireEvent.keyDown(surface, { key: "ArrowUp" });
        fireEvent.keyDown(surface, { key: "ArrowUp" });
        fireEvent.keyDown(surface, { key: "ArrowUp" });

        expect(screen.getByRole("status").textContent).toBe(
            "Cursor moved to top edge.",
        );

        fireEvent.keyDown(surface, { key: "ArrowUp" });

        expect(screen.getByRole("status").textContent).toBe(
            "Cursor cannot move further up.",
        );
    });

    it("cancels an unfinished area with Escape", () => {
        const onAdd = vi.fn();

        const { container } = render(<Harness onAdd={onAdd} />);
        const surface = prepareSurface(container);

        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, { key: "ArrowDown" });
        fireEvent.keyDown(surface, { key: "Escape" });

        expect(onAdd).not.toHaveBeenCalled();

        expect(
            container.querySelector(".jr-image-area--draft"),
        ).toBeNull();
    });

    it("transfers existing area focus to the area activated by pointer", () => {
        const onRemove = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea, secondArea]}
                onRemove={onRemove}
            />,
        );

        prepareSurface(container);

        const first = areaButton(1);
        const second = areaButton(2);

        act(() => first.focus());

        expect(document.activeElement).toBe(first);

        pointerClick(second, 200, 120);

        expect(document.activeElement).toBe(second);

        expect(first.getAttribute("aria-expanded")).toBe("false");
        expect(second.getAttribute("aria-expanded")).toBe("true");

        expect(document.activeElement).not.toBe(removeButton());
        expect(onRemove).not.toHaveBeenCalled();

        fireEvent.keyDown(second, { key: "Escape" });

        expect(document.activeElement).toBe(second);
        expect(second.getAttribute("aria-expanded")).toBe("false");

        expect(onRemove).not.toHaveBeenCalled();
    });

    it("does not initiate area focus during ordinary pointer activation", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea, secondArea]} />,
        );

        prepareSurface(container);

        const second = areaButton(2);

        pointerClick(second, 200, 120);

        expect(second.getAttribute("aria-expanded")).toBe("true");
        expect(document.activeElement).not.toBe(second);
        expect(document.activeElement).not.toBe(removeButton());
    });

    it("opens an individual action and removes only the requested area", () => {
        const onRemove = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[secondArea, firstArea]}
                onRemove={onRemove}
            />,
        );

        prepareSurface(container);

        const first = areaButton(1);
        const second = areaButton(2);

        pointerClick(first, 85, 65);

        expect(first.getAttribute("aria-expanded")).toBe("true");
        expect(first.hasAttribute("aria-pressed")).toBe(false);

        expect(document.activeElement).not.toBe(removeButton());

        pointerClick(second, 200, 120);

        expect(first.getAttribute("aria-expanded")).toBe("false");
        expect(second.getAttribute("aria-expanded")).toBe("true");

        expect(onRemove).not.toHaveBeenCalled();

        fireEvent.click(removeButton(), { detail: 1 });

        expect(onRemove.mock.calls).toEqual([
            [1, image.imageId, secondArea.areaId],
        ]);

        expect(areaButton(1)).toBe(first);
        expect(document.activeElement).not.toBe(first);

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 2 removed.",
        );
    });

    it("dismisses removal on Escape, outside interaction, scrolling, resizing and mode change", () => {
        const onRemove = vi.fn();

        const { container, rerender } = render(
            <Harness
                initialAreas={[firstArea]}
                onRemove={onRemove}
            />,
        );

        prepareSurface(container);

        const first = areaButton(1);

        fireEvent.click(first);

        expect(document.activeElement).toBe(removeButton());

        fireEvent.keyDown(removeButton(), {
            key: "Escape",
        });

        expect(document.activeElement).toBe(first);

        expect(screen.queryByRole("button", {
            name: "Remove redaction",
        })).toBeNull();

        for (const dismiss of [
            () => fireEvent.pointerDown(document.body),
            () => fireEvent.scroll(window),
            () => fireEvent.resize(window),
            () => rerender(
                <Harness
                    initialAreas={[firstArea]}
                    redact={false}
                    onRemove={onRemove}
                />,
            ),
        ]) {
            fireEvent.click(first);

            expect(removeButton()).toBeTruthy();

            dismiss();

            expect(screen.queryByRole("button", {
                name: "Remove redaction",
            })).toBeNull();
        }

        expect(onRemove).not.toHaveBeenCalled();
    });

    it("distinguishes overlapping drawing and a returning drag from area activation", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea]}
                onAdd={onAdd}
            />,
        );

        prepareSurface(container);

        const first = areaButton(1);

        const start = {
            button: 0,
            pointerId: 1,
            isPrimary: true,
            clientX: 80,
            clientY: 60,
        };

        const end = {
            ...start,
            clientX: 160,
            clientY: 110,
        };

        for (const release of [start, end]) {
            fireEvent.pointerDown(first, start);
            fireEvent.pointerMove(first, end);
            fireEvent.pointerUp(first, release);
            fireEvent.click(first, { detail: 1 });

            expect(
                first.getAttribute("aria-expanded"),
            ).toBe("false");

            expect(screen.queryByRole("button", {
                name: "Remove redaction",
            })).toBeNull();
        }

        expect(onAdd).toHaveBeenCalledTimes(1);
        expect(areaButton(2)).toBeTruthy();
    });

    it("preserves surviving area numbers after an older area is removed", () => {
        const onRemove = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea, secondArea]}
                onRemove={onRemove}
            />,
        );

        prepareSurface(container);

        const originalSecondArea = areaButton(2);

        fireEvent.click(areaButton(1));
        fireEvent.click(removeButton());

        expect(onRemove).toHaveBeenCalledWith(
            1,
            "image-1",
            "area-1",
        );

        expect(areaButton(2)).toBe(originalSecondArea);

        expect(
            screen.queryByRole("button", {
                name: "Redaction area 1",
            }),
        ).toBeNull();

        fireEvent.click(areaButton(2));

        expect(document.activeElement).toBe(removeButton());

        fireEvent.click(removeButton());

        expect(onRemove).toHaveBeenLastCalledWith(
            1,
            "image-1",
            "area-2",
        );

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 2 removed.",
        );
    });

    it("assigns the next permanent number after removing an older area", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea, secondArea]} />,
        );

        const surface = prepareSurface(container);

        fireEvent.click(areaButton(1));
        fireEvent.click(removeButton());

        pointerClick(surface, 20, 20);
        pointerClick(surface, 80, 80);

        expect(areaButton(2)).toBeTruthy();
        expect(areaButton(3)).toBeTruthy();

        expect(
            screen.queryByRole("button", {
                name: "Redaction area 1",
            }),
        ).toBeNull();

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 3 created.",
        );
    });

    it("continues numbering after all areas are removed", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea, secondArea]} />,
        );

        const surface = prepareSurface(container);

        fireEvent.click(areaButton(1));
        fireEvent.click(removeButton());
        fireEvent.click(areaButton(2));
        fireEvent.click(removeButton());

        expect(
            container.querySelectorAll(
                ".jr-image-area--interactive",
            ),
        ).toHaveLength(0);

        pointerClick(surface, 20, 20);
        pointerClick(surface, 80, 80);

        expect(areaButton(3)).toBeTruthy();

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 3 created.",
        );
    });


    it("does not reuse the highest deleted area number", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea, secondArea]} />,
        );

        const surface = prepareSurface(container);

        fireEvent.click(areaButton(2));
        fireEvent.click(removeButton());

        pointerClick(surface, 20, 20);
        pointerClick(surface, 80, 80);

        expect(areaButton(1)).toBeTruthy();
        expect(areaButton(3)).toBeTruthy();

        expect(
            screen.queryByRole("button", {
                name: "Redaction area 2",
            }),
        ).toBeNull();

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 3 created.",
        );
    });

    it("continues numbering from a restored counter with no active areas", () => {
        const { container } = render(
            <Harness initialCounter={7} />,
        );

        const surface = prepareSurface(container);

        pointerClick(surface, 20, 20);
        pointerClick(surface, 80, 80);

        expect(areaButton(8)).toBeTruthy();

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 8 created.",
        );
    });

    it("does not consume an area number for an invalid drawing", () => {
        const { container } = render(
            <Harness initialCounter={7} />,
        );

        const surface = prepareSurface(container);

        // Rejected 7x7px draft.
        pointerClick(surface, 20, 20);
        pointerClick(surface, 27, 27);

        expect(
            container.querySelectorAll(
                ".jr-image-area--interactive",
            ),
        ).toHaveLength(0);

        pointerClick(surface, 60, 40);
        pointerClick(surface, 120, 100);

        expect(areaButton(8)).toBeTruthy();

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 8 created.",
        );
    });

    it("removes a previously saved whole-image redaction", () => {
        const { container } = render(
            <Harness initialWhole />,
        );

        const frame = prepareSurface(container);

        expect(
            frame.getAttribute("data-can-draw"),
        ).toBe("false");

        fireEvent.click(screen.getByRole("button", {
            name: "Image 1 redaction",
        }));

        expect(document.activeElement).toBe(removeButton());

        fireEvent.click(removeButton());

        expect(document.activeElement).toBe(frame);

        expect(
            frame.getAttribute("data-can-draw"),
        ).toBe("true");

        expect(screen.getByRole("status").textContent).toBe(
            "Image 1 redaction removed.",
        );
    });

    it("preserves DOM focus order independently of visual layout", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea, secondArea]} />,
        );

        prepareSurface(container);

        const elements = Array.from(
            container.querySelectorAll(
                ".jr-review-image-frame, summary, button",
            ),
        );

        expect(elements.map(element =>
            element.getAttribute("aria-label") ||
            element.textContent?.trim(),
        )).toEqual([
            "Draw a redaction area on Image 1",
            "Redaction area 1",
            "Redaction area 2",
            "How to redact areas of the image",
        ]);
    });

    it("renders restored areas in persistent creation order", () => {
        const { container } = render(
            <Harness initialAreas={[secondArea, firstArea]} />,
        );

        prepareSurface(container);

        const areas = Array.from(
            container.querySelectorAll(
                ".jr-image-area--interactive",
            ),
        );

        expect(
            areas.map(area => area.getAttribute("aria-label")),
        ).toEqual([
            "Redaction area 1",
            "Redaction area 2",
        ]);
    });

    it("returns keyboard focus to the previous surviving area and then the image", () => {
        const { container } = render(
            <Harness initialAreas={[secondArea, firstArea]} />,
        );

        const frame = prepareSurface(container);

        for (const number of [2, 1]) {
            fireEvent.click(areaButton(number));

            expect(document.activeElement).toBe(removeButton());

            fireEvent.click(removeButton());

            expect(document.activeElement).toBe(
                number === 2 ? areaButton(1) : frame,
            );

            expect(screen.getByRole("status").textContent).toBe(
                `Redaction area ${number} removed.`,
            );
        }
    });

    it("continues an existing area-focus journey through newly created areas", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea]}
                onAdd={onAdd}
            />,
        );

        const surface = prepareSurface(container);

        act(() => areaButton(1).focus());

        expect(document.activeElement).toBe(areaButton(1));

        pointerClick(surface, 240, 20);

        // First corner: do not focus an unfinished area.
        expect(onAdd).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(surface);

        pointerClick(surface, 320, 90);

        expect(onAdd).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(areaButton(2));

        expect(areaButton(2).getAttribute("aria-expanded")).toBe(
            "false",
        );

        expect(areaButton(2).getAttribute("data-restored-focus")).toBe(
            "true",
        );

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 2 created.",
        );

        // Another drawing must continue to the exact new
        // area rather than skipping it or focusing Area 1.
        pointerClick(surface, 20, 130);
        pointerClick(surface, 90, 190);

        expect(onAdd).toHaveBeenCalledTimes(2);
        expect(document.activeElement).toBe(areaButton(3));

        expect(areaButton(2).hasAttribute(
            "data-restored-focus",
        )).toBe(false);

        expect(areaButton(3).getAttribute(
            "data-restored-focus",
        )).toBe("true");

        expect(areaButton(3).getAttribute("aria-expanded")).toBe(
            "false",
        );

        // The restored indicator must disappear on blur.
        const summary = container.querySelector("summary")!;

        act(() => summary.focus());

        expect(document.activeElement).toBe(summary);

        expect(areaButton(3).hasAttribute(
            "data-restored-focus",
        )).toBe(false);
    });

    it("restores area focus after a valid drag drawing", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea]}
                onAdd={onAdd}
            />,
        );

        const surface = prepareSurface(container);

        act(() => areaButton(1).focus());

        fireEvent.pointerDown(surface, {
            button: 0,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            clientX: 240,
            clientY: 20,
        });

        fireEvent.pointerMove(surface, {
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            clientX: 320,
            clientY: 90,
        });

        expect(onAdd).not.toHaveBeenCalled();

        fireEvent.pointerUp(surface, {
            button: 0,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            clientX: 320,
            clientY: 90,
        });

        expect(onAdd).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(areaButton(2));

        expect(areaButton(2).getAttribute(
            "data-restored-focus",
        )).toBe("true");
    });

    it("does not move focus to a new area during mouse-only drawing", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea]}
                onAdd={onAdd}
            />,
        );

        const surface = prepareSurface(container);

        // No existing area has received keyboard focus.
        pointerClick(surface, 240, 20);
        pointerClick(surface, 320, 90);

        expect(onAdd).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(surface);

        expect(areaButton(2).hasAttribute(
            "data-restored-focus",
        )).toBe(false);

        expect(areaButton(2).getAttribute("aria-expanded")).toBe(
            "false",
        );

        expect(container.querySelector(
            ".jr-image-area-crosshair",
        )).toBeNull();
    });

    it("retains drawing surface focus during normal keyboard creation", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea]}
                onAdd={onAdd}
            />,
        );

        const surface = prepareSurface(container);

        act(() => surface.focus());

        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, { key: "ArrowDown" });
        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(surface);

        expect(areaButton(2).hasAttribute(
            "data-restored-focus",
        )).toBe(false);
    });

    it("discards focus restoration after an invalid pointer drawing", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea]}
                onAdd={onAdd}
            />,
        );

        const surface = prepareSurface(container);

        act(() => areaButton(1).focus());

        pointerClick(surface, 240, 20);
        pointerClick(surface, 247, 30);

        expect(onAdd).not.toHaveBeenCalled();

        expect(screen.queryByRole("button", {
            name: "Redaction area 2",
        })).toBeNull();

        expect(document.activeElement).toBe(surface);

        // A fresh mouse-only drawing must not inherit
        // the cancelled gesture's focus origin.
        pointerClick(surface, 240, 20);
        pointerClick(surface, 320, 90);

        expect(onAdd).toHaveBeenCalledTimes(1);

        expect(document.activeElement).toBe(surface);

        expect(areaButton(2).hasAttribute(
            "data-restored-focus",
        )).toBe(false);
    });

    it("discards focus restoration when drawing is cancelled with Escape", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea]}
                onAdd={onAdd}
            />,
        );

        const surface = prepareSurface(container);

        act(() => areaButton(1).focus());

        pointerClick(surface, 240, 20);

        fireEvent.keyDown(surface, { key: "Escape" });

        expect(onAdd).not.toHaveBeenCalled();

        expect(document.activeElement).toBe(surface);

        pointerClick(surface, 240, 20);
        pointerClick(surface, 320, 90);

        expect(onAdd).toHaveBeenCalledTimes(1);
        expect(document.activeElement).toBe(surface);

        expect(areaButton(2).hasAttribute(
            "data-restored-focus",
        )).toBe(false);
    });

    it("disables image interactions and displays guidance in Select mode", () => {
        const onAdd = vi.fn();

        const { container, rerender } = render(
            <Harness
                initialAreas={[firstArea]}
                redact={false}
                onAdd={onAdd}
            />,
        );

        const surface = prepareSurface(container);

        const inset = container.querySelector(
            ".jr-image-select-inset",
        ) as HTMLElement;

        expect(inset.textContent?.trim()).toBe(
            "Turn on redact mode to make changes to this image.",
        );

        expect(inset.style.visibility).toBe("visible");
        expect(inset.hasAttribute("inert")).toBe(false);

        expect(screen.queryByRole("button", {
            name: "Redact whole image",
        })).toBeNull();

        expect(screen.queryByRole("button", {
            name: "Remove redactions",
        })).toBeNull();

        expect(areaButton(1).disabled).toBe(true);

        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).not.toHaveBeenCalled();

        rerender(
            <Harness
                initialAreas={[firstArea]}
                redact={true}
                onAdd={onAdd}
            />,
        );

        expect(inset.style.visibility).toBe("hidden");
        expect(inset.hasAttribute("inert")).toBe(true);

        rerender(
            <Harness
                initialAreas={[firstArea]}
                redact={false}
                preview={true}
                onAdd={onAdd}
            />,
        );

        expect(inset.style.visibility).toBe("hidden");
        expect(inset.hasAttribute("inert")).toBe(true);
    });

    it("keeps Preview furniture mounted but makes it inert", () => {
        const { container } = render(
            <Harness
                initialAreas={[firstArea]}
                preview={true}
            />,
        );

        expect(
            container.querySelector(
                ".jr-review-image-panel--preview",
            ),
        ).not.toBeNull();

        expect(
            container.querySelector(".jr-image-area--preview"),
        ).not.toBeNull();

        expect(
            container.querySelector(".jr-image-area--interactive"),
        ).toBeNull();

        expect(
            container.querySelector(".jr-image-area-checkmark"),
        ).toBeNull();

        expect(
            container.querySelector(".jr-image-area-guidance-slot")
                ?.hasAttribute("inert"),
        ).toBe(true);

        expect(
            container.querySelector("details"),
        ).not.toBeNull();

        expect(screen.queryByRole("status")).toBeNull();
    });

    it("keeps both overlays aligned with the image and guidance outside drawing", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea]} />,
        );

        const frame = prepareSurface(container);

        const stage = container.querySelector(
            ".jr-review-image-stage",
        )!;

        const panel = container.querySelector(
            ".jr-review-image-panel",
        )!;

        expect(stage.parentElement).toBe(panel);

        expect(Array.from(stage.children)).toEqual([
            frame,
            panel.querySelector(".jr-review-image-area-overlay"),
            panel.querySelector(".jr-image-area-draft-overlay"),
        ]);

        expect(stage.contains(
            panel.querySelector("summary"),
        )).toBe(false);

        expect(panel.querySelector("summary")).not.toBeNull();

        expect(panel.querySelector("h2")?.id).toBe(
            panel.getAttribute("aria-labelledby"),
        );
    });

    it("has no persistent removal or whole-image action", () => {
        const { container } = render(<Harness />);

        prepareSurface(container);

        expect(screen.queryByRole("button", {
            name: /^(Redact whole image|Remove redactions?)$/,
        })).toBeNull();

        expect(
            container.querySelector(".jr-image-area-checkmark"),
        ).toBeNull();
    });

    it.each([
        [-10, -10, 410, 210],
        [410, 210, -10, -10],
        [-10, 210, 410, -10],
        [410, -10, -10, 210],
    ])(
        "preserves the padding of a full-image drag from (%i,%i) to (%i,%i)",
        (x, y, endX, endY) => {
            const onAdd = vi.fn();

            const { container } = render(
                <Harness onAdd={onAdd} />,
            );

            const frame = prepareSurface(container);

            const start = {
                button: 0,
                pointerId: 1,
                pointerType: "mouse",
                isPrimary: true,
                clientX: x,
                clientY: y,
            };

            const end = {
                ...start,
                clientX: endX,
                clientY: endY,
            };

            fireEvent.pointerDown(frame, start);
            fireEvent.pointerMove(frame, end);
            fireEvent.pointerUp(frame, end);

            expect(onAdd.mock.calls).toEqual([
                [
                    1,
                    image.imageId,
                    {
                        x0: -10 / 400,
                        y0: -10 / 200,
                        x1: 410 / 400,
                        y1: 210 / 200,
                        drawnWidth: 400,
                        drawnHeight: 200,
                    },
                ],
            ]);
        },
    );

    it("rejects padding-only attempts without consuming an area number", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const frame = prepareSurface(container);

        Object.defineProperty(frame, "getBoundingClientRect", {
            configurable: true,
            value: () => new DOMRect(80, 60, 400, 200),
        });

        for (const [x, y, x2, y2] of [
            [65, 45, 79, 180],
            [65, 45, 80, 180],
            [65, 45, 130, 60],
            [480, 80, 495, 200],
            [120, 260, 160, 279],
        ]) {
            pointerClick(frame, x, y);
            pointerClick(frame, x2, y2);

            expect(onAdd).not.toHaveBeenCalled();
        }

        // Exactly 8x8px inside the image.
        pointerClick(frame, 65, 45);
        pointerClick(frame, 88, 68);

        expect(onAdd.mock.calls).toEqual([
            [
                1,
                image.imageId,
                {
                    x0: -15 / 400,
                    y0: -15 / 200,
                    x1: 0.02,
                    y1: 0.04,
                    drawnWidth: 400,
                    drawnHeight: 200,
                },
            ],
        ]);

        expect(areaButton(1)).toBeTruthy();
    });

    it("preserves image redactions without editing controls in read-only mode", () => {
        const { container } = render(
            <ImageRedactionFrame
                image={image}
                pageNumber={1}
                isPreviewMode={false}
                isManuallyRedacted={true}
                showButton={false}
                onToggle={vi.fn()}
            />,
        );

        expect(container.querySelector(
            ".jr-review-image-stage",
        )).not.toBeNull();

        expect(container.querySelector(
            ".jr-image-area--whole",
        )).not.toBeNull();

        expect(container.querySelector(
            ".jr-image-controls",
        )).toBeNull();
    });

    it.each([
        [100, 200, 130],
        [200, 100, 260],
        [150, 150, 260],
        [200, 250, 208],
        [250, 200, 260],
        [400, 200, 520],
        [200, 400, 260],
        [260, 260, 260],
        [400, 300, 400],
        [800, 100, 940],
        [2000, 1000, 940],
    ])(
        "scales an image measuring %spx by %spx to width %spx",
        (width, height, expectedWidth) => {
            const { container } = render(
                <ImageRedactionFrame
                    image={{
                        ...image,
                        bbox: {
                            x0: 0,
                            y0: 0,
                            x1: width * 72 / 96,
                            y1: height * 72 / 96,
                        },
                    }}
                    pageNumber={1}
                    isPreviewMode={false}
                    isManuallyRedacted={false}
                    onToggle={vi.fn()}
                />,
            );

            const frame = container.querySelector(
                ".jr-review-image-frame",
            ) as HTMLElement;

            const panel = frame.closest<HTMLElement>(
                ".jr-review-image-panel",
            )!;

            expect(
                parseFloat(
                    panel.style.getPropertyValue("--jr-image-width"),
                ),
            ).toBeCloseTo(expectedWidth, 5);

            const [ratioWidth, ratioHeight] =
                frame.style.aspectRatio
                    .split("/")
                    .map(Number);

            expect(ratioWidth / ratioHeight).toBeCloseTo(
                width / height,
                8,
            );
        },
    );


    it("allows a keyboard redaction to extend into the right padding", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        Object.defineProperty(surface, "getBoundingClientRect", {
            configurable: true,
            value: () => new DOMRect(0, 0, 410, 200),
        });

        act(() => surface.focus());

        for (let index = 0; index < 5; index++) {
            fireEvent.keyDown(surface, { key: "ArrowRight" });
        }

        // The first corner is x=405.
        // The next movement reaches the padded edge at x=430.
        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, { key: "ArrowDown" });
        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).toHaveBeenCalledTimes(1);

        const rect = onAdd.mock.calls[0][2];

        expect(rect.x0).toBeCloseTo(405 / 410);
        expect(rect.x1).toBeCloseTo(430 / 410);
        expect(rect.drawnWidth).toBe(410);
        expect(rect.drawnHeight).toBe(200);

        expect(areaButton(1)).toBeTruthy();
    });

    it("keeps an 8px decision separate from its clickable target", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        pointerClick(surface, 0, 0);
        pointerClick(surface, 8, 8);

        expect(onAdd).toHaveBeenCalledWith(
            1,
            "image-1",
            {
                x0: 0,
                y0: 0,
                x1: 0.02,
                y1: 0.04,
            },
        );

        const button = areaButton(1);

        expect(button.style.width).toBe("2%");
        expect(button.style.height).toBe("4%");

        const target = button.querySelector<HTMLElement>(
            ".jr-image-area__target",
        );

        expect(target?.style.width).toBe("24px");
        expect(target?.style.height).toBe("24px");

        expect(
            target?.getAttribute("aria-hidden"),
        ).toBe("true");
    });


    it.each([
        [800, 400, 800, 520],
        [400, 800, 400, 260],
        [500, 500, 500, 260],
        [100, 200, 130, 130],
        [200, 100, 260, 260],
        [800, 100, 940, 940],
        [2000, 1000, 940, 520],
    ])(
        "keeps the image and overlays aligned for a %spx by %spx image",
        (
            width,
            height,
            preferredWidth,
            minimumWidth,
        ) => {
            const { container } = render(
                <ImageRedactionFrame
                    image={{
                        ...image,
                        bbox: {
                            x0: 0,
                            y0: 0,
                            x1: width * 72 / 96,
                            y1: height * 72 / 96,
                        },
                    }}
                    pageNumber={1}
                    isPreviewMode={false}
                    isManuallyRedacted={false}
                    onToggle={vi.fn()}
                    onAddArea={vi.fn()}
                />,
            );

            const frame = prepareSurface(container);

            const panel = frame.closest<HTMLElement>(
                ".jr-review-image-panel",
            )!;

            expect(
                parseFloat(
                    panel.style.getPropertyValue("--jr-image-width"),
                ),
            ).toBeCloseTo(preferredWidth, 8);

            expect(
                parseFloat(
                    panel.style.getPropertyValue("--jr-image-min-width"),
                ),
            ).toBeCloseTo(minimumWidth, 8);

            for (const selector of [
                ".jr-review-image-area-overlay",
                ".jr-image-area-draft-overlay",
            ]) {
                const layer = panel.querySelector<HTMLElement>(
                    selector,
                )!;

                expect(layer.parentElement).toBe(
                    frame.parentElement,
                );

                expect(layer.style.width).toBe("");
                expect(layer.style.aspectRatio).toBe("");
            }
        },
    );

});
