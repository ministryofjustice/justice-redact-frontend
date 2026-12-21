import {
    useRedactionRemoveMenuPosition,
} from "../../../features/documents/review/useRedactionRemoveMenuPosition";

import { buildUndersizedDraftGeometry } from "../undersizedDraftGeometry";
import {
    Fragment,
    useContext,
    useLayoutEffect,
    useEffect,
    useId,
    useRef,
    useState,
} from "react";

import type {
    CSSProperties,
    KeyboardEvent,
    PointerEvent,
} from "react";

import type {
    ImageAreaRect,
    ManualImageAreaDecision,
    ReviewImage,
} from "../types";

import {
    clamp01,
    drawingPoint,
    drawingRect,
    resizedArea,
    overlapsImage,
    IMAGE_PADDING_PX,
    imageDisplayWidths,
    imageAreaTargetSize,
    MIN_IMAGE_AREA_WIDTH_PX,
    MIN_IMAGE_AREA_HEIGHT_PX,
    normalizedImageArea,
} from "../imageAreaGeometry";

import type { ImagePoint } from "../imageAreaGeometry";

import {
    ReviewImageAssetsContext,
} from "../reviewImageAssetsContext";

import {
    reviewImageAssetKey,
} from "../reviewImageAssets";

const PDF_TO_CSS_SCALE = 96 / 72;
const DRAG_THRESHOLD_PX = 4;


type ImageRedactionFrameProps = {
    image: ReviewImage;
    pageNumber: number;
    imageNumber?: number;
    isPreviewMode: boolean;
    isRedactMode?: boolean;
    isManuallyRedacted: boolean;
    areas?: ManualImageAreaDecision[];
    onToggle: (pageNumber: number, imageId: string) => void;
    onAddArea?: (
        pageNumber: number,
        imageId: string,
        rect: ImageAreaRect,
    ) => string | void;
    onRemoveArea?: (
        pageNumber: number,
        imageId: string,
        areaId: string,
    ) => void;
    showButton?: boolean;
};

type PointerGesture = {
    pointerId: number;
    start: ImagePoint;
    clientX: number;
    clientY: number;
    areaId?: string | null;
    dragged?: boolean;
};

type ImageAreaDraft = {
    rect: ImageAreaRect;
    tooSmall: boolean;
};

const CENTRE: ImagePoint = { x: 0.5, y: 0.5 };

function imageDimensions(image: ReviewImage) {
    const width = image.bbox
        ? (image.bbox.x1 - image.bbox.x0) * PDF_TO_CSS_SCALE
        : 200;

    const height = image.bbox
        ? (image.bbox.y1 - image.bbox.y0) * PDF_TO_CSS_SCALE
        : 150;

    const valid = (
        image.bbox !== null &&
        Number.isFinite(width) &&
        Number.isFinite(height) &&
        width > 0 &&
        height > 0
    );

    return {
        width: valid ? width : 200,
        height: valid ? height : 150,
        valid,
    };
}

function drawingPosition(
    value: number,
    originalSize?: number,
): string {
    if (!originalSize || (value >= 0 && value <= 1)) {
        return `${value * 100}%`;
    }

    return value < 0
        ? `${value * originalSize}px`
        : `calc(100% + ${(value - 1) * originalSize}px)`;
}

function rectangleStyle(rect: ImageAreaRect): CSSProperties {
    if (rect.drawnWidth && rect.drawnHeight) {
        function length(
            start: number,
            end: number,
            size: number,
        ): string {
            const fraction = clamp01(end) - clamp01(start);

            const padding = (
                Math.max(0, -start) +
                Math.max(0, end - 1)
            ) * size;

            return `calc(${fraction * 100}% + ${padding}px)`;
        }

        return {
            left: drawingPosition(rect.x0, rect.drawnWidth),
            top: drawingPosition(rect.y0, rect.drawnHeight),
            width: length(rect.x0, rect.x1, rect.drawnWidth),
            height: length(rect.y0, rect.y1, rect.drawnHeight),
        };
    }

    return {
        left: `${rect.x0 * 100}%`,
        top: `${rect.y0 * 100}%`,
        width: `${(rect.x1 - rect.x0) * 100}%`,
        height: `${(rect.y1 - rect.y0) * 100}%`,
    };
}

function Crosshair({
    point,
    isDrawing,
}: {
    point: ImagePoint;
    isDrawing: boolean;
}) {
    const armLength = isDrawing ? 9 : 7;
    const farArmStart = isDrawing ? 20.5 : 22.5;

    const fill = isDrawing ? "#FFFFFF" : "#0B0C0C";
    const stroke = isDrawing ? "#0B0C0C" : "#FFFFFF";

    return (
        <svg
            className="jr-image-area-crosshair"
            data-drawing={isDrawing}
            style={{
                left: drawingPosition(point.x, point.drawnWidth),
                top: drawingPosition(point.y, point.drawnHeight),
            }}
            width="30"
            height="30"
            viewBox="0 0 30 30"
            fill="none"
            aria-hidden="true"
            focusable="false"
        >
            <rect
                x="0.5"
                y="14"
                width={armLength}
                height="2"
                fill={fill}
                stroke={stroke}
            />
            <rect
                x="14"
                y="0.5"
                width="2"
                height={armLength}
                fill={fill}
                stroke={stroke}
            />
            <circle
                cx="15"
                cy="15"
                r="1.5"
                fill={fill}
                stroke={stroke}
            />
            <rect
                x="14"
                y={farArmStart}
                width="2"
                height={armLength}
                fill={fill}
                stroke={stroke}
            />
            <rect
                x={farArmStart}
                y="14"
                width={armLength}
                height="2"
                fill={fill}
                stroke={stroke}
            />
        </svg>
    );
}

