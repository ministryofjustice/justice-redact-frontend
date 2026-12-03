import type {
    ImageAreaCounters,
    ManualDecision,
    ManualImageAreaDecision,
    PersistedRedactionDecision,
} from "./types";

export type NumberedReviewState = {
    manualSelections: ManualDecision[];
    imageAreaCounters: ImageAreaCounters;
};

export type NewImageArea = Pick<
    ManualImageAreaDecision,
    "documentId" | "pageNumber" | "imageId" | "areaId" | "rect"
>;

export function imageAreaCounterKey(
    pageNumber: number,
    imageId: string,
): string {
    return `${pageNumber}:${imageId}`;
}

function validAreaNumber(value: unknown): value is number {
    return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value > 0
    );
}

/**
 * Allocate an area number and append the decision atomically.
 *
 * The counter survives removal of individual areas and
 * removal of every active area on an image.
 */
export function addNumberedImageArea(
    state: NumberedReviewState,
    area: NewImageArea,
): NumberedReviewState {
    const { documentId, pageNumber, imageId, areaId, rect } = area;

    if (
        !documentId ||
        !Number.isSafeInteger(pageNumber) ||
        pageNumber < 1 ||
        !imageId.trim() ||
        !areaId.trim() ||
        ![rect.x0, rect.y0, rect.x1, rect.y1].every(
            value =>
                Number.isFinite(value) &&
                value >= 0 &&
                value <= 1,
        ) ||
        rect.x1 <= rect.x0 ||
        rect.y1 <= rect.y0
    ) {
        return state;
    }

    const key = imageAreaCounterKey(pageNumber, imageId);

    let lastAllocated = state.imageAreaCounters[key] ?? 0;

    for (const decision of state.manualSelections) {
        if (
            decision.documentId !== documentId ||
            decision.pageNumber !== pageNumber ||
            (
                decision.kind !== "image" &&
                decision.kind !== "image_area"
            ) ||
            decision.imageId !== imageId
        ) {
            continue;
        }

        if (
            decision.kind === "image" ||
            decision.areaId === areaId
        ) {
            return state;
        }

        lastAllocated = Math.max(
            lastAllocated,
            decision.areaNumber,
        );
    }

    const areaNumber = lastAllocated + 1;

    if (!validAreaNumber(areaNumber)) {
        return state;
    }

    const decision: ManualImageAreaDecision = {
        id: areaId,
        documentId,
        kind: "image_area",
        pageNumber,
        imageId,
        areaId,
        areaNumber,
        rect: { ...rect },
    };

    return {
        manualSelections: [
            ...state.manualSelections,
            decision,
        ],
        imageAreaCounters: {
            ...state.imageAreaCounters,
            [key]: areaNumber,
        },
    };
}

/**
 * Restore permanent numbers and high-watermark counters.
 * Legacy unnumbered decisions are restored in saved order.
 */
export function restoreImageAreaNumbering(
    decisions: PersistedRedactionDecision[],
    savedCounters?: ImageAreaCounters,
): {
    numbersByIndex: Map<number, number>;
    imageAreaCounters: ImageAreaCounters;
} {
    if (
        savedCounters !== undefined &&
        (
            savedCounters === null ||
            typeof savedCounters !== "object" ||
            Array.isArray(savedCounters)
        )
    ) {
        throw new Error("Invalid saved image area counter.");
    }

    const imageAreaCounters: ImageAreaCounters = {
        ...savedCounters,
    };

    const numbersByIndex = new Map<number, number>();
    const usedNumbers = new Map<string, Set<number>>();

    for (const [key, number] of Object.entries(imageAreaCounters)) {
        const separator = key.indexOf(":");

        const pageNumber = Number(key.slice(0, separator));
        const imageId = key.slice(separator + 1);

        if (
            separator < 1 ||
            !validAreaNumber(pageNumber) ||
            !imageId.trim() ||
            imageAreaCounterKey(pageNumber, imageId) !== key ||
            !validAreaNumber(number)
        ) {
            throw new Error("Invalid saved image area counter.");
        }
    }

    // Reserve existing permanent numbers before numbering
    // any legacy decisions.
    decisions.forEach((decision, index) => {
        if (decision.kind !== "image_area") {
            return;
        }

        const key = imageAreaCounterKey(
            decision.pageNumber,
            decision.imageId,
        );

        const number = decision.areaNumber;

        if (number === undefined) {
            if (savedCounters !== undefined) {
                throw new Error(
                    "Saved image area number is missing.",
                );
            }

            return;
        }

        if (!validAreaNumber(number)) {
            throw new Error("Invalid saved image area number.");
        }

        const used = usedNumbers.get(key) ?? new Set<number>();

        if (used.has(number)) {
            throw new Error("Duplicate saved image area number.");
        }

        used.add(number);
        usedNumbers.set(key, used);
        numbersByIndex.set(index, number);

        if (
            savedCounters !== undefined &&
            number > (imageAreaCounters[key] ?? 0)
        ) {
            throw new Error(
                "Saved image area number exceeds its counter.",
            );
        }

        imageAreaCounters[key] = Math.max(
            imageAreaCounters[key] ?? 0,
            number,
        );
    });

    decisions.forEach((decision, index) => {
        if (
            decision.kind !== "image_area" ||
            numbersByIndex.has(index)
        ) {
            return;
        }

        const key = imageAreaCounterKey(
            decision.pageNumber,
            decision.imageId,
        );

        const number = (imageAreaCounters[key] ?? 0) + 1;

        if (!validAreaNumber(number)) {
            throw new Error("Image area numbering limit reached.");
        }

        numbersByIndex.set(index, number);
        imageAreaCounters[key] = number;
    });

    return {
        numbersByIndex,
        imageAreaCounters,
    };
}
