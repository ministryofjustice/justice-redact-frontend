import { buildUndersizedDraftGeometry } from "../undersizedDraftGeometry";
import {
    useContext,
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
    imageDisplayWidths,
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
    areaId?: string;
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

function rectangleStyle(rect: ImageAreaRect): CSSProperties {
    return {
        left: `${rect.x0 * 100}%`,
        top: `${rect.y0 * 100}%`,
        width: `${(rect.x1 - rect.x0) * 100}%`,
        height: `${(rect.y1 - rect.y0) * 100}%`,
    };
}

function SelectionCheckmark() {
    return (
        <svg
            className="jr-image-area-checkmark"
            width="26"
            height="21"
            viewBox="0 0 26 21"
            aria-hidden="true"
            focusable="false"
        >
            <path
                d="M19.7256 2.80664L10.3506 12.0374L5.97559 7.72972L2.85059 10.8066L10.3506 18.1913L22.8506 5.88356L19.7256 2.80664Z"
                className="jr-image-area-checkmark__path"
                strokeLinejoin="miter"
                paintOrder="stroke fill"
            />
        </svg>
    );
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
                left: `${point.x * 100}%`,
                top: `${point.y * 100}%`,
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

    const clipPadding = 8;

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
                    Drawing a redaction area
                </h3>
                <ol className="govuk-list govuk-list--number">
                    <li>
                        Move the cursor to where you want to start the
                        redaction area and select that point. (If you’re
                        using a keyboard, focus on the image to show the
                        cursor.)
                    </li>
                    <li>
                        Move the cursor until you’ve drawn the correct
                        redaction area.
                    </li>
                    <li>
                        Select the opposite corner to complete the
                        redaction area.
                    </li>
                </ol>

                <h3 className="govuk-heading-s">
                    Removing a redaction area
                </h3>
                <ol className="govuk-list govuk-list--number">
                    <li>Focus on a redaction area and select it.</li>
                    <li>
                        Select more redaction areas if you want to
                        remove more than one.
                    </li>
                    <li>Select the ‘Remove redactions’ button.</li>
                </ol>

                <h3 className="govuk-heading-s">Keyboard users</h3>
                <p className="govuk-body">
                    Move the cursor using the arrow keys. Make smaller
                    movements by holding shift while pressing the
                    arrow keys. Start and finish redaction areas with
                    the enter key.
                </p>

                <h3 className="govuk-heading-s">
                    Voice control users
                </h3>
                <p className="govuk-body govuk-!-margin-bottom-0">
                    Use the grid overlay to choose where to start a
                    redaction area. Say “single click” to start the
                    area. Move the cursor and say “single click” to
                    finish the redaction area.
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
    const pendingFocusRef = useRef<"image" | "remove" | null>(null);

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
    const [selectedIds, setSelectedIds] = useState<string[]>([]);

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

    const orderedAreas = [...areas].sort(
        (left, right) => left.areaNumber - right.areaNumber,
    );

    const selectedAreas = areas.filter(
        area => selectedIds.includes(area.areaId),
    );

    const canRedactWhole = (
        editable &&
        isImageLoaded &&
        !isManuallyRedacted &&
        areas.length === 0
    );

    const canRemove = (
        editable &&
        isImageLoaded &&
        (
            isManuallyRedacted ||
            (
                selectedAreas.length > 0 &&
                Boolean(onRemoveArea)
            )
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

    const frameStyle: CSSProperties = {
        width: `${preferredWidth}px`,
        minWidth: `${minimumWidth}px`,
        maxWidth: "100%",
        aspectRatio: `${dimensions.width} / ${dimensions.height}`,
    };

    const overlayStyle: CSSProperties = {
        ...frameStyle,
        maxWidth: "calc(100% - 2px)",
    };

    const imageContainerStyle: CSSProperties = {
        width: `${preferredWidth + 2}px`,
        minWidth: `${minimumWidth + 2}px`,
        maxWidth: "100%",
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
            setSelectedIds([]);
            setAnnouncement(previous => ({
                text: "",
                revision: previous.revision + 1,
            }));
        }
    }, [editable]);

    useEffect(() => {
        if (!editable) {
            pendingFocusRef.current = null;
            return;
        }

        if (
            pendingFocusRef.current === "remove" &&
            isManuallyRedacted
        ) {
            pendingFocusRef.current = null;
            removeButtonRef.current?.focus();
        }

        if (
            pendingFocusRef.current === "image" &&
            !isManuallyRedacted
        ) {
            imageSurfaceRef.current?.focus();
            pendingFocusRef.current = null;
        }
    }, [editable, isManuallyRedacted, areas]);

    useEffect(() => {
        const surface = imageSurfaceRef.current;

        if (
            !canDraw ||
            !surface ||
            typeof ResizeObserver === "undefined"
        ) {
            return;
        }

        const observer = new ResizeObserver(() => {
            const bounds = surface.getBoundingClientRect();

            setDraft(previous => {
                if (!previous) {
                    return previous;
                }

                const { rect } = previous;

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
                    tooSmall,
                    surfaceWidth: bounds.width,
                    surfaceHeight: bounds.height,
                };
            });
        });

        observer.observe(surface);

        return () => observer.disconnect();
    }, [canDraw]);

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

        return {
            x: clamp01(
                (event.clientX - bounds.left) / bounds.width,
            ),
            y: clamp01(
                (event.clientY - bounds.top) / bounds.height,
            ),
        };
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

        const rect: ImageAreaRect = {
            x0: clamp01(Math.min(start.x, end.x)),
            y0: clamp01(Math.min(start.y, end.y)),
            x1: clamp01(Math.max(start.x, end.x)),
            y1: clamp01(Math.max(start.y, end.y)),
        };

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

    function toggleAreaSelection(areaId: string) {
        if (!editable || isManuallyRedacted) {
            return;
        }

        const area = areas.find(
            candidate => candidate.areaId === areaId,
        );

        if (!area) {
            return;
        }

        const selected = selectedIds.includes(areaId);

        setSelectedIds(previous =>
            selected
                ? previous.filter(id => id !== areaId)
                : [...previous, areaId],
        );

        announce(
            `Redaction area ${area.areaNumber} ${selected ? "deselected" : "selected"}.`,
        );
    }

    function startPointer(
        event: PointerEvent<HTMLElement>,
        areaId?: string,
    ) {
        if (
            !editable ||
            event.button !== 0 ||
            event.isPrimary === false
        ) {
            return;
        }

        if (!canDraw && !areaId) {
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

        if (!areaId && canDraw) {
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
        if (!canDraw) {
            return;
        }

        const point = pointFromPointer(event);

        if (!point) {
            return;
        }

        const gesture = pointerRef.current;

        if (gesture && gesture.pointerId !== event.pointerId) {
            return;
        }


        setKeyboardActive(false);


        if (anchor) {
            updateDraft(anchor, point);
            return;
        }

        if (gesture) {
            const distance = Math.hypot(
                event.clientX - gesture.clientX,
                event.clientY - gesture.clientY,
            );

            if (distance >= DRAG_THRESHOLD_PX) {
                updateDraft(gesture.start, point);
            }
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
            distance >= DRAG_THRESHOLD_PX &&
            canDraw
        ) {
            if (!completeArea(gesture.start, point)) {
                cancelDrawing();
            }
            return;
        }

        if (gesture.areaId) {
            drawingFocusOriginRef.current = null;
            toggleAreaSelection(gesture.areaId);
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

        const next = {
            x: clamp01(cursor.x + direction.x * step / bounds.width),
            y: clamp01(cursor.y + direction.y * step / bounds.height),
        };

        setCursor(next);
        setKeyboardActive(true);

        if (anchor) {
            updateDraft(anchor, next);
        }

        if (next.x === cursor.x && next.y === cursor.y) {
            announce(
                `Cursor cannot move further ${direction.direction}.`,
            );
        } else if (
            (direction.x !== 0 && (next.x === 0 || next.x === 1)) ||
            (direction.y !== 0 && (next.y === 0 || next.y === 1))
        ) {
            announce(`Cursor moved to ${direction.edge} edge.`);
        } else {
            announce(
                `Cursor moved ${direction.direction} ${step} pixels.`,
            );
        }
    }

    function redactWholeImage(keyboard: boolean) {
        if (!canRedactWhole) {
            return;
        }

        cancelDrawing();
        setSelectedIds([]);

        if (keyboard) {
            pendingFocusRef.current = "remove";
        }

        onToggle(pageNumber, image.imageId);
        announce(`${label} redacted.`);
    }

    function removeRedactions(keyboard: boolean) {
        if (!canRemove) {
            return;
        }

        if (keyboard) {
            pendingFocusRef.current = "image";
        }

        cancelDrawing();

        if (isManuallyRedacted) {
            onToggle(pageNumber, image.imageId);
            announce(`${label} redaction removed.`);
        } else {
            const numbers = selectedAreas
                .map(area => area.areaNumber)
                .sort((left, right) => left - right);

            selectedAreas.forEach(area => {
                onRemoveArea?.(
                    pageNumber,
                    image.imageId,
                    area.areaId,
                );
            });

            if (numbers.length === 1) {
                announce(`Redaction area ${numbers[0]} removed.`);
            } else {
                const last = numbers[numbers.length - 1];
                const earlier = numbers.slice(0, -1).join(", ");

                announce(
                    `Redaction areas ${earlier} and ${last} removed.`,
                );
            }
        }

        setSelectedIds([]);
    }

    const areaOverlay = (
        <div
            ref={areaOverlayRef}
            className="jr-review-image-area-overlay"
            style={overlayStyle}
            data-drawing={Boolean(anchor || draft)}
        >
            {isManuallyRedacted ? (
                <div
                    aria-hidden="true"
                    className={[
                        "jr-image-area",
                        "jr-image-area--whole",
                        isPreviewMode ? "jr-image-area--preview" : "",
                    ].filter(Boolean).join(" ")}
                    style={{
                        left: 0,
                        top: 0,
                        width: "100%",
                        height: "100%",
                    }}
                />
            ) : (
                orderedAreas.map(area => {
                    const selected = selectedIds.includes(area.areaId);
                    const areaLabel = `Redaction area ${area.areaNumber}`;

                    if (isPreviewMode || !showButton) {
                        return (
                            <div
                                key={area.areaId}
                                aria-hidden="true"
                                className={[
                                    "jr-image-area",
                                    isPreviewMode
                                        ? "jr-image-area--preview"
                                        : "",
                                ].filter(Boolean).join(" ")}
                                style={rectangleStyle(area.rect)}
                            />
                        );
                    }

                    return (
                        <button
                            key={area.areaId}
                            type="button"
                            className="jr-image-area jr-image-area--interactive"
                            data-area-id={area.areaId}
                            data-restored-focus={
                                restoredAreaFocusId === area.areaId
                                    ? true
                                    : undefined
                            }
                            style={rectangleStyle(area.rect)}
                            aria-label={areaLabel}
                            aria-pressed={selected}
                            disabled={!editable}
                            onFocus={() => announce(`${areaLabel}.`)}
                            onBlur={() => {
                                setRestoredAreaFocusId(previous =>
                                    previous === area.areaId
                                        ? null
                                        : previous,
                                );
                            }}
                            onPointerDown={event => startPointer(
                                event,
                                area.areaId,
                            )}
                            onPointerEnter={movePointer}
                            onPointerMove={movePointer}
                            onPointerUp={finishPointer}
                            onPointerCancel={() => {
                                cancelDrawing();
                            }}
                            onLostPointerCapture={event => {
                                if (
                                    pointerRef.current?.pointerId ===
                                    event.pointerId
                                ) {
                                    cancelDrawing();
                                }
                            }}
                            onClick={event => {
                                if (event.detail === 0) {
                                    toggleAreaSelection(area.areaId);
                                }
                            }}
                        >
                            {selected && <SelectionCheckmark />}
                        </button>
                    );
                })
            )}
        </div>
    );

    const draftOverlay = canDraw && (
        <div
            aria-hidden="true"
            className="jr-image-area-draft-overlay"
            style={overlayStyle}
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
            aria-labelledby={labelId}
        >
            <div
                className="jr-review-image-and-label"
                style={imageContainerStyle}
            >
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

                        if (pendingFocusRef.current !== "image") {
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

                <h2
                    id={labelId}
                    className="govuk-heading-s jr-review-image-title"
                >
                    {label}
                </h2>
            </div>

            {showButton ? (
                <div className="jr-image-controls">
                    <div className="jr-image-action-slot">
                        <div className="govuk-button-group jr-image-button-group">
                            {areaOverlay}
                            {draftOverlay}

                            <button
                                type="button"
                                className="govuk-button govuk-button--secondary jr-image-whole-button"
                                disabled={!canRedactWhole}
                                aria-hidden={showSelectInset ? true : undefined}
                                inert={isPreviewMode || showSelectInset ? true : undefined}
                                style={{
                                    visibility: showSelectInset
                                        ? "hidden"
                                        : undefined,
                                }}
                                onClick={event => redactWholeImage(event.detail === 0)}
                            >
                                Redact whole image
                            </button>

                            <button
                                ref={removeButtonRef}
                                type="button"
                                className="govuk-button govuk-button--warning jr-image-remove-button"
                                disabled={!canRemove}
                                aria-hidden={showSelectInset ? true : undefined}
                                inert={isPreviewMode || showSelectInset ? true : undefined}
                                style={{
                                    visibility: showSelectInset
                                        ? "hidden"
                                        : undefined,
                                }}
                                onClick={event => removeRedactions(event.detail === 0)}
                            >
                                Remove redactions
                            </button>
                        </div>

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
                    </div>

                    <div
                        className="jr-image-area-guidance-slot"
                        inert={isPreviewMode ? true : undefined}
                    >
                        <ImageAreaGuidance id={guidanceId} />
                    </div>
                </div>
            ) : (
                <>
                    {areaOverlay}
                    {draftOverlay}
                </>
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
