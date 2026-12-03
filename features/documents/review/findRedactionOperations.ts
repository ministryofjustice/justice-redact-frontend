import {
    getManualDecisionContentRange,
    getManualDecisionContentRanges,
    getContentLocationKey,
    overlapsContentRange,
    type ContentRange,
} from "../../../app/review/contentRangeUtils";
import { mergeContentRanges } from "../../../app/review/mergeContentRanges";
import { buildRemainingRedactionFragments } from "../../../app/review/buildRemainingRedactionFragments";
import { buildContentRangesFromFindResults } from "../../../app/review/buildContentRangesFromFindResults";
import { buildManualSelectionsFromContentRanges } from "../../../app/review/buildManualSelectionsFromContentRanges";
import {
    buildPartialContentRanges,
    type FindInDocumentResult,
} from "../../../app/review/findInDocument";
import type { ReviewPageData } from "../../../app/review/types";
import type { ManualDecision } from "../../../app/review/types";
import { subtractContentRanges } from "../../../app/review/subtractContentRanges";

type FragmentLocation = {
    selectionIndex: number;
    fragmentIndex: number;
};

type GroupPiece = FragmentLocation[];

function buildRemainingFragments(
    selection: ManualDecision,
    rangesToRemove: ContentRange[],
    createId: () => string,
): ManualDecision[] {
    return buildRemainingRedactionFragments(
        selection,
        rangesToRemove,
        createId,
        "reuse",
    );
}

export function removeManualSelectionsWithinRanges(
    selections: ManualDecision[],
    rangesToRemove: ContentRange[],
    createId: () => string,
): ManualDecision[] {
    const fragmentsBySelection = selections.map(
        (selection) =>
            buildRemainingFragments(
                selection,
                rangesToRemove,
                createId,
            ),
    );

    const updatedFragments = fragmentsBySelection.map(
        (fragments) => [...fragments],
    );

    const groupIndices = new Map<string, number[]>();

    selections.forEach((selection, selectionIndex) => {
        if (
            (selection.kind === "image" || selection.kind === "image_area") ||
            !selection.redactionGroupId
        ) {
            return;
        }

        const indices =
            groupIndices.get(selection.redactionGroupId) ?? [];

        indices.push(selectionIndex);

        groupIndices.set(
            selection.redactionGroupId,
            indices,
        );
    });

    for (const [originalGroupId, indices] of groupIndices) {
        const pieces: GroupPiece[] = [];

        let currentPiece: GroupPiece | null = null;
        let gapBeforeNextSelection = false;

        for (const selectionIndex of indices) {
            const selection = selections[selectionIndex];
            const fragments =
                fragmentsBySelection[selectionIndex] ?? [];

            const sourceRange = selection
                ? getManualDecisionContentRange(selection)
                : null;

            if (!sourceRange) {
                continue;
            }

            if (fragments.length === 0) {
                currentPiece = null;
                gapBeforeNextSelection = true;
                continue;
            }

            const firstFragment = fragments[0];

            const firstRange = firstFragment
                ? getManualDecisionContentRange(firstFragment)
                : null;

            if (
                gapBeforeNextSelection ||
                (
                    firstRange !== null &&
                    firstRange.start > sourceRange.start
                )
            ) {
                currentPiece = null;
            }

            fragments.forEach((fragment, fragmentIndex) => {
                if (!currentPiece) {
                    currentPiece = [];
                    pieces.push(currentPiece);
                }

                currentPiece.push({
                    selectionIndex,
                    fragmentIndex,
                });

                if (fragmentIndex < fragments.length - 1) {
                    currentPiece = null;
                }
            });

            const lastFragment =
                fragments[fragments.length - 1];

            const lastRange = lastFragment
                ? getManualDecisionContentRange(lastFragment)
                : null;

            gapBeforeNextSelection =
                lastRange !== null &&
                lastRange.end < sourceRange.end;

            if (gapBeforeNextSelection) {
                currentPiece = null;
            }
        }

        if (pieces.length <= 1) {
            continue;
        }

        const untouchedPieceIndex = pieces.findIndex(
            (piece) =>
                piece.some(
                    ({ selectionIndex, fragmentIndex }) =>
                        fragmentsBySelection[selectionIndex]?.[
                        fragmentIndex
                        ] === selections[selectionIndex],
                ),
        );

        pieces.forEach((piece, pieceIndex) => {
            const nextGroupId =
                pieceIndex === untouchedPieceIndex
                    ? originalGroupId
                    : createId();

            piece.forEach(
                ({ selectionIndex, fragmentIndex }) => {
                    const selectionFragments =
                        updatedFragments[selectionIndex];

                    if (!selectionFragments) {
                        return;
                    }

                    const fragment =
                        selectionFragments[fragmentIndex];

                    if (!fragment || (fragment.kind === "image" || fragment.kind === "image_area")) {
                        return;
                    }

                    if (
                        fragment.redactionGroupId === nextGroupId
                    ) {
                        return;
                    }

                    selectionFragments[fragmentIndex] = {
                        ...fragment,
                        redactionGroupId: nextGroupId,
                    };
                },
            );
        });
    }

    return updatedFragments.flatMap(
        (fragments) => fragments,
    );
}

