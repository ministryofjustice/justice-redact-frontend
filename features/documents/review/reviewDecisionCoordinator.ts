import {
    ApiError,
    fetchJson,
} from "../../../app/lib/api";

import type {
    ServiceErrorVariant,
} from "../../../app/components/ServiceErrorPage";

import {
    buildApplyRedactionsRequest,
} from "../../../app/review/applyRedactions";

import {
    buildReviewStateFromPersistedDecisions,
} from "../../../app/review/redactionDecisionPersistence";

import {
    addNumberedImageArea,
    type NewImageArea,
} from "../../../app/review/imageAreaNumbering";

import type {
    ReviewConnectionState,
} from "../../../app/review/connectionStatus";

import type {
    ImageAreaCounters,
    ManualDecision,
    PageStatus,
    RedactionDecisionSet,
} from "../../../app/review/types";

import type {
    SetStateAction,
} from "react";

export const AUTOSAVE_DELAY_MS = 500;
export const CONNECTION_RETRY_DELAY_MS = 5_000;
export const DECISION_REQUEST_TIMEOUT_MS = 10_000;

type Snapshot = ReturnType<
    typeof buildApplyRedactionsRequest
>;

type ReviewState = {
    manualSelections: ManualDecision[];
    pageStatuses: Record<number, PageStatus>;
    imageAreaCounters: ImageAreaCounters;
};

type SaveResponse = {
    documentId: string;
    status: string;
    revision: number;
};

type InterruptedSave = {
    snapshot: Snapshot;
    expectedRevision: number;
};

export type DecisionPersistenceView = ReviewState & {
    hasLoadedPersistedDecisions: boolean;
    decisionLoadError: boolean;
    decisionSaveError: string | null;
    hasDecisionConflict: boolean;
    connectionState: ReviewConnectionState;
    hasUnconfirmedDecisions: boolean;
    terminalError: ServiceErrorVariant | null;
};

const CONFLICT_MESSAGE =
    "This document has been changed in another tab. " +
    "Refresh the page to load the latest saved decisions.";

const SAVE_ERROR_MESSAGE =
    "Unable to save redaction decisions. " +
    "Your latest changes may not have been saved.";

class DecisionConflictError extends Error {}

export function createInitialPersistenceView():
    DecisionPersistenceView {
    return {
        manualSelections: [],
        pageStatuses: {},
        imageAreaCounters: {},
        hasLoadedPersistedDecisions: false,
        decisionLoadError: false,
        decisionSaveError: null,
        hasDecisionConflict: false,
        connectionState: "connected",
        hasUnconfirmedDecisions: false,
        terminalError: null,
    };
}

// JSONB does not preserve object key ordering. Preserve array
// ordering while comparing object properties deterministically.
function snapshotKey(snapshot: Snapshot): string {
    return JSON.stringify(snapshot, (_key, value: unknown) => {
        if (
            typeof value === "object" &&
            value !== null &&
            !Array.isArray(value)
        ) {
            return Object.fromEntries(
                Object.entries(value).sort(
                    ([left], [right]) =>
                        left < right ? -1 : left > right ? 1 : 0,
                ),
            );
        }

        return value;
    });
}

function snapshotsEqual(
    first: Snapshot,
    second: Snapshot,
): boolean {
    return snapshotKey(first) === snapshotKey(second);
}

function isRetryableFailure(error: unknown): boolean {
    return error instanceof ApiError && (
        error.retryable ||
        error.status === null ||
        error.status === 500
    );
}

function isRevisionConflict(error: unknown): boolean {
    return error instanceof ApiError &&
        error.status === 409;
}

function getTerminalError(
    error: unknown,
): ServiceErrorVariant | null {
    if (!(error instanceof ApiError)) {
        return null;
    }

    switch (error.status) {
        case 403:
            return 403;
        case 404:
            return "resume-link-not-recognised";
        case 410:
            return "resume-link-expired";
        default:
            return null;
    }
}

function resolveAction<T>(
    previous: T,
    action: SetStateAction<T>,
): T {
    return typeof action === "function"
        ? (action as (value: T) => T)(previous)
        : action;
}

