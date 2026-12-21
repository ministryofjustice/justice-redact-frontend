import type { ImageAreaRect } from "./types";

export type ImagePoint = {
    drawnWidth?: number;
    drawnHeight?: number;
    x: number;
    y: number;
};

export const MIN_IMAGE_AREA_WIDTH_PX = 8;
export const MIN_IMAGE_AREA_HEIGHT_PX = 8;
export const MIN_IMAGE_TARGET_PX = 24;
export const MAX_IMAGE_WIDTH_PX = 940;
export const MIN_IMAGE_DISPLAY_SIZE_PX = 260;

/**
 * Calculate preferred and minimum responsive image widths
 * without changing the original aspect ratio.
 *
 * Preserve the existing enlargement algorithm and prevent
 * further shrinking at the agreed display-size threshold.
 */
export function imageDisplayWidths(
    width: number,
    height: number,
    valid = true,
): {
    preferredWidth: number;
    minimumWidth: number;
} {
    if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0
    ) {
        return {
            preferredWidth: 200,
            minimumWidth: 200,
        };
    }

    // Preserve fallback dimensions for missing PDF geometry.
    if (!valid) {
        const preferredWidth = Math.min(
            width,
            MAX_IMAGE_WIDTH_PX,
        );

        return {
            preferredWidth,
            minimumWidth: preferredWidth,
        };
    }

    const closestDimensionBelowMinimum = Math.max(
        width < MIN_IMAGE_DISPLAY_SIZE_PX ? width : 0,
        height < MIN_IMAGE_DISPLAY_SIZE_PX ? height : 0,
    );

    const displayScale =
        closestDimensionBelowMinimum > 0
            ? MIN_IMAGE_DISPLAY_SIZE_PX /
                closestDimensionBelowMinimum
            : 1;

    const preferredWidth = Math.min(
        width * displayScale,
        MAX_IMAGE_WIDTH_PX,
    );

    // Stop responsive shrinking when the first relevant
    // dimension reaches the minimum display-size threshold.
    //
    // Preserve existing handling of small images and
    // exceptionally wide images subject to the width cap.
    const minimumWidth = Math.min(
        preferredWidth,
        Math.max(
            MIN_IMAGE_DISPLAY_SIZE_PX,
            MIN_IMAGE_DISPLAY_SIZE_PX * width / height,
        ),
    );

    return {
        preferredWidth,
        minimumWidth,
    };
}

export function clamp01(value: number): number {
    return Math.max(0, Math.min(1, value));
}

export const IMAGE_PADDING_PX = 20;

/**
 * Preserve proportional image coordinates and fixed CSS-pixel
 * padding distances when the rendered image changes size.
 */
function projectCoordinate(
    value: number,
    originalSize: number | undefined,
    currentSize: number,
): number {
    const edge = clamp01(value);

    const offset =
        (value - edge) * (originalSize ?? currentSize);

    const padding = Math.max(
        -IMAGE_PADDING_PX,
        Math.min(IMAGE_PADDING_PX, offset),
    );

    return edge + padding / currentSize;
}

export function drawingPoint(
    point: ImagePoint,
    width: number,
    height: number,
): ImagePoint {
    return {
        x: projectCoordinate(
            point.x,
            point.drawnWidth,
            width,
        ),
        y: projectCoordinate(
            point.y,
            point.drawnHeight,
            height,
        ),
        drawnWidth: width,
        drawnHeight: height,
    };
}

export function drawingRect(
    start: ImagePoint,
    end: ImagePoint,
    width: number,
    height: number,
): ImageAreaRect {
    const first = drawingPoint(start, width, height);
    const last = drawingPoint(end, width, height);

    const x0 = Math.min(first.x, last.x);
    const y0 = Math.min(first.y, last.y);
    const x1 = Math.max(first.x, last.x);
    const y1 = Math.max(first.y, last.y);

    const rect = { x0, y0, x1, y1 };

    // Preserve the existing decision format for ordinary areas.
    if (x0 >= 0 && y0 >= 0 && x1 <= 1 && y1 <= 1) {
        return rect;
    }

    return {
        ...rect,
        drawnWidth: width,
        drawnHeight: height,
    };
}

export function resizedArea(
    rect: ImageAreaRect,
    width: number,
    height: number,
): ImageAreaRect {
    if (
        !rect.drawnWidth ||
        !rect.drawnHeight ||
        width <= 0 ||
        height <= 0
    ) {
        return rect;
    }

    return drawingRect(
        { ...rect, x: rect.x0, y: rect.y0 },
        { ...rect, x: rect.x1, y: rect.y1 },
        width,
        height,
    );
}