type MeasuredImageAreaDraft = ImageAreaDraft & {
    surfaceWidth: number;
    surfaceHeight: number;
};

function UndersizedDraft({
    rect,
    surfaceWidth,
    surfaceHeight,
}: {
    rect: ImageAreaRect;
    surfaceWidth: number;
    surfaceHeight: number;
}) {
    const outsideClipId = useId();

    const geometry = buildUndersizedDraftGeometry(
        rect,
        surfaceWidth,
        surfaceHeight,
    );

    if (!geometry) {
        return null;
    }

    const {
        x0,
        y0,
        x1,
        y1,
        width,
        height,
        cornerPath,
        dashPath,
    } = geometry;

    const isLine = width === 0 || height === 0;

    const clipPadding = rect.drawnWidth
        ? IMAGE_PADDING_PX + 8
        : 8;

    const outsideClipPath = [
        // Include the complete exterior stroke, even
        // when the draft reaches the image boundary.
        `M ${-clipPadding} ${-clipPadding}`,
        `H ${surfaceWidth + clipPadding}`,
        `V ${surfaceHeight + clipPadding}`,
        `H ${-clipPadding}`,
        "Z",

        // Exclude the interior of the redaction draft.
        `M ${x0} ${y0}`,
        `H ${x1}`,
        `V ${y1}`,
        `H ${x0}`,
        "Z",
    ].join(" ");

    return (
        <svg
            className="jr-image-area-draft--too-small"
            viewBox={`0 0 ${surfaceWidth} ${surfaceHeight}`}
            preserveAspectRatio="none"
            aria-hidden="true"
            focusable="false"
        >
            {!isLine && (
                <defs>
                    <clipPath
                        id={outsideClipId}
                        clipPathUnits="userSpaceOnUse"
                    >
                        <path
                            d={outsideClipPath}
                            clipRule="evenodd"
                        />
                    </clipPath>
                </defs>
            )}

            {/* Render the background first so it does not
                tint the independently drawn white border. */}
            {!isLine && (
                <rect
                    className="jr-image-area-draft__background"
                    x={x0}
                    y={y0}
                    width={width}
                    height={height}
                />
            )}

            <g
                className="jr-image-area-draft__outer"
                clipPath={
                    isLine
                        ? undefined
                        : `url(#${outsideClipId})`
                }
            >
                {/* Fixed image-coordinate dash pattern. */}
                {dashPath && (
                    <path
                        className="jr-image-area-draft__dashes"
                        d={dashPath}
                    />
                )}

                {/* Corners remain attached to the draft. */}
                <path
                    className="jr-image-area-draft__corners"
                    d={cornerPath}
                />
            </g>

            {/* The continuous dark stroke sits above
                the wider white decorative stroke. */}
            <g className="jr-image-area-draft__inner">
                {isLine ? (
                    <line
                        x1={x0}
                        y1={y0}
                        x2={x1}
                        y2={y1}
                    />
                ) : (
                    <rect
                        x={x0}
                        y={y0}
                        width={width}
                        height={height}
                    />
                )}
            </g>
        </svg>
    );
}

function ImageAreaGuidance({ id }: { id: string }) {
    return (
        <details
            className="govuk-details jr-image-area-guidance"
            id={id}
        >
            <summary className="govuk-details__summary">
                <span className="govuk-details__summary-text">
                    How to redact areas of the image
                </span>
            </summary>

            <div className="govuk-details__text">
                <h3 className="govuk-heading-s">
                    Redacting an area
                </h3>
                <p className="govuk-body">
                    Click and drag to draw a box over what you want to redact,
                    or click one corner to start drawing a box, then the
                    opposite corner to complete the box.
                </p>

                <h3 className="govuk-heading-s">
                    Removing a redaction
                </h3>
                <p className="govuk-body">
                    Click on the box you want to remove, and click the
                    ‘Remove redaction’ link that appears.
                </p>

                <h3 className="govuk-heading-s">
                    Keyboard users
                </h3>
                <p className="govuk-body">
                    Focus on the image to show the cursor. Move the cursor
                    using the arrow keys. Hold shift while pressing the
                    arrow keys to make smaller movements. Start and finish
                    redaction boxes with the enter key.
                </p>

                <h3 className="govuk-heading-s">
                    Voice control users
                </h3>
                <p className="govuk-body govuk-!-margin-bottom-0">
                    Use the grid overlay to place the corners of a
                    redaction box.
                </p>
            </div>
        </details>
    );
}