export function createReviewDecisionCoordinator(
    documentId: string,
    onChange: (view: DecisionPersistenceView) => void,
) {
    const endpoint =
        `${process.env.NEXT_PUBLIC_API_BASE_URL}/documents/` +
        `${encodeURIComponent(documentId)}/redaction-decisions`;

    let view = createInitialPersistenceView();

    let disposed = false;
    let applyReserved = false;
    let requiresRefresh = false;
    let connectionGeneration = 0;
    let recoveryConflictRevision: number | null = null;

    let revision = 0;

    let acknowledgedSnapshot: Snapshot | null = null;
    let interruptedSave: InterruptedSave | null = null;

    let currentSnapshot = buildApplyRedactionsRequest(
        documentId,
        [],
        {},
        {},
    );

    let autosaveTimer: ReturnType<typeof setTimeout> | null =
        null;

    let recoveryTimer: ReturnType<typeof setTimeout> | null =
        null;

    let activeOperation: Promise<void> | null = null;
    let activeController: AbortController | null = null;

    function hasPendingChanges(): boolean {
        return acknowledgedSnapshot !== null &&
            !snapshotsEqual(
                currentSnapshot,
                acknowledgedSnapshot,
            );
    }

    function publish(
        changes: Partial<DecisionPersistenceView> = {},
    ) {
        if (disposed) return;

        view = {
            ...view,
            ...changes,
            hasUnconfirmedDecisions:
                interruptedSave !== null ||
                hasPendingChanges(),
        };

        onChange(view);
    }

    function ensureActive() {
        if (disposed) {
            throw new DOMException(
                "Decision persistence disposed.",
                "AbortError",
            );
        }
    }

    function clearAutosave() {
        if (autosaveTimer !== null) {
            clearTimeout(autosaveTimer);
            autosaveTimer = null;
        }
    }

    function clearRecovery() {
        if (recoveryTimer !== null) {
            clearTimeout(recoveryTimer);
            recoveryTimer = null;
        }
    }

    function canInteract(): boolean {
        return !disposed &&
            view.hasLoadedPersistedDecisions &&
            view.connectionState === "connected" &&
            !view.hasDecisionConflict &&
            !view.terminalError &&
            !requiresRefresh &&
            !applyReserved;
    }

    function isConnectionBlocked(): boolean {
        return view.connectionState !== "connected" ||
            view.terminalError !== null ||
            requiresRefresh;
    }

    async function request<T>(
        init: RequestInit = {},
    ): Promise<T> {
        ensureActive();

        const controller = new AbortController();
        activeController = controller;

        let timeout: ReturnType<typeof setTimeout>;

        const deadline = new Promise<never>(
            (_resolve, reject) => {
                timeout = setTimeout(() => {
                    reject(new ApiError(
                        "The decision request timed out.",
                        null,
                        true,
                    ));

                    controller.abort();
                }, DECISION_REQUEST_TIMEOUT_MS);
            },
        );

        const cancelled = new Promise<never>(
            (_resolve, reject) => {
                controller.signal.addEventListener(
                    "abort",
                    () => reject(new DOMException(
                        "Decision request cancelled.",
                        "AbortError",
                    )),
                    { once: true },
                );
            },
        );

        try {
            const result = await Promise.race([
                fetchJson<T>(endpoint, {
                    ...init,
                    cache: "no-store",
                    signal: controller.signal,
                }),
                deadline,
                cancelled,
            ]);

            ensureActive();

            return result;
        } finally {
            clearTimeout(timeout!);

            if (activeController === controller) {
                activeController = null;
            }
        }
    }

    function validateRevision(value: number) {
        if (!Number.isSafeInteger(value) || value < 0) {
            throw new ApiError(
                "Invalid decision revision returned.",
                200,
                true,
            );
        }
    }

    async function readSavedState() {
        const persisted =
            await request<RedactionDecisionSet>();

        validateRevision(persisted.revision);

        if (
            persisted.documentId !== documentId ||
            !Array.isArray(persisted.decisions)
        ) {
            throw new ApiError(
                "Invalid persisted decisions response.",
                200,
                true,
            );
        }

        const restored =
            buildReviewStateFromPersistedDecisions(
                documentId,
                persisted.decisions,
                persisted.imageAreaCounters,
            );

        return {
            restored,
            revision: persisted.revision,
            snapshot: buildApplyRedactionsRequest(
                documentId,
                restored.manualSelections,
                restored.pageStatuses,
                restored.imageAreaCounters,
            ),
        };
    }

    function acknowledge(
        snapshot: Snapshot,
        savedRevision: number,
    ) {
        revision = savedRevision;
        acknowledgedSnapshot = snapshot;
        interruptedSave = null;
        recoveryConflictRevision = null;

        publish({
            decisionSaveError: null,
        });
    }

    async function writeSnapshot(
        snapshot: Snapshot,
        expectedRevision: number,
    ) {
        ensureActive();

        // Keep the exact payload until its outcome is known.
        interruptedSave = {
            snapshot,
            expectedRevision,
        };

        publish();

        const response = await request<SaveResponse>({
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                ...snapshot,
                expectedRevision,
            }),
        });

        validateRevision(response.revision);

        if (
            response.documentId !== documentId ||
            response.status !== "saved" ||
            response.revision < expectedRevision ||
            response.revision > expectedRevision + 1
        ) {
            throw new ApiError(
                "Invalid decision save acknowledgement.",
                200,
                true,
            );
        }

        acknowledge(
            snapshot,
            response.revision,
        );
    }

    function interruptConnection() {
        if (
            disposed ||
            !view.hasLoadedPersistedDecisions ||
            view.hasDecisionConflict ||
            requiresRefresh ||
            view.terminalError
        ) {
            return;
        }

        clearAutosave();

        publish({
            connectionState: "interrupted",
        });

        scheduleRecovery();
    }

    function markConflict() {
        clearAutosave();
        clearRecovery();

        publish({
            connectionState: "connected",
            hasDecisionConflict: true,
            decisionSaveError: CONFLICT_MESSAGE,
        });
    }

    function handleFailure(
        error: unknown,
        recovering: boolean,
    ) {
        if (disposed) return;

        if (error instanceof DecisionConflictError) {
            markConflict();
            return;
        }

        if (isRevisionConflict(error)) {
            if (recovering) {
                // A timed-out request may have committed
                // between the recovery GET and retry PUT.
                // Reconcile again before declaring a conflict.
                recoveryConflictRevision =
                    interruptedSave?.expectedRevision ?? null;
                interruptConnection();
            } else {
                interruptedSave = null;
                markConflict();
            }

            return;
        }

        if (isRetryableFailure(error)) {
            interruptConnection();
            return;
        }

        const terminalError = getTerminalError(error);

        clearAutosave();
        clearRecovery();

        // A definitive rejection must not become an
        // endlessly repeating connection recovery request.
        if (!recovering) {
            interruptedSave = null;
        } else {
            requiresRefresh = true;
        }

        publish({
            connectionState: "connected",
            terminalError,
            decisionSaveError: recovering
                ? SAVE_ERROR_MESSAGE +
                    " Refresh the page to load saved decisions."
                : SAVE_ERROR_MESSAGE,
        });
    }

    function runExclusive(
        operation: () => Promise<void>,
    ): Promise<void> {
        if (activeOperation !== null) {
            return Promise.reject(new Error(
                "Another persistence operation is active.",
            ));
        }

        let completed = false;

        const promise: Promise<void> = (async () => {
            await operation();
            completed = true;
        })().finally(() => {
            if (activeOperation === promise) {
                activeOperation = null;
            }

            if (disposed) return;

            if (view.connectionState === "interrupted") {
                scheduleRecovery();
            } else if (completed) {
                scheduleAutosave();
            }
        });

        activeOperation = promise;

        return promise;
    }

    function scheduleAutosave() {
        clearAutosave();

        if (
            !canInteract() ||
            !hasPendingChanges() ||
            activeOperation !== null
        ) {
            return;
        }

        autosaveTimer = setTimeout(() => {
            autosaveTimer = null;

            if (
                !canInteract() ||
                !hasPendingChanges() ||
                activeOperation !== null
            ) {
                return;
            }

            void runExclusive(async () => {
                try {
                    await writeSnapshot(
                        currentSnapshot,
                        revision,
                    );
                } catch (error) {
                    handleFailure(error, false);
                    throw error;
                }
            }).catch(() => {});
        }, AUTOSAVE_DELAY_MS);
    }

    function updateReviewState(
        changes: Partial<ReviewState>,
    ) {
        if (!canInteract()) return;

        const next = {
            manualSelections: view.manualSelections,
            pageStatuses: view.pageStatuses,
            imageAreaCounters: view.imageAreaCounters,
            ...changes,
        };

        const snapshot = buildApplyRedactionsRequest(
            documentId,
            next.manualSelections,
            next.pageStatuses,
            next.imageAreaCounters,
        );

        currentSnapshot = snapshot;

        publish(next);

        scheduleAutosave();
    }

    function setManualSelections(
        action: SetStateAction<ManualDecision[]>,
    ) {
        if (!canInteract()) return;

        const next = resolveAction(
            view.manualSelections,
            action,
        );

        if (next === view.manualSelections) return;

        updateReviewState({
            manualSelections: next,
        });
    }

    function setPageStatuses(
        action: SetStateAction<Record<number, PageStatus>>,
    ) {
        if (!canInteract()) return;

        const next = resolveAction(
            view.pageStatuses,
            action,
        );

        if (next === view.pageStatuses) return;

        updateReviewState({
            pageStatuses: next,
        });
    }

    function addImageAreaDecision(area: NewImageArea) {
        if (
            !canInteract() ||
            area.documentId !== documentId
        ) {
            return;
        }

        const next = addNumberedImageArea({
            manualSelections: view.manualSelections,
            imageAreaCounters: view.imageAreaCounters,
        }, area);

        updateReviewState(next);
    }

    async function recover() {
        const generation = connectionGeneration;
        const persisted = await readSavedState();

        if (
            recoveryConflictRevision !== null &&
            persisted.revision === recoveryConflictRevision
        ) {
            // A revision conflict followed by an unchanged
            // authoritative revision is inconsistent. Stop
            // retrying rather than enter an infinite loop.
            throw new DecisionConflictError();
        }

        const uncertain = interruptedSave;

        if (uncertain) {
            const matchesInterrupted = snapshotsEqual(
                persisted.snapshot,
                uncertain.snapshot,
            );

            const originalRevision =
                uncertain.expectedRevision;

            if (
                persisted.revision === originalRevision + 1 &&
                matchesInterrupted
            ) {
                // The original PUT committed successfully,
                // but its acknowledgement was lost.
                acknowledge(
                    uncertain.snapshot,
                    persisted.revision,
                );
            } else if (
                persisted.revision === originalRevision &&
                acknowledgedSnapshot !== null &&
                snapshotsEqual(
                    persisted.snapshot,
                    acknowledgedSnapshot,
                )
            ) {
                if (matchesInterrupted) {
                    // A no-op save was already satisfied.
                    acknowledge(
                        uncertain.snapshot,
                        persisted.revision,
                    );
                } else {
                    // The original write has not committed.
                    // Replay it with its original revision.
                    await writeSnapshot(
                        uncertain.snapshot,
                        originalRevision,
                    );
                }
            } else {
                throw new DecisionConflictError();
            }
        } else if (
            persisted.revision !== revision ||
            acknowledgedSnapshot === null ||
            !snapshotsEqual(
                persisted.snapshot,
                acknowledgedSnapshot,
            )
        ) {
            throw new DecisionConflictError();
        }

        // Changes made while the original save was in flight
        // may not have been part of that request.
        if (hasPendingChanges()) {
            await writeSnapshot(
                currentSnapshot,
                revision,
            );
        }

        if (
            interruptedSave !== null ||
            hasPendingChanges()
        ) {
            throw new ApiError(
                "Pending decisions remain unconfirmed.",
                null,
                true,
            );
        }

        if (generation !== connectionGeneration) {
            throw new ApiError(
                "Connection changed during recovery.",
                null,
                true,
            );
        }

        clearRecovery();

        publish({
            connectionState: "restored",
            decisionSaveError: null,
        });
    }

    function startRecovery() {
        clearRecovery();

        if (
            disposed ||
            view.connectionState !== "interrupted" ||
            activeOperation !== null
        ) {
            return;
        }

        void runExclusive(async () => {
            try {
                await recover();
            } catch (error) {
                handleFailure(error, true);
                throw error;
            }
        }).catch(() => {});
    }

    function scheduleRecovery() {
        if (
            disposed ||
            view.connectionState !== "interrupted" ||
            recoveryTimer !== null ||
            activeOperation !== null
        ) {
            return;
        }

        recoveryTimer = setTimeout(() => {
            recoveryTimer = null;
            startRecovery();
        }, CONNECTION_RETRY_DELAY_MS);
    }

    function handleOffline() {
        connectionGeneration += 1;
        interruptConnection();
    }

    function handleOnline() {
        if (view.connectionState === "interrupted") {
            startRecovery();
        }
    }

    function dismissConnectionRestored() {
        if (
            disposed ||
            view.connectionState !== "restored"
        ) {
            return;
        }

        publish({
            connectionState: "connected",
        });

        scheduleAutosave();
    }

    async function saveBeforeApply(
        selections: ManualDecision[],
        statuses: Record<number, PageStatus>,
    ): Promise<number> {
        if (!canInteract()) {
            throw new Error(
                "Review decisions are currently locked.",
            );
        }

        // Keep autosave and user mutations out of the
        // save-before-Apply / Apply POST sequence.
        applyReserved = true;
        clearAutosave();

        try {
            if (activeOperation !== null) {
                await activeOperation;
            }

            ensureActive();

            if (
                isConnectionBlocked() ||
                view.hasDecisionConflict
            ) {
                throw new Error(
                    "Review decisions are currently locked.",
                );
            }

            const requestedSnapshot =
                buildApplyRedactionsRequest(
                    documentId,
                    selections,
                    statuses,
                    view.imageAreaCounters,
                );

            if (!snapshotsEqual(
                requestedSnapshot,
                currentSnapshot,
            )) {
                throw new Error(
                    "Review decisions changed before Apply.",
                );
            }

            // Retain the existing explicit save-before-Apply
            // behaviour, including unchanged snapshots.
            await runExclusive(async () => {
                try {
                    await writeSnapshot(
                        currentSnapshot,
                        revision,
                    );
                } catch (error) {
                    handleFailure(error, false);
                    throw error;
                }
            });

            if (isConnectionBlocked()) {
                throw new Error(
                    "Connection interrupted before Apply.",
                );
            }

            return revision;
        } catch (error) {
            applyReserved = false;
            throw error;
        }
    }

    function releaseApplyReservation() {
        applyReserved = false;

        if (view.connectionState === "interrupted") {
            scheduleRecovery();
        } else if (!view.decisionSaveError) {
            scheduleAutosave();
        }
    }

    function clearDecisionSaveError() {
        if (
            !isConnectionBlocked() &&
            !view.hasDecisionConflict
        ) {
            publish({
                decisionSaveError: null,
            });
        }
    }

    async function load() {
        publish();

        try {
            const persisted = await readSavedState();

            currentSnapshot = persisted.snapshot;
            acknowledgedSnapshot = persisted.snapshot;
            revision = persisted.revision;

            publish({
                ...persisted.restored,
                hasLoadedPersistedDecisions: true,
                decisionLoadError: false,
            });

            if (navigator.onLine === false) {
                interruptConnection();
            }
        } catch (error) {
            if (disposed) return;

            publish({
                decisionLoadError: true,
                terminalError: getTerminalError(error),
            });
        }
    }

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    function dispose() {
        disposed = true;

        clearAutosave();
        clearRecovery();

        activeController?.abort();

        window.removeEventListener(
            "offline",
            handleOffline,
        );

        window.removeEventListener(
            "online",
            handleOnline,
        );
    }

    return {
        load,
        dispose,
        canInteract,
        isConnectionBlocked,
        setManualSelections,
        setPageStatuses,
        addImageAreaDecision,
        saveBeforeApply,
        releaseApplyReservation,
        clearDecisionSaveError,
        dismissConnectionRestored,
    };
}