export function overlapsImage(rect: ImageAreaRect): boolean {
    return (
        Math.max(0, rect.x0) < Math.min(1, rect.x1) &&
        Math.max(0, rect.y0) < Math.min(1, rect.y1)
    );
}

export function validReviewArea(rect: ImageAreaRect): boolean {
    const {
        x0,
        y0,
        x1,
        y1,
        drawnWidth,
        drawnHeight,
    } = rect;

    if (
        ![x0, y0, x1, y1].every(Number.isFinite) ||
        !overlapsImage(rect)
    ) {
        return false;
    }

    if (
        drawnWidth === undefined &&
        drawnHeight === undefined
    ) {
        return x0 >= 0 && y0 >= 0 && x1 <= 1 && y1 <= 1;
    }

    return (
        drawnWidth !== undefined &&
        drawnHeight !== undefined &&
        Number.isFinite(drawnWidth) &&
        Number.isFinite(drawnHeight) &&
        drawnWidth > 0 &&
        drawnHeight > 0 &&
        Math.max(
            -x0 * drawnWidth,
            -y0 * drawnHeight,
            (x1 - 1) * drawnWidth,
            (y1 - 1) * drawnHeight,
        ) <= IMAGE_PADDING_PX + 1e-7
    );
}

export function normalizedImageArea(
    start: ImagePoint,
    end: ImagePoint,
    renderedWidth: number,
    renderedHeight: number,
    minimumSizePx?: number,
): ImageAreaRect | null {
    if (
        !Number.isFinite(renderedWidth) ||
        !Number.isFinite(renderedHeight) ||
        renderedWidth <= 0 ||
        renderedHeight <= 0 ||
        ![start.x, start.y, end.x, end.y].every(Number.isFinite)
    ) {
        return null;
    }

    if (
        minimumSizePx !== undefined &&
        (
            !Number.isFinite(minimumSizePx) ||
            minimumSizePx < 0
        )
    ) {
        return null;
    }

    const rect = drawingRect(
        start,
        end,
        renderedWidth,
        renderedHeight,
    );

    if (!validReviewArea(rect)) {
        return null;
    }

    const { x0, y0, x1, y1 } = rect;

    const widthPx = (x1 - x0) * renderedWidth;
    const heightPx = (y1 - y0) * renderedHeight;

    const minimumWidthPx =
        minimumSizePx ?? MIN_IMAGE_AREA_WIDTH_PX;

    const minimumHeightPx =
        minimumSizePx ?? MIN_IMAGE_AREA_HEIGHT_PX;

    // Account for negligible floating-point rounding at
    // exact pixel boundaries after coordinate normalization.
    const widthTolerance =
        Number.EPSILON * Math.max(renderedWidth, 1) * 8;

    const heightTolerance =
        Number.EPSILON * Math.max(renderedHeight, 1) * 8;

    if (
        widthPx + widthTolerance < minimumWidthPx ||
        heightPx + heightTolerance < minimumHeightPx
    ) {
        return null;
    }

    return rect;
}


/**
 * Calculate the invisible pointer target in rendered CSS pixels.
 *
 * The visible and persisted redaction rectangle remains unchanged.
 * Return null when no additional interaction area is required.
 */
export function imageAreaTargetSize(
    rect: ImageAreaRect,
    surfaceWidth: number,
    surfaceHeight: number,
): { width: number; height: number } | null {
    if (
        !Number.isFinite(surfaceWidth) ||
        !Number.isFinite(surfaceHeight) ||
        surfaceWidth <= 0 ||
        surfaceHeight <= 0
    ) {
        return null;
    }

    rect = resizedArea(
        rect,
        surfaceWidth,
        surfaceHeight,
    );

    function renderedSize(
        fraction: number,
        dimension: number,
    ): number {
        const px = fraction * dimension;
        const nearest = Math.round(px);

        // Avoid an extra pixel on each side caused by
        // negligible normalisation rounding errors.
        const tolerance =
            Number.EPSILON * dimension * 8;

        return Math.abs(px - nearest) <= tolerance
            ? nearest
            : px;
    }

    const width = renderedSize(
        rect.x1 - rect.x0,
        surfaceWidth,
    );

    const height = renderedSize(
        rect.y1 - rect.y0,
        surfaceHeight,
    );

    if (
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width <= 0 ||
        height <= 0 ||
        (
            width >= MIN_IMAGE_TARGET_PX &&
            height >= MIN_IMAGE_TARGET_PX
        )
    ) {
        return null;
    }

    function expandedSize(px: number): number {
        const missing = Math.max(
            0,
            MIN_IMAGE_TARGET_PX - px,
        );

        const extensionPerSide = Math.ceil(
            missing / 2,
        );

        return px + extensionPerSide * 2;
    }

    return {
        width: expandedSize(width),
        height: expandedSize(height),
    };
}
