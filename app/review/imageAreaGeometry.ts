import type { ImageAreaRect } from "./types";

export type ImagePoint = {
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

    const x0 = clamp01(Math.min(start.x, end.x));
    const y0 = clamp01(Math.min(start.y, end.y));
    const x1 = clamp01(Math.max(start.x, end.x));
    const y1 = clamp01(Math.max(start.y, end.y));

    if (x1 <= x0 || y1 <= y0) {
        return null;
    }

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

    return { x0, y0, x1, y1 };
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
