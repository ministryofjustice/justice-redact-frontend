"use client";

import {
    useCallback,
    useEffect,
    useRef,
    useState,
    useMemo,
} from "react";
import type {
    Dispatch,
    SetStateAction,
} from "react";

import {
    ApiError,
    fetchJson,
} from "../../../app/lib/api";

import {
    buildApplyRedactionsRequest,
} from "../../../app/review/applyRedactions";

import {
    buildReviewStateFromPersistedDecisions,
} from "../../../app/review/redactionDecisionPersistence";

import {
    assertPersistedTextDecisionTargets,
} from "../../../app/review/textOffsets";

import {
    loadReviewSearchPages,
} from "../../../app/review/reviewDataCache";

import {
    addNumberedImageArea,
} from "../../../app/review/imageAreaNumbering";

import type {
    NewImageArea,
    NumberedReviewState,
} from "../../../app/review/imageAreaNumbering";

import type {
    ImageAreaCounters,
    ManualDecision,
    PageStatus,
    RedactionDecisionSet,
} from "../../../app/review/types";

type SaveRedactionDecisionsResponse = {
    documentId: string;
    status: string;
    revision: number;
};

type ReviewDecisionPersistenceResult = {
    manualSelections: ManualDecision[];
    setManualSelections: Dispatch<
        SetStateAction<ManualDecision[]>
    >;

    addImageAreaDecision: (area: NewImageArea) => void;

    pageStatuses: Record<number, PageStatus>;
    setPageStatuses: Dispatch<
        SetStateAction<Record<number, PageStatus>>
    >;

    hasLoadedPersistedDecisions: boolean;
    decisionLoadError: boolean;

    decisionSaveError: string | null;
    hasDecisionConflict: boolean;

    clearDecisionSaveError: () => void;

    saveBeforeApply: (
        selections: ManualDecision[],
        statuses: Record<number, PageStatus>,
    ) => Promise<number>;
};

const AUTOSAVE_DELAY_MS = 500;

