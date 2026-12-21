import { IMAGE_PADDING_PX } from "./imageAreaGeometry";
import type { ImageAreaRect } from "./types";

const DASH_LENGTH_PX = 12;
const DASH_GAP_PX = 4;
const DASH_PERIOD_PX = DASH_LENGTH_PX + DASH_GAP_PX;

const CORNER_LENGTH_PX = 5;

type DashSegment = {
    start: number;
    end: number;
};

type UndersizedDraftGeometry = {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    width: number;
    height: number;
    cornerPath: string;
    dashPath: string;
};

function getAnchoredDashSegments(
    start: number,
    end: number,
): DashSegment[] {
    if (end <= start) {
        return [];
    }

    const segments: DashSegment[] = [];

    const firstDashStart =
        Math.floor(start / DASH_PERIOD_PX) *
        DASH_PERIOD_PX;

    for (
        let position = firstDashStart;
        position < end;
        position += DASH_PERIOD_PX
    ) {
        const visibleStart = Math.max(
            start,
            position,
        );

        const visibleEnd = Math.min(
            end,
            position + DASH_LENGTH_PX,
        );

        if (visibleEnd > visibleStart) {
            segments.push({
                start: visibleStart,
                end: visibleEnd,
            });
        }
    }

    return segments;
}

export function buildUndersizedDraftGeometry(
    rect: ImageAreaRect,
    surfaceWidth: number,
    surfaceHeight: number,
): UndersizedDraftGeometry | null {
    if (
        ![
            rect.x0,
            rect.y0,
            rect.x1,
            rect.y1,
            surfaceWidth,
            surfaceHeight,
        ].every(Number.isFinite) ||
        surfaceWidth <= 0 ||
        surfaceHeight <= 0 ||
        Math.max(
            -rect.x0 * surfaceWidth,
            -rect.y0 * surfaceHeight,
            (rect.x1 - 1) * surfaceWidth,
            (rect.y1 - 1) * surfaceHeight,
        ) > IMAGE_PADDING_PX + 1e-7 ||
        rect.x1 < rect.x0 ||
        rect.y1 < rect.y0
    ) {
        return null;
    }

    const x0 = rect.x0 * surfaceWidth;
    const y0 = rect.y0 * surfaceHeight;
    const x1 = rect.x1 * surfaceWidth;
    const y1 = rect.y1 * surfaceHeight;

    const width = x1 - x0;
    const height = y1 - y0;

    if (width === 0 && height === 0) {
        return null;
    }

    const cornerX = Math.min(
        CORNER_LENGTH_PX,
        width / 2,
    );

    const cornerY = Math.min(
        CORNER_LENGTH_PX,
        height / 2,
    );

    const corners: string[] = [];
    const dashes: string[] = [];

    const horizontalDashes =
        getAnchoredDashSegments(
            x0 + cornerX + DASH_GAP_PX,
            x1 - cornerX - DASH_GAP_PX,
        );

    const verticalDashes =
        getAnchoredDashSegments(
            y0 + cornerY + DASH_GAP_PX,
            y1 - cornerY - DASH_GAP_PX,
        );

    if (height === 0) {
        corners.push(
            `M ${x0} ${y0} H ${x0 + cornerX}`,
            `M ${x1 - cornerX} ${y0} H ${x1}`,
        );

        horizontalDashes.forEach(({ start, end }) => {
            dashes.push(
                `M ${start} ${y0} H ${end}`,
            );
        });
    } else if (width === 0) {
        corners.push(
            `M ${x0} ${y0} V ${y0 + cornerY}`,
            `M ${x0} ${y1 - cornerY} V ${y1}`,
        );

        verticalDashes.forEach(({ start, end }) => {
            dashes.push(
                `M ${x0} ${start} V ${end}`,
            );
        });
    } else {
        corners.push(
            // Top left.
            `M ${x0} ${y0 + cornerY} V ${y0} H ${x0 + cornerX}`,

            // Top right.
            `M ${x1 - cornerX} ${y0} H ${x1} V ${y0 + cornerY}`,

            // Bottom left.
            `M ${x0} ${y1 - cornerY} V ${y1} H ${x0 + cornerX}`,

            // Bottom right.
            `M ${x1 - cornerX} ${y1} H ${x1} V ${y1 - cornerY}`,
        );

        horizontalDashes.forEach(({ start, end }) => {
            dashes.push(
                `M ${start} ${y0} H ${end}`,
                `M ${start} ${y1} H ${end}`,
            );
        });

        verticalDashes.forEach(({ start, end }) => {
            dashes.push(
                `M ${x0} ${start} V ${end}`,
                `M ${x1} ${start} V ${end}`,
            );
        });
    }

    return {
        x0,
        y0,
        x1,
        y1,
        width,
        height,
        cornerPath: corners.join(" "),
        dashPath: dashes.join(" "),
    };
}