function mergeReplacementSelections(
    selections: ManualDecision[],
    pages: ReviewPageData[],
    documentId: string,
    createId: () => string,
): ManualDecision[] | null {
    const ranges = mergeContentRanges(
        getManualDecisionContentRanges(selections),
    );

    if (ranges.length === 0) {
        return [];
    }

    const parents = ranges.map((_, index) => index);

    function findRoot(index: number): number {
        const parent = parents[index];

        if (parent === index) {
            return index;
        }

        const root = findRoot(parent);
        parents[index] = root;
        return root;
    }

    function unite(first: number, second: number): void {
        const firstRoot = findRoot(first);
        const secondRoot = findRoot(second);

        if (firstRoot !== secondRoot) {
            parents[secondRoot] = firstRoot;
        }
    }

    const firstRangeForGroup = new Map<string, number>();

    for (const selection of selections) {
        const sourceRange =
            getManualDecisionContentRange(selection);

        if (!sourceRange) {
            continue;
        }

        const originalGroup =
            (selection.kind === "image" || selection.kind === "image_area")
                ? selection.id
                : selection.redactionGroupId ?? selection.id;

        ranges.forEach((range, index) => {
            if (!overlapsContentRange(range, sourceRange)) {
                return;
            }

            const firstIndex =
                firstRangeForGroup.get(originalGroup);

            if (firstIndex === undefined) {
                firstRangeForGroup.set(originalGroup, index);
            } else {
                unite(firstIndex, index);
            }
        });
    }

    const newGroupIds = new Map<number, string>();

    const reconstructed =
        buildManualSelectionsFromContentRanges(
            ranges,
            pages,
            documentId,
            createId,
        );

    if (reconstructed.length !== ranges.length) {
        return null;
    }

    const replacements = reconstructed.map(
        (selection, index) => {
            const root = findRoot(index);

            const assignedGroupId: string =
                newGroupIds.get(root) ?? createId();

            newGroupIds.set(root, assignedGroupId);

            return {
                ...selection,
                redactionGroupId: assignedGroupId,
            };
        },
    );

    if (!hasCompleteRangeCoverage(
        ranges,
        getManualDecisionContentRanges(replacements),
    )) {
        return null;
    }

    return replacements;
}