export default function ImageRedactionFrame({
    image,
    pageNumber,
    imageNumber,
    isPreviewMode,
    isRedactMode = true,
    isManuallyRedacted,
    areas = [],
    onToggle,
    onAddArea,
    onRemoveArea,
    showButton = true,
}: ImageRedactionFrameProps) {
    const labelId = useId();
    const guidanceId = useId();

    const imageSurfaceRef = useRef<HTMLDivElement>(null);
    const areaOverlayRef = useRef<HTMLDivElement>(null);
    const removeButtonRef = useRef<HTMLButtonElement>(null);
    const pointerRef = useRef<PointerGesture | null>(null);
    const pendingCreatedAreaIdRef = useRef<string | null>(null);
    const actionId = useId();

    const [menu, setMenu] = useState<{
        id: string | null;
        trigger: HTMLButtonElement;
        x: number;
        y: number;
        keyboard: boolean;
    } | null>(null);

    const pendingRemoval = useRef<{
        area: ManualImageAreaDecision | null;
        keyboard: boolean;
    } | null>(null);

    const drawingFocusOriginRef =
        useRef<HTMLButtonElement | null>(null);

    const pendingCreatedAreaFocusFromRef =
        useRef<HTMLButtonElement | null>(null);

    const [anchor, setAnchor] = useState<ImagePoint | null>(null);
    const [draft, setDraft] =
        useState<MeasuredImageAreaDraft | null>(null);
    const [cursor, setCursor] = useState<ImagePoint>(CENTRE);
    const [keyboardActive, setKeyboardActive] = useState(false);
    const pointerFocusRef = useRef(false);

    const [restoredAreaFocusId, setRestoredAreaFocusId] =
        useState<string | null>(null);
    const [announcement, setAnnouncement] = useState({
        text: "",
        revision: 0,
    });

    const dimensions = imageDimensions(image);

    const verifiedImages = useContext(
        ReviewImageAssetsContext,
    );

    const imageSrc = verifiedImages
        ? verifiedImages.sources.get(
            reviewImageAssetKey(
                pageNumber,
                image.imageId,
            ),
        ) ?? null
        : image.imageUrl
            ? `${process.env.NEXT_PUBLIC_API_BASE_URL ?? ""}${image.imageUrl}`
            : null;

    const [loadedImageSrc, setLoadedImageSrc] = useState<string | null>(
        null,
    );

    const isImageLoaded = (
        Boolean(imageSrc) &&
        loadedImageSrc === imageSrc
    );

    const editable = (
        showButton &&
        isRedactMode &&
        !isPreviewMode
    );

    const showSelectInset = (
        showButton &&
        !isRedactMode &&
        !isPreviewMode
    );

    const canDraw = (
        editable &&
        !isManuallyRedacted &&
        dimensions.valid &&
        isImageLoaded &&
        Boolean(onAddArea)
    );

    const hasTargets = (
        editable &&
        isImageLoaded &&
        !isManuallyRedacted &&
        areas.length > 0
    );

    const [surfaceSize, setSurfaceSize] = useState({
        width: 0,
        height: 0,
    });

    const orderedAreas = [...areas].sort(
        (left, right) => left.areaNumber - right.areaNumber,
    );

    const canRemove = (
        editable &&
        isImageLoaded &&
        (
            isManuallyRedacted ||
            Boolean(onRemoveArea)
        )
    );

    const resolvedImageNumber =
        imageNumber ?? image.imageNumber;

    const label = (
        typeof resolvedImageNumber === "number" &&
        Number.isSafeInteger(resolvedImageNumber) &&
        resolvedImageNumber > 0
    )
        ? `Image ${resolvedImageNumber}`
        : `Image on page ${pageNumber}`;

    const {
        preferredWidth,
        minimumWidth,
    } = imageDisplayWidths(
        dimensions.width,
        dimensions.height,
        dimensions.valid,
    );

    const panelStyle = {
        "--jr-image-width": `${preferredWidth}px`,
        "--jr-image-min-width": `${minimumWidth}px`,
    } as CSSProperties;

    const frameStyle: CSSProperties = {
        aspectRatio: `${dimensions.width} / ${dimensions.height}`,
    };

    function announce(text: string) {
        setAnnouncement(previous => ({
            text,
            revision: previous.revision + 1,
        }));
    }

    useEffect(() => {
        if (!canDraw) {
            pointerRef.current = null;
            drawingFocusOriginRef.current = null;
            pendingCreatedAreaFocusFromRef.current = null;
            setAnchor(null);
            setDraft(null);
            setKeyboardActive(false);
        }
    }, [canDraw]);

    useEffect(() => {
        if (!editable) {
            pendingCreatedAreaIdRef.current = null;
            drawingFocusOriginRef.current = null;
            pendingCreatedAreaFocusFromRef.current = null;
            setRestoredAreaFocusId(null);
            setMenu(null);
            setAnnouncement(previous => ({
                text: "",
                revision: previous.revision + 1,
            }));
        }
    }, [editable]);

    // Promote the action before measuring its position.
    // Keep it inside the Review interaction and accessibility tree.
    useLayoutEffect(() => {
        if (!menu) {
            return;
        }

        const action = removeButtonRef.current;

        if (
            !action ||
            !canRemove ||
            !menu.trigger.isConnected
        ) {
            setMenu(null);
            return;
        }

        if (
            typeof action.showPopover === "function" &&
            !action.popover
        ) {
            action.popover = "manual";
            action.showPopover();
        }
    }, [menu, canRemove, areas, isManuallyRedacted]);

    useRedactionRemoveMenuPosition(
        removeButtonRef,
        menu,
    );

    useLayoutEffect(() => {
        const action = removeButtonRef.current;

        if (!menu || !action) {
            return;
        }

        const trigger = menu.trigger;

        if (menu.keyboard) {
            action.focus({ preventScroll: true });
        }

        function dismiss() {
            setMenu(null);
        }

        function outside(event: Event) {
            if (
                event.target instanceof Node &&
                !action?.contains(event.target) &&
                !trigger.contains(event.target)
            ) {
                dismiss();
            }
        }

        function escape(event: globalThis.KeyboardEvent) {
            if (event.key !== "Escape") {
                return;
            }

            event.preventDefault();
            event.stopPropagation();

            dismiss();

            trigger.focus({
                preventScroll: true,
            });
        }

        document.addEventListener("pointerdown", outside, true);
        document.addEventListener("focusin", outside, true);
        document.addEventListener("keydown", escape, true);

        window.addEventListener("scroll", dismiss, true);
        window.addEventListener("resize", dismiss);

        return () => {
            document.removeEventListener("pointerdown", outside, true);
            document.removeEventListener("focusin", outside, true);
            document.removeEventListener("keydown", escape, true);

            window.removeEventListener("scroll", dismiss, true);
            window.removeEventListener("resize", dismiss);
        };
    }, [menu]);

    // Confirm removal against the updated decisions before
    // announcing success or transferring keyboard focus.
    useLayoutEffect(() => {
        const pending = pendingRemoval.current;

        if (!pending) {
            return;
        }

        pendingRemoval.current = null;

        const { area, keyboard } = pending;

        if (
            !editable ||
            !isImageLoaded ||
            isManuallyRedacted ||
            (
                area &&
                areas.some(item => item.areaId === area.areaId)
            )
        ) {
            return;
        }

        if (keyboard) {
            const previous = area && orderedAreas.filter(
                item => item.areaNumber < area.areaNumber,
            ).at(-1);

            const button = previous && Array.from(
                areaOverlayRef.current
                    ?.querySelectorAll<HTMLButtonElement>(
                        "button[data-area-id]:not(:disabled)",
                    ) ?? [],
            ).find(item =>
                item.dataset.areaId === previous.areaId,
            );

            (button || imageSurfaceRef.current)?.focus();
        }

        announce(
            area
                ? `Redaction area ${area.areaNumber} removed.`
                : `${label} redaction removed.`,
        );
    });

    useEffect(() => {
        const surface = imageSurfaceRef.current;

        if (!surface || (!canDraw && !hasTargets)) {
            return;
        }

        const measure = () => {
            const bounds = surface.getBoundingClientRect();

            if (hasTargets) {
                const { width, height } = bounds;

                setSurfaceSize(previous =>
                    previous.width === width &&
                    previous.height === height
                        ? previous
                        : { width, height },
                );
            }

            setDraft(previous => {
                if (!previous) {
                    return previous;
                }

                if (bounds.width <= 0 || bounds.height <= 0) {
                    return previous;
                }

                const rect = resizedArea(
                    previous.rect,
                    bounds.width,
                    bounds.height,
                );

                const tooSmall = normalizedImageArea(
                    { x: rect.x0, y: rect.y0 },
                    { x: rect.x1, y: rect.y1 },
                    bounds.width,
                    bounds.height,
                ) === null;

                const dimensionsUnchanged =
                    previous.surfaceWidth === bounds.width &&
                    previous.surfaceHeight === bounds.height;

                if (
                    tooSmall === previous.tooSmall &&
                    dimensionsUnchanged
                ) {
                    return previous;
                }

                return {
                    ...previous,
                    rect,
                    tooSmall,
                    surfaceWidth: bounds.width,
                    surfaceHeight: bounds.height,
                };
            });
        };

        if (hasTargets) {
            measure();
        }

        if (typeof ResizeObserver === "undefined") {
            return;
        }

        const observer = new ResizeObserver(measure);

        observer.observe(surface);

        return () => observer.disconnect();
    }, [canDraw, hasTargets]);

    useEffect(() => {
        if (!canDraw || !keyboardActive) {
            return;
        }

        const crosshair = imageSurfaceRef.current
            ?.closest(".jr-review-image-panel")
            ?.querySelector(".jr-image-area-crosshair");

        crosshair?.scrollIntoView?.({
            block: "nearest",
            inline: "nearest",
            behavior: "instant",
        });
    }, [canDraw, keyboardActive, cursor.x, cursor.y]);

    useEffect(() => {
        const areaId = pendingCreatedAreaIdRef.current;

        if (!areaId) {
            return;
        }

        const created = areas.find(
            area => area.areaId === areaId,
        );

        if (!created) {
            return;
        }

        const focusOrigin =
            pendingCreatedAreaFocusFromRef.current;

        pendingCreatedAreaIdRef.current = null;
        pendingCreatedAreaFocusFromRef.current = null;

        if (
            editable &&
            !isManuallyRedacted &&
            focusOrigin
        ) {
            const activeElement = document.activeElement;

            const stillOwnsFocus =
                activeElement === focusOrigin ||
                activeElement === imageSurfaceRef.current;

            if (stillOwnsFocus) {
                const target = Array.from(
                    areaOverlayRef.current
                        ?.querySelectorAll<HTMLButtonElement>(
                            ".jr-image-area--interactive",
                        ) ?? [],
                ).find(button =>
                    button.dataset.areaId === created.areaId,
                );

                if (target && !target.disabled) {
                    target.focus();

                    if (document.activeElement === target) {
                        setRestoredAreaFocusId(created.areaId);
                    }
                }
            }
        }

        setAnnouncement(previous => ({
            text: `Redaction area ${created.areaNumber} created.`,
            revision: previous.revision + 1,
        }));
    }, [areas, editable, isManuallyRedacted]);

    function imageBounds() {
        const bounds =
            imageSurfaceRef.current?.getBoundingClientRect();

        if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
            return null;
        }

        return bounds;
    }

    function pointFromPointer(event: PointerEvent<HTMLElement>) {
        const bounds = imageBounds();

        if (!bounds) {
            return null;
        }

        if (
            !Number.isFinite(event.clientX) ||
            !Number.isFinite(event.clientY)
        ) {
            return null;
        }

        return drawingPoint(
            {
                x: (event.clientX - bounds.left) / bounds.width,
                y: (event.clientY - bounds.top) / bounds.height,
            },
            bounds.width,
            bounds.height,
        );
    }

    function updateDraft(start: ImagePoint, end: ImagePoint) {
        const bounds = imageBounds();

        if (
            !bounds ||
            ![start.x, start.y, end.x, end.y].every(Number.isFinite)
        ) {
            setDraft(null);
            return;
        }

        const rect = drawingRect(
            start,
            end,
            bounds.width,
            bounds.height,
        );

        if (rect.x0 === rect.x1 && rect.y0 === rect.y1) {
            setDraft(null);
            return;
        }

        const validArea = normalizedImageArea(
            start,
            end,
            bounds.width,
            bounds.height,
        );

        setDraft({
            rect,
            tooSmall: validArea === null,
            surfaceWidth: bounds.width,
            surfaceHeight: bounds.height,
        });
    }

    function cancelDrawing() {
        pointerRef.current = null;
        drawingFocusOriginRef.current = null;
        setAnchor(null);
        setDraft(null);
    }

    function completeArea(start: ImagePoint, end: ImagePoint) {
        const bounds = imageBounds();

        if (!canDraw || !bounds || !onAddArea) {
            return false;
        }

        const rect = normalizedImageArea(
            start,
            end,
            bounds.width,
            bounds.height,
        );

        if (!rect) {
            const drawn = drawingRect(
                start,
                end,
                bounds.width,
                bounds.height,
            );

            if (
                drawn.x1 > drawn.x0 &&
                drawn.y1 > drawn.y0 &&
                !overlapsImage(drawn)
            ) {
                announce(
                    "Choose an area that overlaps the image.",
                );
                return false;
            }

            announce(
                `Choose an area at least ${MIN_IMAGE_AREA_WIDTH_PX} pixels wide and ${MIN_IMAGE_AREA_HEIGHT_PX} pixels high.`,
            );
            return false;
        }

        const focusOrigin = drawingFocusOriginRef.current;

        const createdAreaId = onAddArea(
            pageNumber,
            image.imageId,
            rect,
        );

        pendingCreatedAreaIdRef.current =
            typeof createdAreaId === "string"
                ? createdAreaId
                : null;

        pendingCreatedAreaFocusFromRef.current =
            typeof createdAreaId === "string"
                ? focusOrigin
                : null;

        cancelDrawing();
        return true;
    }

    function openRemoval(
        id: string | null,
        trigger: HTMLButtonElement,
        pointer?: {
            clientX: number;
            clientY: number;
        },
    ) {
        if (!canRemove || trigger.disabled || anchor || draft) {
            return;
        }

        if (menu?.trigger === trigger) {
            setMenu(null);
            return;
        }

        // When switching from keyboard navigation to pointer
        // interaction, keep focus on the area being acted on.
        // Ordinary pointer use must not initiate a focus journey.
        const focused = document.activeElement;

        if (
            pointer &&
            focused instanceof HTMLButtonElement &&
            focused !== trigger &&
            focused.matches(".jr-image-area--interactive") &&
            areaOverlayRef.current?.contains(focused)
        ) {
            trigger.focus({ preventScroll: true });
        }

        const box = trigger.getBoundingClientRect();

        setMenu({
            id,
            trigger,
            keyboard: !pointer,
            x: pointer?.clientX ?? box.left + box.width / 2,
            y: pointer?.clientY ?? box.top + box.height / 2,
        });
    }

    function startPointer(
        event: PointerEvent<HTMLElement>,
        areaId?: string | null,
    ) {
        if (
            !editable ||
            event.button !== 0 ||
            event.isPrimary === false
        ) {
            return;
        }

        if (
            event.ctrlKey ||
            !isImageLoaded ||
            (!canDraw && areaId === undefined)
        ) {
            return;
        }

        const point = pointFromPointer(event);

        if (!point) {
            return;
        }

        event.preventDefault();

        if (!anchor) {
            pendingCreatedAreaFocusFromRef.current = null;

            const activeElement = document.activeElement;

            drawingFocusOriginRef.current =
                activeElement instanceof HTMLButtonElement &&
                    activeElement.matches(
                        ".jr-image-area--interactive:not(:disabled)",
                    ) &&
                    areaOverlayRef.current?.contains(activeElement)
                    ? activeElement
                    : null;
        }

        if (areaId === undefined && canDraw) {
            pointerFocusRef.current = true;

            imageSurfaceRef.current?.focus({
                preventScroll: true,
            });

            pointerFocusRef.current = false;
        }

        setKeyboardActive(false);


        pointerRef.current = {
            pointerId: event.pointerId,
            start: point,
            clientX: event.clientX,
            clientY: event.clientY,
            areaId,
        };

        event.currentTarget.setPointerCapture?.(event.pointerId);
    }

    function movePointer(event: PointerEvent<HTMLElement>) {
        const gesture = pointerRef.current;

        if (gesture && gesture.pointerId !== event.pointerId) {
            return;
        }

        // Once the gesture becomes a drag, returning to the
        // starting point must never activate an existing area.
        if (
            gesture &&
            Math.hypot(
                event.clientX - gesture.clientX,
                event.clientY - gesture.clientY,
            ) >= DRAG_THRESHOLD_PX
        ) {
            gesture.dragged = true;
            setMenu(null);
        }

        if (!canDraw) {
            return;
        }

        const point = pointFromPointer(event);

        if (!point) {
            return;
        }

        setKeyboardActive(false);

        if (anchor) {
            updateDraft(anchor, point);
        } else if (gesture?.dragged) {
            updateDraft(gesture.start, point);
        }
    }

    function finishPointer(event: PointerEvent<HTMLElement>) {
        const gesture = pointerRef.current;

        if (!gesture || gesture.pointerId !== event.pointerId) {
            return;
        }

        pointerRef.current = null;

        if (!editable) {
            cancelDrawing();
            return;
        }

        const point = pointFromPointer(event);

        if (!point) {
            cancelDrawing();
            return;
        }

        const distance = Math.hypot(
            event.clientX - gesture.clientX,
            event.clientY - gesture.clientY,
        );

        if (anchor && canDraw) {
            if (!completeArea(anchor, point)) {
                cancelDrawing();
            }

            return;
        }

        if (
            gesture.dragged ||
            distance >= DRAG_THRESHOLD_PX
        ) {
            if (!canDraw || !completeArea(gesture.start, point)) {
                cancelDrawing();
            }
            return;
        }

        if (gesture.areaId !== undefined) {
            drawingFocusOriginRef.current = null;

            if (event.currentTarget instanceof HTMLButtonElement) {
                openRemoval(
                    gesture.areaId,
                    event.currentTarget,
                    event,
                );
            }

            return;
        }

        if (canDraw) {
            setAnchor(gesture.start);
            setDraft(null);
            announce(
                "First corner selected. Select the opposite corner.",
            );
        }
    }

    function handleImageKeyboard(
        event: KeyboardEvent<HTMLDivElement>,
    ) {
        if (!canDraw) {
            return;
        }

        if (event.key === "Escape") {
            event.preventDefault();
            cancelDrawing();
            announce("Area drawing cancelled.");
            return;
        }

        if (event.key === "Enter" && !event.repeat) {
            event.preventDefault();
            setKeyboardActive(true);

            if (!anchor) {
                drawingFocusOriginRef.current = null;
                pendingCreatedAreaFocusFromRef.current = null;

                setAnchor(cursor);
                announce("First corner selected.");
            } else {
                completeArea(anchor, cursor);
            }

            return;
        }

        const directions: Record<string, {
            x: number;
            y: number;
            direction: string;
            edge: string;
        }> = {
            ArrowLeft: {
                x: -1, y: 0,
                direction: "left", edge: "left",
            },
            ArrowRight: {
                x: 1, y: 0,
                direction: "right", edge: "right",
            },
            ArrowUp: {
                x: 0, y: -1,
                direction: "up", edge: "top",
            },
            ArrowDown: {
                x: 0, y: 1,
                direction: "down", edge: "bottom",
            },
        };

        const direction = directions[event.key];

        if (!direction) {
            return;
        }

        event.preventDefault();

        const bounds = imageBounds();

        if (!bounds) {
            return;
        }

        const step = event.shiftKey ? 10 : 40;

        const { width, height } = bounds;

        const current = drawingPoint(
            cursor,
            width,
            height,
        );

        const next = drawingPoint(
            {
                x: current.x + direction.x * step / width,
                y: current.y + direction.y * step / height,
            },
            width,
            height,
        );

        setCursor(next);
        setKeyboardActive(true);

        if (anchor) {
            updateDraft(anchor, next);
        }

        if (next.x === current.x && next.y === current.y) {
            announce(
                `Cursor cannot move further ${direction.direction}.`,
            );
        } else if (
            (
                direction.x !== 0 &&
                (
                    next.x === -IMAGE_PADDING_PX / width ||
                    next.x === 1 + IMAGE_PADDING_PX / width
                )
            ) ||
            (
                direction.y !== 0 &&
                (
                    next.y === -IMAGE_PADDING_PX / height ||
                    next.y === 1 + IMAGE_PADDING_PX / height
                )
            )
        ) {
            announce(`Cursor moved to ${direction.edge} edge.`);
        } else {
            announce(
                `Cursor moved ${direction.direction} ${step} pixels.`,
            );
        }
    }

    function renderArea(area: ManualImageAreaDecision | null) {
        // A null area represents a previously saved whole-image
        // decision. Newly drawn full-image areas have ordinary IDs.
        const id = area?.areaId ?? null;

        const key = area
            ? `area:${area.areaId}`
            : "whole";

        const name = area
            ? `Redaction area ${area.areaNumber}`
            : `${label} redaction`;

        const rect = area?.rect ?? {
            x0: 0, y0: 0, x1: 1, y1: 1,
        };

        const base = area
            ? "jr-image-area"
            : "jr-image-area jr-image-area--whole";

        if (isPreviewMode || !showButton) {
            return (
                <div
                    key={key}
                    aria-hidden="true"
                    style={rectangleStyle(rect)}
                    className={
                        base + (
                            isPreviewMode
                                ? " jr-image-area--preview"
                                : ""
                        )
                    }
                />
            );
        }

        const open = canRemove && menu?.id === id;

        const target = (
            area &&
            hasTargets &&
            !anchor &&
            !draft
        )
            ? imageAreaTargetSize(
                rect,
                surfaceSize.width,
                surfaceSize.height,
            )
            : null;

        return (
            <Fragment key={key}>
                <button
                    type="button"
                    className={`${base} jr-image-area--interactive`}
                    style={rectangleStyle(rect)}
                    data-area-id={id ?? undefined}
                    data-restored-focus={
                        id && restoredAreaFocusId === id
                            ? true
                            : undefined
                    }
                    aria-label={name}
                    aria-expanded={open}
                    aria-controls={open ? actionId : undefined}
                    disabled={!canRemove}
                    onFocus={() => announce(`${name}.`)}
                    onBlur={() => setRestoredAreaFocusId(null)}
                    onPointerDown={event => startPointer(event, id)}
                    onPointerEnter={movePointer}
                    onPointerMove={movePointer}
                    onPointerUp={finishPointer}
                    onPointerCancel={cancelDrawing}
                    onLostPointerCapture={event => {
                        if (
                            pointerRef.current?.pointerId ===
                            event.pointerId
                        ) {
                            cancelDrawing();
                        }
                    }}
                    onClick={event => {
                        // Pointer activation is handled on release.
                        // Preserve keyboard and assistive activation.
                        if (event.detail === 0) {
                            openRemoval(id, event.currentTarget);
                        }
                    }}
                >
                    {target && (
                        <span
                            aria-hidden="true"
                            className="jr-image-area__target"
                            style={target}
                        />
                    )}
                </button>

                {open && (
                    <button
                        id={actionId}
                        ref={removeButtonRef}
                        type="button"
                        className="jr-image-remove-action"
                        onKeyDown={event => {
                            if (
                                event.repeat &&
                                event.key === "Enter"
                            ) {
                                event.preventDefault();
                            }
                        }}
                        onClick={event => {
                            event.stopPropagation();

                            if (
                                !canRemove ||
                                event.currentTarget.closest("[inert]")
                            ) {
                                return;
                            }

                            pendingRemoval.current = {
                                area,
                                keyboard: event.detail === 0,
                            };

                            setMenu(null);

                            if (area) {
                                onRemoveArea?.(
                                    pageNumber,
                                    image.imageId,
                                    area.areaId,
                                );
                            } else {
                                onToggle(pageNumber, image.imageId);
                            }
                        }}
                    >
                        Remove redaction
                    </button>
                )}
            </Fragment>
        );
    }

    const areaOverlay = (
        <div
            ref={areaOverlayRef}
            className="jr-review-image-area-overlay"
            data-drawing={Boolean(anchor || draft)}
        >
            {isManuallyRedacted
                ? renderArea(null)
                : orderedAreas.map(renderArea)}
        </div>
    );

    const draftOverlay = canDraw && (
        <div
            aria-hidden="true"
            className="jr-image-area-draft-overlay"
        >
            {draft && (
                draft.tooSmall ? (
                    <UndersizedDraft
                        rect={draft.rect}
                        surfaceWidth={draft.surfaceWidth}
                        surfaceHeight={draft.surfaceHeight}
                    />
                ) : (
                    <div
                        className="jr-image-area jr-image-area--draft"
                        style={rectangleStyle(draft.rect)}
                    />
                )
            )}

            {keyboardActive && (
                <Crosshair
                    point={cursor}
                    isDrawing={Boolean(anchor || draft)}
                />
            )}
        </div>
    );

    return (
        <section
            className={[
                "jr-review-image-panel",
                isPreviewMode
                    ? "jr-review-image-panel--preview"
                    : "",
            ].filter(Boolean).join(" ")}
            style={panelStyle}
            aria-labelledby={labelId}
        >
            <div className="jr-review-image-stage">
                <div
                    ref={imageSurfaceRef}
                    className="jr-review-image-frame"
                    style={frameStyle}
                    role={showButton && !isPreviewMode ? "button" : undefined}
                    aria-label={
                        showButton && !isPreviewMode
                            ? `Draw a redaction area on ${label}`
                            : undefined
                    }
                    aria-describedby={
                        showButton && !isPreviewMode
                            ? guidanceId
                            : undefined
                    }
                    aria-disabled={
                        showButton && !isPreviewMode
                            ? !canDraw
                            : undefined
                    }
                    tabIndex={
                        isManuallyRedacted
                            ? undefined
                            : canDraw ? 0 : -1
                    }
                    data-can-draw={canDraw}
                    onFocus={() => {
                        if (!canDraw || pointerFocusRef.current) {
                            return;
                        }

                        setCursor(CENTRE);
                        setKeyboardActive(true);
                        cancelDrawing();

                        if (!pendingRemoval.current) {
                            announce(
                                `${label} focussed. Cursor at centre of image.`,
                            );
                        }
                    }}
                    onBlur={() => {
                        cancelDrawing();
                        setKeyboardActive(false);
                    }}
                    onKeyDown={handleImageKeyboard}
                    onPointerEnter={movePointer}
                    onPointerDown={event => startPointer(event)}
                    onPointerMove={movePointer}
                    onPointerUp={finishPointer}
                    onPointerCancel={() => {
                        cancelDrawing();
                    }}
                    onLostPointerCapture={event => {
                        if (
                            pointerRef.current?.pointerId === event.pointerId
                        ) {
                            cancelDrawing();
                        }
                    }}
                >
                    {imageSrc ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            key={imageSrc}
                            src={imageSrc}
                            alt={image.alt || label}
                            aria-labelledby={labelId}
                            className="jr-review-image"
                            draggable={false}
                            onLoad={event => {
                                if (
                                    verifiedImages &&
                                    (
                                        event.currentTarget.naturalWidth <= 0 ||
                                        event.currentTarget.naturalHeight <= 0
                                    )
                                ) {
                                    setLoadedImageSrc(null);

                                    verifiedImages.reportFailure(
                                        pageNumber,
                                        image.imageId,
                                        imageSrc,
                                    );

                                    return;
                                }

                                setLoadedImageSrc(imageSrc);

                                verifiedImages?.reportRendered(
                                    pageNumber,
                                    image.imageId,
                                    imageSrc,
                                );
                            }}
                            onError={() => {
                                setLoadedImageSrc(null);

                                verifiedImages?.reportFailure(
                                    pageNumber,
                                    image.imageId,
                                    imageSrc,
                                );
                            }}
                        />
                    ) : (
                        <div
                            className="jr-review-image-placeholder"
                            role="img"
                            aria-labelledby={labelId}
                        >
                            Image preview unavailable
                        </div>
                    )}
                </div>

                {areaOverlay}
                {draftOverlay}
            </div>

            <h2
                id={labelId}
                className="govuk-visually-hidden jr-review-image-title"
            >
                {label}
            </h2>

            {showButton && (
                <div className="jr-image-controls">
                    <div
                        className="govuk-inset-text jr-image-select-inset"
                        aria-hidden={!showSelectInset ? true : undefined}
                        inert={!showSelectInset ? true : undefined}
                        style={{
                            visibility: showSelectInset
                                ? "visible"
                                : "hidden",
                        }}
                    >
                        Turn on redact mode to make changes to this image.
                    </div>

                    <div
                        className="jr-image-area-guidance-slot"
                        inert={isPreviewMode ? true : undefined}
                    >
                        <ImageAreaGuidance id={guidanceId} />
                    </div>
                </div>
            )}

            {showButton && !isPreviewMode && (
                <div
                    role="status"
                    aria-live="polite"
                    aria-atomic="true"
                    className="govuk-visually-hidden"
                >
                    <span key={announcement.revision}>
                        {announcement.text}
                    </span>
                </div>
            )}
        </section>
    );
}