export function useReviewDecisionPersistence(
    documentId: string | null,
    hasReviewData: boolean,
): ReviewDecisionPersistenceResult {
    const [
        reviewDecisionState,
        setReviewDecisionState,
    ] = useState<NumberedReviewState>({
        manualSelections: [],
        imageAreaCounters: {},
    });

    const {
        manualSelections,
        imageAreaCounters,
    } = reviewDecisionState;

    // Retain the existing setter interface for all other
    // manual redaction and disclosure operations.
    const setManualSelections: Dispatch<
        SetStateAction<ManualDecision[]>
    > = useCallback(action => {
        setReviewDecisionState(previous => {
            const nextSelections =
                typeof action === "function"
                    ? action(previous.manualSelections)
                    : action;

            if (nextSelections === previous.manualSelections) {
                return previous;
            }

            return {
                ...previous,
                manualSelections: nextSelections,
            };
        });
    }, []);

    const addImageAreaDecision = useCallback(
        (area: NewImageArea) => {
            if (!documentId || area.documentId !== documentId) {
                return;
            }

            setReviewDecisionState(previous =>
                addNumberedImageArea(previous, area),
            );
        },
        [documentId],
    );

    const [
        pageStatuses,
        setPageStatuses,
    ] = useState<Record<number, PageStatus>>({});

    const [
        loadedDecisionDocumentId,
        setLoadedDecisionDocumentId,
    ] = useState<string | null>(null);

    const eligibleLoadDocumentId =
        documentId && hasReviewData
            ? documentId
            : null;

    const [
        previousLoadDocumentId,
        setPreviousLoadDocumentId,
    ] = useState<string | null>(null);

    // A document transition or loss of Review data must
    // invalidate the previous loaded-decision identity.
    if (previousLoadDocumentId !== eligibleLoadDocumentId) {
        setPreviousLoadDocumentId(eligibleLoadDocumentId);
        setLoadedDecisionDocumentId(null);
    }

    const hasLoadedPersistedDecisions =
        hasReviewData &&
        documentId !== null &&
        loadedDecisionDocumentId === documentId;

    const [decisionLoadError, setDecisionLoadError] = useState(false);

    const [
        asynchronousDecisionSaveError,
        setDecisionSaveError,
    ] = useState<string | null>(null);

    const [
        hasDecisionConflict,
        setHasDecisionConflict,
    ] = useState(false);

    const decisionRevisionRef = useRef(0);

    const [
        lastSavedDecisionState,
        setLastSavedDecisionState,
    ] = useState<string | null>(null);

    const autosaveTimeoutRef = useRef<
        ReturnType<typeof setTimeout> | null
    >(null);

    const activeDecisionSaveRef = useRef<
        Promise<SaveRedactionDecisionsResponse> | null
    >(null);

    // Request integrity is derived from current Review
    // state, rather than being synchronized through an effect.
    const requestValidation = useMemo(() => {
        if (
            !documentId ||
            !hasLoadedPersistedDecisions ||
            decisionLoadError ||
            hasDecisionConflict
        ) {
            return { status: "inactive" } as const;
        }

        try {
            const request = buildApplyRedactionsRequest(
                documentId,
                manualSelections,
                pageStatuses,
                imageAreaCounters,
            );

            return {
                status: "valid",
                serialized: JSON.stringify(request),
            } as const;
        } catch {
            return { status: "invalid" } as const;
        }
    }, [
        documentId,
        hasLoadedPersistedDecisions,
        decisionLoadError,
        hasDecisionConflict,
        manualSelections,
        pageStatuses,
        imageAreaCounters,
    ]);

    const decisionSaveError =
        requestValidation.status === "invalid"
            ? "Unable to save redaction decisions. " +
              "One or more text redaction ranges are invalid."
            : asynchronousDecisionSaveError;

    useEffect(() => {
        if (!documentId || !hasReviewData) {
            return;
        }

        const currentDocumentId = documentId;
        let isActive = true;

        async function loadPersistedDecisions() {
            try {
                const persisted =
                    await fetchJson<RedactionDecisionSet>(
                        `${process.env.NEXT_PUBLIC_API_BASE_URL}/documents/${currentDocumentId}/redaction-decisions`,
                    );

                if (!isActive) {
                    return;
                }

                if (persisted.documentId !== currentDocumentId) {
                    throw new Error(
                        "Saved redaction document mismatch.",
                    );
                }

                const hasTextDecisions = persisted.decisions.some(
                    (decision) =>
                        decision.kind === "text" ||
                        decision.kind === "table_cell",
                );

                if (hasTextDecisions) {
                    const sourcePages =
                        await loadReviewSearchPages(
                            currentDocumentId,
                        );

                    if (!isActive) {
                        return;
                    }

                    assertPersistedTextDecisionTargets(
                        persisted.decisions,
                        sourcePages,
                    );
                }

                const restored =
                    buildReviewStateFromPersistedDecisions(
                        currentDocumentId,
                        persisted.decisions,
                        persisted.imageAreaCounters,
                    );

                const restoredRequest =
                    buildApplyRedactionsRequest(
                        currentDocumentId,
                        restored.manualSelections,
                        restored.pageStatuses,
                        restored.imageAreaCounters,
                    );

                setLastSavedDecisionState(
                    JSON.stringify(restoredRequest),
                );

                setReviewDecisionState({
                    manualSelections: restored.manualSelections,
                    imageAreaCounters: restored.imageAreaCounters,
                });

                setPageStatuses(
                    restored.pageStatuses,
                );

                decisionRevisionRef.current =
                    persisted.revision;

                setDecisionLoadError(false);
                setLoadedDecisionDocumentId(currentDocumentId);
            } catch (error) {
                if (!isActive) {
                    return;
                }

                console.error(
                    "Failed to load persisted redaction decisions",
                    error,
                );

                setLoadedDecisionDocumentId(null);
                setDecisionLoadError(true);
            }
        }

        void loadPersistedDecisions();

        return () => {
            isActive = false;
        };
    }, [documentId, hasReviewData]);

    const saveCurrentDecisions = useCallback(
        async (
            selections: ManualDecision[],
            statuses: Record<number, PageStatus>,
            counters: ImageAreaCounters,
        ): Promise<SaveRedactionDecisionsResponse> => {
            if (!documentId) {
                throw new Error("Missing document ID.");
            }

            try {
                const request =
                    buildApplyRedactionsRequest(
                        documentId,
                        selections,
                        statuses,
                        counters,
                    );

                const response =
                    await fetchJson<SaveRedactionDecisionsResponse>(
                        `${process.env.NEXT_PUBLIC_API_BASE_URL}/documents/${documentId}/redaction-decisions`,
                        {
                            method: "PUT",
                            headers: {
                                "Content-Type": "application/json",
                            },
                            body: JSON.stringify({
                                ...request,
                                expectedRevision:
                                    decisionRevisionRef.current,
                            }),
                        },
                    );

                decisionRevisionRef.current =
                    response.revision;

                setLastSavedDecisionState(
                    JSON.stringify(request),
                );

                setDecisionSaveError(null);

                return response;
            } catch (error) {
                if (
                    error instanceof ApiError &&
                    error.status === 409
                ) {
                    setHasDecisionConflict(true);

                    setDecisionSaveError(
                        "This document has been changed in another tab. Refresh the page to load the latest saved decisions.",
                    );

                    throw error;
                }

                console.error(
                    "Failed to save redaction decisions",
                    error,
                );

                setDecisionSaveError(
                    "Unable to save redaction decisions. Your latest changes may not have been saved.",
                );

                throw error;
            }
        },
        [documentId],
    );

    useEffect(() => {
        if (
            !documentId ||
            !hasLoadedPersistedDecisions ||
            decisionLoadError ||
            hasDecisionConflict
        ) {
            return;
        }

        if (requestValidation.status !== "valid") {
            return;
        }

        const currentDecisionState =
            requestValidation.serialized;

        if (
            currentDecisionState ===
            lastSavedDecisionState
        ) {
            return;
        }

        if (autosaveTimeoutRef.current) {
            clearTimeout(
                autosaveTimeoutRef.current,
            );
        }

        autosaveTimeoutRef.current = setTimeout(
            () => {
                const previousSave =
                    activeDecisionSaveRef.current;

                const savePromise = (async () => {
                    if (previousSave) {
                        try {
                            await previousSave;
                        } catch (error) {
                            if (
                                error instanceof ApiError &&
                                error.status === 409
                            ) {
                                throw error;
                            }
                        }
                    }

                    return saveCurrentDecisions(
                        manualSelections,
                        pageStatuses,
                        imageAreaCounters,
                    );
                })();

                activeDecisionSaveRef.current =
                    savePromise;

                void savePromise
                    .catch(() => { })
                    .finally(() => {
                        if (
                            activeDecisionSaveRef.current ===
                            savePromise
                        ) {
                            activeDecisionSaveRef.current =
                                null;
                        }
                    });
            },
            AUTOSAVE_DELAY_MS,
        );

        return () => {
            if (autosaveTimeoutRef.current) {
                clearTimeout(
                    autosaveTimeoutRef.current,
                );
            }
        };
    }, [
        requestValidation,
        documentId,
        manualSelections,
        pageStatuses,
        imageAreaCounters,
        hasLoadedPersistedDecisions,
        decisionLoadError,
        hasDecisionConflict,
        lastSavedDecisionState,
        saveCurrentDecisions,
    ]);

    const saveBeforeApply = useCallback(
        async (
            selections: ManualDecision[],
            statuses: Record<number, PageStatus>,
        ): Promise<number> => {
            if (!hasLoadedPersistedDecisions || decisionLoadError) {
                throw new Error(
                    "Saved redaction decisions could not be verified.",
                );
            }

            if (autosaveTimeoutRef.current) {
                clearTimeout(
                    autosaveTimeoutRef.current,
                );

                autosaveTimeoutRef.current = null;
            }

            if (activeDecisionSaveRef.current) {
                try {
                    await activeDecisionSaveRef.current;
                } catch (error) {
                    if (
                        error instanceof ApiError &&
                        error.status === 409
                    ) {
                        throw error;
                    }
                }
            }

            const response =
                await saveCurrentDecisions(
                    selections,
                    statuses,
                    imageAreaCounters,
                );

            return response.revision;
        },
        [
            saveCurrentDecisions,
            imageAreaCounters,
            hasLoadedPersistedDecisions,
            decisionLoadError,
        ],
    );

    const clearDecisionSaveError =
        useCallback(() => {
            setDecisionSaveError(null);
        }, []);

    return {
        manualSelections,
        setManualSelections,
        addImageAreaDecision,

        pageStatuses,
        setPageStatuses,

        hasLoadedPersistedDecisions,
        decisionLoadError,

        decisionSaveError,
        hasDecisionConflict,

        clearDecisionSaveError,
        saveBeforeApply,
    };
}
