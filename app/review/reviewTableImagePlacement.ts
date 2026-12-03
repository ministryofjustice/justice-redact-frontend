import type {
    ReviewBBox,
    ReviewImage,
    ReviewTable,
    ReviewTableCell,
} from "./types";

import type {
    ResolvedReviewLayoutNode,
} from "./resolveReviewLayout";

import {
    buildTableRenderRows,
} from "./reviewTableTopology";

type Placement = {
    imagesByCell: Map<ReviewTableCell, ReviewImage[]>;
    assignedImageIds: Set<string>;
};

function validBounds(
    bounds: ReviewBBox | null,
): bounds is ReviewBBox {
    return (
        bounds != null &&
        Number.isFinite(bounds.x0) &&
        Number.isFinite(bounds.y0) &&
        Number.isFinite(bounds.x1) &&
        Number.isFinite(bounds.y1) &&
        bounds.x1 > bounds.x0 &&
        bounds.y1 > bounds.y0
    );
}

function contains(
    outer: ReviewBBox,
    inner: ReviewBBox,
): boolean {
    return (
        inner.x0 >= outer.x0 &&
        inner.y0 >= outer.y0 &&
        inner.x1 <= outer.x1 &&
        inner.y1 <= outer.y1
    );
}

function intersects(
    first: ReviewBBox,
    second: ReviewBBox,
): boolean {
    return (
        first.x0 < second.x1 &&
        first.x1 > second.x0 &&
        first.y0 < second.y1 &&
        first.y1 > second.y0
    );
}

function findImageCell(
    image: ReviewImage,
    table: ReviewTable,
    tables: ReviewTable[],
): ReviewTableCell | null {
    const imageBounds = image.bbox;
    const tableBounds = table.bbox;

    if (
        !validBounds(imageBounds) ||
        !validBounds(tableBounds) ||
        !contains(tableBounds, imageBounds) ||
        table.rowCount === undefined ||
        table.columnCount === undefined
    ) {
        return null;
    }

    // Never associate an image when competing tables
    // occupy any part of its source region.
    if (tables.some(other => {
        if (other === table) {
            return false;
        }

        const bounds = other.bbox;

        return (
            !validBounds(bounds) ||
            intersects(bounds, imageBounds)
        );
    })) {
        return null;
    }

    const cells = buildTableRenderRows(table).flatMap(
        ({ slots }) => slots.flatMap(slot =>
            slot.kind === "cell" ? [slot.cell] : [],
        ),
    );

    // Do not infer placement inside an incompletely
    // described canonical table.
    if (cells.some(cell =>
        !validBounds(cell.bbox) ||
        !contains(tableBounds, cell.bbox)
    )) {
        return null;
    }

    const matching = cells.filter(cell =>
        validBounds(cell.bbox) &&
        intersects(cell.bbox, imageBounds),
    );

    if (matching.length !== 1) {
        return null;
    }

    const cell = matching[0];

    if (
        !validBounds(cell.bbox) ||
        !contains(cell.bbox, imageBounds) ||
        cell.text.trim() !== ""
    ) {
        return null;
    }

    return cell;
}

/**
 * Presentation-only placement of independently owned images.
 *
 * Preserve the canonical layout and original table topology.
 * Only consider consecutive image references following a
 * top-level table. Ambiguous images remain independent.
 */
export function associateSemanticTableImages(
    nodes: ResolvedReviewLayoutNode[],
    tables: ReviewTable[],
): Placement {
    const imagesByCell = new Map<
        ReviewTableCell,
        ReviewImage[]
    >();

    const assignedImageIds = new Set<string>();

    for (let index = 0; index < nodes.length; index++) {
        const node = nodes[index];

        if (node.kind !== "table") {
            continue;
        }

        for (
            let nextIndex = index + 1;
            nextIndex < nodes.length;
            nextIndex++
        ) {
            const next = nodes[nextIndex];

            if (next.kind !== "image") {
                break;
            }

            if (assignedImageIds.has(next.image.imageId)) {
                continue;
            }

            const cell = findImageCell(
                next.image,
                node.table,
                tables,
            );

            if (cell === null) {
                continue;
            }

            const images = imagesByCell.get(cell) ?? [];

            images.push(next.image);
            imagesByCell.set(cell, images);
            assignedImageIds.add(next.image.imageId);
        }
    }

    return {
        imagesByCell,
        assignedImageIds,
    };
}
