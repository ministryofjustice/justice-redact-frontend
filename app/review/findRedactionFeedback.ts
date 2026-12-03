import {
    buildContentRangesFromFindResults,
} from "./buildContentRangesFromFindResults";

import {
    getManualDecisionContentRanges,
    type ContentRange,
} from "./contentRangeUtils";

import {
    mergeContentRanges,
} from "./mergeContentRanges";

import {
    subtractContentRanges,
} from "./subtractContentRanges";

import type {
    FindInDocumentResult,
} from "./findInDocument";

import type { ManualDecision } from "./types";


export type FindRedactionAttempt = {
    results: FindInDocumentResult[];
    acceptedCount: number;
};


/**
 * A prepared plan is not proof that the replacement
 * was committed to the current review state.
 *
 * Report success only when every requested result
 * has complete manual redaction coverage.
 */
export function getCommittedFindRedactionCount(
    attempt: FindRedactionAttempt | null,
    manualSelections: ManualDecision[],
): number | null {
    if (
        !attempt ||
        attempt.results.length === 0 ||
        attempt.acceptedCount !== attempt.results.length
    ) {
        return null;
    }

    const coverage = mergeContentRanges(
        getManualDecisionContentRanges(
            manualSelections,
        ),
    );

    const everyResultCovered = attempt.results.every(
        (result) => {
            const requested =
                buildContentRangesFromFindResults(
                    [result],
                );

            return (
                requested.length > 0 &&
                requested.every(
                    (range) =>
                        subtractContentRanges(
                            range,
                            coverage,
                        ).length === 0,
                )
            );
        },
    );

    return everyResultCovered
        ? attempt.results.length
        : null;
}


export type PartialFindRedactionAttempt = {
    rangesByResult: ContentRange[][];
    acceptedCount: number;
};


export function getCommittedPartialFindRedactionCount(
    attempt: PartialFindRedactionAttempt | null,
    manualSelections: ManualDecision[],
): number | null {
    if (
        !attempt ||
        attempt.rangesByResult.length === 0 ||
        !Number.isSafeInteger(attempt.acceptedCount) ||
        attempt.acceptedCount <= 0 ||
        attempt.acceptedCount >
            attempt.rangesByResult.length
    ) {
        return null;
    }

    const coverage = mergeContentRanges(
        getManualDecisionContentRanges(
            manualSelections,
        ),
    );

    const complete = attempt.rangesByResult.every(
        (ranges) =>
            ranges.length > 0 &&
            ranges.every(
                (range) =>
                    subtractContentRanges(
                        range,
                        coverage,
                    ).length === 0,
            ),
    );

    // Overlapping search results may require fewer
    // individual state changes than selected matches.
    // Report the number of verified covered matches.
    return complete
        ? attempt.rangesByResult.length
        : null;
}