function findExistingRedactionBridges(
    previous: ManualDecision[],
    incomingRanges: ContentRange[],
): ContentRange[] {
    const incomingByLocation =
        new Map<string, ContentRange[]>();

    for (const range of mergeContentRanges(incomingRanges)) {
        const key = getContentLocationKey(range);
        const group = incomingByLocation.get(key) ?? [];

        group.push(range);
        incomingByLocation.set(key, group);
    }

    const existingByGroup =
        new Map<string, ContentRange[]>();

    for (const selection of previous) {
        const range =
            getManualDecisionContentRange(selection);

        if (!range) {
            continue;
        }

        const groupId =
            (selection.kind === "image" || selection.kind === "image_area")
                ? selection.id
                : selection.redactionGroupId ?? selection.id;

        const group = existingByGroup.get(groupId) ?? [];

        group.push(range);
        existingByGroup.set(groupId, group);
    }

    const existingGroupRanges = Array.from(
        existingByGroup.values(),
    ).flatMap((ranges) => mergeContentRanges(ranges));

    const bridges: ContentRange[] = [];

    for (const [location, ranges] of incomingByLocation) {
        const ordered = [...ranges].sort(
            (a, b) => a.start - b.start,
        );

        for (let index = 0; index < ordered.length - 1; index++) {
            const left = ordered[index];
            const right = ordered[index + 1];

            if (left.end >= right.start) {
                continue;
            }

            const hasExistingBridge =
                existingGroupRanges.some(
                    (existing) =>
                        getContentLocationKey(existing) === location &&
                        existing.start <= left.end &&
                        existing.end >= right.start &&
                        existing.start >= left.start &&
                        existing.end <= right.end,
                );

            if (!hasExistingBridge) {
                continue;
            }

            bridges.push({
                ...left,
                start: left.end,
                end: right.start,
            });
        }
    }

    return bridges;
}

/**
 * Required source ranges must be completely represented
 * by the proposed replacement state.
 */
function hasCompleteRangeCoverage(
    required: ContentRange[],
    available: ContentRange[],
): boolean {
    const coverage = mergeContentRanges(available);

    return required.every(
        (range) =>
            subtractContentRanges(
                range,
                coverage,
            ).length === 0,
    );
}


/**
 * Never trust a previously prepared replacement if its
 * exact source content can no longer be reconstructed.
 */
function hasExactReplacementSources(
    selections: ManualDecision[],
    pages: ReviewPageData[],
    documentId: string,
): boolean {
    if (selections.some(
        (selection) =>
            selection.documentId !== documentId ||
            (
                selection.kind !== "text" &&
                selection.kind !== "table_cell"
            ),
    )) {
        return false;
    }

    const ranges =
        getManualDecisionContentRanges(selections);

    if (ranges.length !== selections.length) {
        return false;
    }

    const rebuilt =
        buildManualSelectionsFromContentRanges(
            ranges,
            pages,
            documentId,
            () => "",
        );

    if (rebuilt.length !== selections.length) {
        return false;
    }

    return selections.every((selection, index) => {
        if (
            selection.kind !== "text" &&
            selection.kind !== "table_cell"
        ) {
            return false;
        }

        const candidate = rebuilt[index];

        const originalRange =
            getManualDecisionContentRange(selection);

        const rebuiltRange =
            getManualDecisionContentRange(candidate);

        return (
            originalRange !== null &&
            originalRange !== undefined &&
            rebuiltRange !== null &&
            rebuiltRange !== undefined &&
            getContentLocationKey(originalRange) ===
                getContentLocationKey(rebuiltRange) &&
            originalRange.start === rebuiltRange.start &&
            originalRange.end === rebuiltRange.end &&
            candidate.text === selection.text
        );
    });
}


/**
 * Replacement is not disclosure. Do not commit a new state
 * that loses previously redacted content.
 */
function preservesReplacementCoverage(
    previous: ManualDecision[],
    next: ManualDecision[],
    requested: ContentRange[],
): boolean {
    const required = [
        ...getManualDecisionContentRanges(previous),
        ...requested,
    ];

    if (!hasCompleteRangeCoverage(
        required,
        getManualDecisionContentRanges(next),
    )) {
        return false;
    }

    return previous.every(
        (selection) =>
            (
                selection.kind !== "image" &&
                selection.kind !== "image_area"
            ) ||
            next.includes(selection),
    );
}


