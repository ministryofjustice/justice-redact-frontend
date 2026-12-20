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

function wholeButton() {
    return screen.getByRole("button", {
        name: "Redact whole image",
    }) as HTMLButtonElement;
}

function removeButton() {
    return screen.getByRole("button", {
        name: "Remove redactions",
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
        expect(wholeButton().disabled).toBe(true);
        expect(removeButton().disabled).toBe(true);

        fireEvent.load(
            document.querySelector<HTMLImageElement>(
                "img.jr-review-image",
            )!,
        );

        expect(wholeButton().disabled).toBe(false);
        expect(removeButton().disabled).toBe(true);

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

        expect(areaButton(1).getAttribute("aria-pressed")).toBe(
            "false",
        );

        expect(wholeButton().disabled).toBe(true);
        expect(removeButton().disabled).toBe(true);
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
            clientY: 60,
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
            "M 40 45 V 40 H 45",
        );

        expect(
            corners?.getAttribute("d"),
        ).toContain(
            "M 135 40 H 140 V 45",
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
        ).toBeCloseTo(20);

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
                clientY: 60,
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
            "M 49 60 H 60",
            "M 64 40 H 76",
            "M 64 60 H 76",
            "M 80 40 H 92",
            "M 80 60 H 92",
            "M 96 40 H 108",
            "M 96 60 H 108",
            "M 112 40 H 124",
            "M 112 60 H 124",
        ]);

        // Expansion progressively reveals another
        // dash on each horizontal edge.
        expect(expandedHorizontal).toEqual([
            ...initialHorizontal,
            "M 128 40 H 140",
            "M 128 60 H 140",
        ]);

        // The left edge remains stationary.
        // The right edge moves horizontally, but its
        // vertical dash positions remain unchanged.
        expect(initialVertical).toEqual([
            "M 40 49 V 51",
            "M 136 49 V 51",
        ]);

        expect(expandedVertical).toEqual([
            "M 40 49 V 51",
            "M 152 49 V 51",
        ]);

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
                clientY: 50,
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
            // its height has increased from 10px to 20px.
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
            ).toBeCloseTo(20);

            const corners = getDraft()?.querySelector(
                ".jr-image-area-draft__corners",
            )?.getAttribute("d");

            // The corner remains 5 CSS pixels long,
            // rather than doubling with the image.
            expect(corners).toContain(
                "M 80 85 V 80 H 85",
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
            clientY: 60,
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
            "M 40 40 H 140 V 60 H 40 Z",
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
            clientY: 60,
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
            clientY: 60,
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
            "M 40 40 H 400 V 60 H 40 Z",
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
                clientY: 60,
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
                clientY: 60,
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
            clientY: bounds.top + 60,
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
            clientY: bounds.top + 60,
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
        clickAt(60, 60);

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
            clientY: bounds.top + 60,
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
            "Choose an area at least 36 pixels wide and 32 pixels high.",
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

        // A 10px by 10px area is below the minimum size.
        fireEvent.keyDown(surface, {
            key: "ArrowRight",
            shiftKey: true,
        });

        fireEvent.keyDown(surface, {
            key: "ArrowDown",
            shiftKey: true,
        });

        expectCrosshairVariant(container, true);

        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).not.toHaveBeenCalled();

        // Keyboard drawing remains active for a retry.
        expectCrosshairVariant(container, true);

        // Three additional 10px movements on each axis
        // increase the area from 10x10px to 40x40px.
        for (let index = 0; index < 3; index++) {
            fireEvent.keyDown(surface, {
                key: "ArrowRight",
                shiftKey: true,
            });

            fireEvent.keyDown(surface, {
                key: "ArrowDown",
                shiftKey: true,
            });

            expectCrosshairVariant(container, true);
        }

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

    it("selects and deselects an actual area directly on the image", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea]} />,
        );

        prepareSurface(container);

        pointerClick(areaButton(1), 80, 60);

        expect(areaButton(1).getAttribute("aria-pressed")).toBe(
            "true",
        );

        expect(
            areaButton(1).querySelector(".jr-image-area-checkmark"),
        ).not.toBeNull();

        expect(removeButton().disabled).toBe(false);

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 1 selected.",
        );

        pointerClick(areaButton(1), 80, 60);

        expect(areaButton(1).getAttribute("aria-pressed")).toBe(
            "false",
        );

        expect(removeButton().disabled).toBe(true);

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 1 deselected.",
        );
    });

    it("supports multiple selected areas and bulk removal", () => {
        const onRemove = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea, secondArea]}
                onRemove={onRemove}
            />,
        );

        prepareSurface(container);

        fireEvent.click(areaButton(1));
        fireEvent.click(areaButton(2));

        expect(areaButton(1).getAttribute("aria-pressed")).toBe(
            "true",
        );
        expect(areaButton(2).getAttribute("aria-pressed")).toBe(
            "true",
        );

        fireEvent.click(removeButton());

        expect(onRemove.mock.calls).toEqual([
            [1, "image-1", "area-1"],
            [1, "image-1", "area-2"],
        ]);

        expect(
            container.querySelectorAll(".jr-image-area--interactive"),
        ).toHaveLength(0);

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction areas 1 and 2 removed.",
        );

        expect(wholeButton().disabled).toBe(false);
    });

    it("removes only the selected area", () => {
        const onRemove = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea, secondArea]}
                onRemove={onRemove}
            />,
        );

        prepareSurface(container);

        fireEvent.click(areaButton(1));
        fireEvent.click(removeButton());

        expect(onRemove).toHaveBeenCalledTimes(1);
        expect(onRemove).toHaveBeenCalledWith(
            1,
            "image-1",
            "area-1",
        );

        expect(
            container.querySelectorAll(".jr-image-area--interactive"),
        ).toHaveLength(1);

        expect(wholeButton().disabled).toBe(true);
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

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 2 selected.",
        );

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

        // Rejected 20x20px draft.
        pointerClick(surface, 20, 20);
        pointerClick(surface, 40, 40);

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

    it("uses the shared Remove button for whole-image redaction", () => {
        const { container } = render(<Harness />);
        const surface = prepareSurface(container);

        fireEvent.click(wholeButton(), { detail: 0 });

        expect(
            container.querySelector(".jr-image-area--whole"),
        ).not.toBeNull();

        expect(wholeButton().disabled).toBe(true);
        expect(removeButton().disabled).toBe(false);
        expect(document.activeElement).toBe(removeButton());

        // A whole-redacted image is not focusable, even
        // through an explicit programmatic focus request.
        expect(surface.hasAttribute("tabindex")).toBe(false);

        act(() => surface.focus());

        expect(document.activeElement).toBe(removeButton());

        expect(
            container.querySelector(".jr-image-area--whole")
                ?.hasAttribute("tabindex"),
        ).toBe(false);

        expect(screen.getByRole("status").textContent).toBe(
            "Image 1 redacted.",
        );

        fireEvent.click(removeButton(), { detail: 0 });

        expect(
            container.querySelector(".jr-image-area--whole"),
        ).toBeNull();

        expect(document.activeElement).toBe(surface);
        expect(surface.tabIndex).toBe(0);
        expect(wholeButton().disabled).toBe(false);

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
            "Redact whole image",
            "Remove redactions",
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

    it("retains area focus during selection and returns focus to the image after keyboard removal", () => {
        const onRemove = vi.fn();

        const { container } = render(
            <Harness
                initialAreas={[firstArea, secondArea]}
                onRemove={onRemove}
            />,
        );

        const surface = prepareSurface(container);

        const first = areaButton(1);

        act(() => first.focus());

        fireEvent.click(first, { detail: 0 });

        expect(document.activeElement).toBe(first);

        expect(first.getAttribute("aria-pressed")).toBe(
            "true",
        );

        expect(removeButton().disabled).toBe(false);
        expect(wholeButton().disabled).toBe(true);

        act(() => removeButton().focus());

        fireEvent.click(removeButton(), { detail: 0 });

        expect(onRemove).toHaveBeenCalledTimes(1);

        expect(onRemove).toHaveBeenCalledWith(
            1,
            image.imageId,
            firstArea.areaId,
        );

        expect(screen.queryByRole("button", {
            name: "Redaction area 1",
        })).toBeNull();

        expect(areaButton(2)).toBeTruthy();
        expect(document.activeElement).toBe(surface);
        expect(removeButton().disabled).toBe(true);

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 1 removed.",
        );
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

        expect(areaButton(2).getAttribute("aria-pressed")).toBe(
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

        expect(areaButton(3).getAttribute("aria-pressed")).toBe(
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

        expect(areaButton(2).getAttribute("aria-pressed")).toBe(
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
        pointerClick(surface, 250, 30);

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

    it("replaces editing buttons with guidance in Select mode", () => {
        const onAdd = vi.fn();

        const { container, rerender } = render(
            <Harness
                initialAreas={[firstArea]}
                redact={false}
                onAdd={onAdd}
            />,
        );

        const surface = prepareSurface(container);

        const whole = container.querySelector(
            ".jr-image-whole-button",
        ) as HTMLButtonElement;

        const remove = container.querySelector(
            ".jr-image-remove-button",
        ) as HTMLButtonElement;

        const inset = container.querySelector(
            ".jr-image-select-inset",
        ) as HTMLElement;

        expect(inset.textContent?.trim()).toBe(
            "Turn on redact mode to make changes to this image.",
        );

        expect(inset.style.visibility).toBe("visible");
        expect(inset.hasAttribute("inert")).toBe(false);

        expect(whole.disabled).toBe(true);
        expect(remove.disabled).toBe(true);

        expect(whole.style.visibility).toBe("hidden");
        expect(remove.style.visibility).toBe("hidden");

        expect(whole.hasAttribute("inert")).toBe(true);
        expect(remove.hasAttribute("inert")).toBe(true);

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

        expect(whole.style.visibility).toBe("");
        expect(remove.style.visibility).toBe("");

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
            container.querySelector(".jr-image-whole-button")
                ?.hasAttribute("inert"),
        ).toBe(true);

        expect(
            container.querySelector(".jr-image-remove-button")
                ?.hasAttribute("inert"),
        ).toBe(true);

        expect(
            container.querySelector(".jr-image-area-guidance-slot")
                ?.hasAttribute("inert"),
        ).toBe(true);

        expect(
            container.querySelector("details"),
        ).not.toBeNull();

        expect(screen.queryByRole("status")).toBeNull();
    });

    it("places the image and label in an independent container", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea]} />,
        );

        const panel = container.querySelector(
            ".jr-review-image-panel",
        )!;

        const imageContainer = panel.querySelector(
            ".jr-review-image-and-label",
        )!;

        const frame = imageContainer.querySelector(
            ".jr-review-image-frame",
        )!;

        const label = imageContainer.querySelector(
            ".jr-review-image-title",
        )!;

        expect(imageContainer.parentElement).toBe(panel);

        expect(imageContainer.firstElementChild).toBe(frame);
        expect(imageContainer.lastElementChild).toBe(label);

        expect(label.tagName).toBe("H2");
        expect(label.classList.contains("govuk-heading-s")).toBe(true);

        expect(imageContainer.querySelector(
            ".jr-image-whole-button",
        )).toBeNull();

        expect(imageContainer.querySelector(
            ".jr-image-area-guidance",
        )).toBeNull();
    });

    it("groups the controls independently of the image width", () => {
        const { container } = render(<Harness />);

        const controls = container.querySelector(
            ".jr-image-controls",
        )!;

        const actionSlot = controls.querySelector(
            ".jr-image-action-slot",
        )!;

        const buttonGroup = actionSlot.querySelector(
            ".govuk-button-group",
        )!;

        expect(buttonGroup.querySelector(
            ".jr-image-whole-button",
        )).not.toBeNull();

        expect(buttonGroup.querySelector(
            ".jr-image-remove-button",
        )).not.toBeNull();

        expect(actionSlot.querySelector(
            ".jr-image-select-inset",
        )).not.toBeNull();

        expect(controls.querySelector(
            ".jr-image-area-guidance",
        )).not.toBeNull();
    });

    it("reserves the image border without changing overlay aspect ratio", () => {
        const { container } = render(
            <Harness initialAreas={[firstArea]} />,
        );

        const frame = container.querySelector(
            ".jr-review-image-frame",
        ) as HTMLElement;

        const overlay = container.querySelector(
            ".jr-review-image-area-overlay",
        ) as HTMLElement;

        const imageContainer = container.querySelector(
            ".jr-review-image-and-label",
        ) as HTMLElement;

        expect(overlay.style.width).toBe(frame.style.width);

        expect(overlay.style.aspectRatio).toBe(
            frame.style.aspectRatio,
        );

        expect(overlay.style.maxWidth).toBe(
            "calc(100% - 2px)",
        );

        expect(parseFloat(imageContainer.style.width))
            .toBeCloseTo(
                parseFloat(frame.style.width) + 2,
                8,
            );

        expect(parseFloat(imageContainer.style.minWidth))
            .toBeCloseTo(
                parseFloat(frame.style.minWidth) + 2,
                8,
            );

        expect(overlay.style.minWidth).toBe(
            frame.style.minWidth,
        );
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
            ".jr-review-image-and-label",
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

            const overlay = container.querySelector(
                ".jr-review-image-area-overlay",
            ) as HTMLElement;

            expect(parseFloat(frame.style.width)).toBeCloseTo(
                expectedWidth,
                5,
            );

            expect(frame.style.maxWidth).toBe("100%");

            const [ratioWidth, ratioHeight] =
                frame.style.aspectRatio
                    .split("/")
                    .map(Number);

            expect(ratioWidth / ratioHeight).toBeCloseTo(
                width / height,
                8,
            );

            expect(overlay.style.width).toBe(
                frame.style.width,
            );

            expect(overlay.style.aspectRatio).toBe(
                frame.style.aspectRatio,
            );
        },
    );


    it("requires both minimum dimensions before completing a keyboard redaction", () => {
        const onAdd = vi.fn();

        const { container } = render(
            <Harness onAdd={onAdd} />,
        );

        const surface = prepareSurface(container);

        fireEvent.focus(surface);

        // Start at the centre of the image.
        fireEvent.keyDown(surface, { key: "Enter" });

        // Draw a 40x10px rectangle.
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, {
            key: "ArrowDown",
            shiftKey: true,
        });

        // Height is below the required 32px.
        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).not.toHaveBeenCalled();

        expect(screen.getByRole("status").textContent).toBe(
            "Choose an area at least 36 pixels wide and 32 pixels high.",
        );

        // Increase the height from 10px to 40px
        // using three additional fine movements.
        for (let index = 0; index < 3; index++) {
            fireEvent.keyDown(surface, {
                key: "ArrowDown",
                shiftKey: true,
            });
        }

        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).toHaveBeenCalledTimes(1);

        expect(screen.getByRole("status").textContent).toBe(
            "Redaction area 1 created.",
        );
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

            const imageContainer = container.querySelector(
                ".jr-review-image-and-label",
            ) as HTMLElement;

            const overlay = container.querySelector(
                ".jr-review-image-area-overlay",
            ) as HTMLElement;

            const draftOverlay = container.querySelector(
                ".jr-image-area-draft-overlay",
            ) as HTMLElement;

            expect(draftOverlay).not.toBeNull();

            expect(parseFloat(frame.style.width))
                .toBeCloseTo(preferredWidth, 8);

            expect(parseFloat(frame.style.minWidth))
                .toBeCloseTo(minimumWidth, 8);

            expect(parseFloat(imageContainer.style.width))
                .toBeCloseTo(preferredWidth + 2, 8);

            expect(parseFloat(imageContainer.style.minWidth))
                .toBeCloseTo(minimumWidth + 2, 8);

            expect(frame.style.maxWidth).toBe("100%");

            for (const layer of [overlay, draftOverlay]) {
                expect(layer.style.width).toBe(
                    frame.style.width,
                );

                expect(layer.style.minWidth).toBe(
                    frame.style.minWidth,
                );

                expect(layer.style.aspectRatio).toBe(
                    frame.style.aspectRatio,
                );

                expect(layer.style.maxWidth).toBe(
                    "calc(100% - 2px)",
                );
            }
        },
    );

});