export type FindRedactionReplacementPlan = {
    resultCount: number;
    rangesToReplace: ContentRange[];
    replacementSelections: ManualDecision[];
    pages: ReviewPageData[];
    documentId: string;
};

export function prepareFindRedactionReplacements(
    selectedResults: FindInDocumentResult[],
    pages: ReviewPageData[],
    documentId: string,
    createId: () => string,
): FindRedactionReplacementPlan {
    const plan: FindRedactionReplacementPlan = {
        resultCount: 0,
        rangesToReplace: [],
        replacementSelections: [],
        pages,
        documentId,
    };

    if (!documentId || selectedResults.length === 0) {
        return plan;
    }

    function emptyPlan(): FindRedactionReplacementPlan {
        return {
            ...plan,
            resultCount: 0,
            rangesToReplace: [],
            replacementSelections: [],
        };
    }

    const occupiedRanges: ContentRange[] = [];

    for (const result of selectedResults) {
        const requestedRanges =
            buildContentRangesFromFindResults([result]);

        if (requestedRanges.length === 0) {
            return emptyPlan();
        }

        const candidates =
            buildManualSelectionsFromContentRanges(
                requestedRanges,
                pages,
                documentId,
                () => "",
            );

        if (
            candidates.length !== requestedRanges.length ||
            !hasCompleteRangeCoverage(
                requestedRanges,
                getManualDecisionContentRanges(candidates),
            )
        ) {
            return emptyPlan();
        }

        const validRanges =
            getManualDecisionContentRanges(candidates);

        plan.resultCount += 1;

        plan.rangesToReplace.push(...validRanges);

        let redactionGroupId: string | null = null;

        for (const range of validRanges) {
            const uncoveredRanges = subtractContentRanges(
                range,
                occupiedRanges,
            );

            if (uncoveredRanges.length === 0) {
                continue;
            }

            const newSelections =
                buildManualSelectionsFromContentRanges(
                    uncoveredRanges,
                    pages,
                    documentId,
                    createId,
                );

            if (
                newSelections.length !== uncoveredRanges.length ||
                !hasCompleteRangeCoverage(
                    uncoveredRanges,
                    getManualDecisionContentRanges(newSelections),
                )
            ) {
                return emptyPlan();
            }

            const assignedGroupId: string =
                redactionGroupId ?? createId();

            redactionGroupId = assignedGroupId;

            plan.replacementSelections.push(
                ...newSelections.map((selection) => ({
                    ...selection,
                    redactionGroupId: assignedGroupId,
                })),
            );

            occupiedRanges.push(
                ...getManualDecisionContentRanges(newSelections),
            );
        }
    }

    const reconstructed =
        mergeReplacementSelections(
            plan.replacementSelections,
            pages,
            documentId,
            createId,
        );

    if (reconstructed === null) {
        return emptyPlan();
    }

    const reconstructedRanges =
        getManualDecisionContentRanges(reconstructed);

    if (!hasCompleteRangeCoverage(
        plan.rangesToReplace,
        reconstructedRanges,
    )) {
        return emptyPlan();
    }

    plan.replacementSelections = reconstructed;
    plan.rangesToReplace = reconstructedRanges;

    return plan;
}


export function applyFindRedactionReplacements(
    previous: ManualDecision[],
    plan: FindRedactionReplacementPlan,
    createId: () => string,
): ManualDecision[] {
    if (
        plan.replacementSelections.length === 0 ||
        !hasExactReplacementSources(
            plan.replacementSelections,
            plan.pages,
            plan.documentId,
        )
    ) {
        return previous;
    }

    const preparedRanges =
        getManualDecisionContentRanges(
            plan.replacementSelections,
        );

    if (
        !hasCompleteRangeCoverage(
            plan.rangesToReplace,
            preparedRanges,
        ) ||
        !hasCompleteRangeCoverage(
            preparedRanges,
            plan.rangesToReplace,
        )
    ) {
        return previous;
    }

    const bridges = findExistingRedactionBridges(
        previous,
        plan.rangesToReplace,
    );

    if (bridges.length === 0) {
        const preserved =
            removeManualSelectionsWithinRanges(
                previous,
                plan.rangesToReplace,
                createId,
            );

        const next = [
            ...preserved,
            ...plan.replacementSelections,
        ];

        return preservesReplacementCoverage(
            previous,
            next,
            plan.rangesToReplace,
        )
            ? next
            : previous;
    }

    const bridgingSelections =
        buildManualSelectionsFromContentRanges(
            bridges,
            plan.pages,
            plan.documentId,
            createId,
        ).map((selection) => ({
            ...selection,
            redactionGroupId: createId(),
        }));

    if (
        bridgingSelections.length !== bridges.length ||
        !hasCompleteRangeCoverage(
            bridges,
            getManualDecisionContentRanges(bridgingSelections),
        )
    ) {
        return previous;
    }

    const mergedReplacements =
        mergeReplacementSelections(
            [
                ...plan.replacementSelections,
                ...bridgingSelections,
            ],
            plan.pages,
            plan.documentId,
            createId,
        );

    if (mergedReplacements === null) {
        return previous;
    }

    const replacementRanges =
        getManualDecisionContentRanges(
            mergedReplacements,
        );

    if (!hasCompleteRangeCoverage(
        [...plan.rangesToReplace, ...bridges],
        replacementRanges,
    )) {
        return previous;
    }

    const preserved =
        removeManualSelectionsWithinRanges(
            previous,
            replacementRanges,
            createId,
        );

    const next = [
        ...preserved,
        ...mergedReplacements,
    ];

    return preservesReplacementCoverage(
        previous,
        next,
        [...plan.rangesToReplace, ...bridges],
    )
        ? next
        : previous;
}


export type PartialFindRedactionResult = {
    nextSelections: ManualDecision[];
    addedResultCount: number;
};


/**
 * Two source ranges overlap only when they share at least
 * one character in the same source item or table cell.
 *
 * Adjacent ranges are deliberately not considered overlapping.
 */
function partialRangesStrictlyOverlap(
    first: ContentRange,
    second: ContentRange,
): boolean {
    return (
        getContentLocationKey(first) ===
        getContentLocationKey(second) &&
        first.start < second.end &&
        second.start < first.end
    );
}

/**
 * Combines strictly overlapping source ranges.
 * Unlike an adjacency-merging operation, [0, 4) and
 * [4, 7) remain separate.
 */
function mergeStrictPartialRanges(
    ranges: ContentRange[],
): ContentRange[] {
    const ordered = [...ranges].sort((first, second) => {
        const locationComparison =
            getContentLocationKey(first).localeCompare(
                getContentLocationKey(second),
            );

        if (locationComparison !== 0) {
            return locationComparison;
        }

        return (
            first.start - second.start ||
            first.end - second.end
        );
    });

    const merged: ContentRange[] = [];

    for (const range of ordered) {
        const previous = merged[merged.length - 1];

        if (
            previous &&
            partialRangesStrictlyOverlap(previous, range)
        ) {
            merged[merged.length - 1] = {
                ...previous,
                end: Math.max(previous.end, range.end),
            };
        } else {
            merged.push(range);
        }
    }

    return merged;
}

export function addPartialFindRedactions(
    previous: ManualDecision[],
    selectedResults: FindInDocumentResult[],
    selectedRange: {
        start: number;
        end: number;
    },
    pages: ReviewPageData[],
    documentId: string,
    createId: () => string,
): PartialFindRedactionResult {
    function unchanged(): PartialFindRedactionResult {
        return {
            nextSelections: previous,
            addedResultCount: 0,
        };
    }

    if (
        !documentId ||
        selectedResults.length === 0 ||
        !Number.isSafeInteger(selectedRange.start) ||
        !Number.isSafeInteger(selectedRange.end) ||
        selectedRange.start < 0 ||
        selectedRange.end <= selectedRange.start ||
        previous.some(
            (selection) =>
                selection.documentId !== documentId,
        )
    ) {
        return unchanged();
    }

    let nextSelections = previous;
    let addedResultCount = 0;

    const requiredRanges: ContentRange[] = [];

    for (const result of selectedResults) {
        const partialRanges = buildPartialContentRanges(
            pages,
            result,
            selectedRange,
        );

        const validCandidates =
            buildManualSelectionsFromContentRanges(
                partialRanges,
                pages,
                documentId,
                () => "",
            );

        const requestedRanges =
            getManualDecisionContentRanges(
                validCandidates,
            );

        if (
            partialRanges.length === 0 ||
            validCandidates.length !== partialRanges.length ||
            !hasCompleteRangeCoverage(
                partialRanges,
                requestedRanges,
            ) ||
            !hasCompleteRangeCoverage(
                requestedRanges,
                partialRanges,
            )
        ) {
            return unchanged();
        }

        requiredRanges.push(...requestedRanges);

        const occupiedRanges =
            getManualDecisionContentRanges(
                nextSelections,
            );

        const contributesNewCoverage =
            requestedRanges.some(
                (range) =>
                    subtractContentRanges(
                        range,
                        occupiedRanges,
                    ).length > 0,
            );

        let mergedRanges =
            mergeStrictPartialRanges(requestedRanges);

        const absorbedIndices = new Set<number>();

        let foundAdditionalOverlap = true;

        while (foundAdditionalOverlap) {
            foundAdditionalOverlap = false;

            for (
                let index = 0;
                index < nextSelections.length;
                index++
            ) {
                if (absorbedIndices.has(index)) {
                    continue;
                }

                const existingRange =
                    getManualDecisionContentRange(
                        nextSelections[index],
                    );

                if (!existingRange) {
                    continue;
                }

                const overlaps = mergedRanges.some(
                    (range) =>
                        partialRangesStrictlyOverlap(
                            range,
                            existingRange,
                        ),
                );

                if (!overlaps) {
                    continue;
                }

                absorbedIndices.add(index);

                mergedRanges = mergeStrictPartialRanges([
                    ...mergedRanges,
                    existingRange,
                ]);

                foundAdditionalOverlap = true;
            }
        }

        if (
            !contributesNewCoverage &&
            absorbedIndices.size <= 1
        ) {
            continue;
        }

        // Verify all existing decisions whose geometry
        // will be absorbed into the replacement.
        const absorbedSelections = Array.from(
            absorbedIndices,
            (index) => nextSelections[index],
        );

        if (!hasExactReplacementSources(
            absorbedSelections,
            pages,
            documentId,
        )) {
            return unchanged();
        }

        const replacements =
            buildManualSelectionsFromContentRanges(
                mergedRanges,
                pages,
                documentId,
                createId,
            );

        const replacementRanges =
            getManualDecisionContentRanges(replacements);

        if (
            replacements.length !== mergedRanges.length ||
            !hasCompleteRangeCoverage(
                mergedRanges,
                replacementRanges,
            ) ||
            !hasCompleteRangeCoverage(
                replacementRanges,
                mergedRanges,
            )
        ) {
            return unchanged();
        }

        const redactionGroupId = createId();

        const groupedReplacements =
            replacements.map((selection) => ({
                ...selection,
                redactionGroupId,
            }));

        const preserved =
            removeManualSelectionsWithinRanges(
                nextSelections,
                mergedRanges,
                createId,
            );

        const proposedSelections = [
            ...preserved,
            ...groupedReplacements,
        ];

        if (!preservesReplacementCoverage(
            nextSelections,
            proposedSelections,
            requestedRanges,
        )) {
            return unchanged();
        }

        nextSelections = proposedSelections;
        addedResultCount += 1;
    }

    // Validate the complete operation before returning
    // any proposed state to the React caller.
    if (!preservesReplacementCoverage(
        previous,
        nextSelections,
        requiredRanges,
    )) {
        return unchanged();
    }

    return {
        nextSelections,
        addedResultCount,
    };
}


