// @vitest-environment jsdom

import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    ApiError,
} from "../app/lib/api";

import {
    AUTOSAVE_DELAY_MS,
    CONNECTION_RETRY_DELAY_MS,
    DECISION_REQUEST_TIMEOUT_MS,
    createInitialPersistenceView,
    createReviewDecisionCoordinator,
} from "../features/documents/review/reviewDecisionCoordinator";

const mocks = vi.hoisted(() => ({
    fetchJson: vi.fn(),
}));

vi.mock("../app/lib/api", async importOriginal => {
    const actual =
        await importOriginal<typeof import("../app/lib/api")>();

    return {
        ...actual,
        fetchJson: mocks.fetchJson,
    };
});

const DOCUMENT_ID = "connection-test";

const deletedPage = {
    kind: "page",
    pageNumber: 1,
    action: "delete",
    source: "manual",
};

const exemptedPage = {
    kind: "page",
    pageNumber: 1,
    action: "exempt",
    source: "manual",
};

const deletedSecondPage = {
    ...deletedPage,
    pageNumber: 2,
};

function persisted(
    revision = 4,
    decisions: unknown[] = [],
    imageAreaCounters?: Record<string, number>,
) {
    return {
        documentId: DOCUMENT_ID,
        revision,
        decisions,
        updatedAt: null,
        ...(imageAreaCounters
            ? { imageAreaCounters }
            : {}),
    };
}

function saved(revision: number) {
    return {
        documentId: DOCUMENT_ID,
        revision,
        status: "saved",
    };
}

function unavailable() {
    return new ApiError(
        "Database unavailable",
        503,
        true,
    );
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;

    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });

    return { promise, resolve, reject };
}

function putRequests() {
    return mocks.fetchJson.mock.calls
        .filter(call => call[1]?.method === "PUT")
        .map(call => JSON.parse(
            String(call[1].body),
        ));
}

async function advance(ms: number) {
    await vi.advanceTimersByTimeAsync(ms);
}

const disposers: Array<() => void> = [];

async function mount(
    initial = persisted(),
) {
    mocks.fetchJson.mockResolvedValueOnce(initial);

    let view = createInitialPersistenceView();

    const coordinator =
        createReviewDecisionCoordinator(
            DOCUMENT_ID,
            next => {
                view = next;
            },
        );

    disposers.push(coordinator.dispose);

    await coordinator.load();

    return {
        coordinator,
        getView: () => view,
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    mocks.fetchJson.mockReset();
});

afterEach(() => {
    for (const dispose of disposers.splice(0)) {
        dispose();
    }

    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("review connection recovery", () => {
    it("preserves the debounce and normal successful saving", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson.mockResolvedValueOnce(saved(5));

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS - 1);

        expect(putRequests()).toHaveLength(0);
        expect(getView().hasUnconfirmedDecisions).toBe(true);

        await advance(1);

        expect(putRequests()).toEqual([{
            documentId: DOCUMENT_ID,
            expectedRevision: 4,
            decisions: [deletedPage],
        }]);

        expect(getView().connectionState).toBe("connected");
        expect(getView().hasUnconfirmedDecisions).toBe(false);
    });

    it("locks all decision mutations after a failed save", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson.mockRejectedValueOnce(
            unavailable(),
        );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);

        expect(getView().connectionState).toBe("interrupted");
        expect(getView().hasUnconfirmedDecisions).toBe(true);

        coordinator.setPageStatuses({
            1: "exempted",
        });

        coordinator.setManualSelections([]);

        coordinator.addImageAreaDecision({
            documentId: DOCUMENT_ID,
            pageNumber: 2,
            imageId: "image-1",
            areaId: "area-1",
            rect: {
                x0: 0.1,
                y0: 0.1,
                x1: 0.5,
                y1: 0.5,
            },
        });

        coordinator.dismissConnectionRestored();

        expect(getView().pageStatuses).toEqual({
            1: "deleted",
        });

        expect(getView().manualSelections).toEqual([]);
        expect(getView().imageAreaCounters).toEqual({});
        expect(getView().connectionState).toBe("interrupted");

        await expect(
            coordinator.saveBeforeApply(
                [],
                { 1: "deleted" },
            ),
        ).rejects.toThrow();

        expect(putRequests()).toHaveLength(1);
    });

    it("automatically retries without further user interaction", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson
            .mockRejectedValueOnce(unavailable())
            .mockResolvedValueOnce(persisted(4))
            .mockResolvedValueOnce(saved(5));

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);

        expect(getView().connectionState).toBe("interrupted");

        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(putRequests()).toEqual([
            {
                documentId: DOCUMENT_ID,
                expectedRevision: 4,
                decisions: [deletedPage],
            },
            {
                documentId: DOCUMENT_ID,
                expectedRevision: 4,
                decisions: [deletedPage],
            },
        ]);

        expect(getView().connectionState).toBe("restored");
        expect(getView().hasUnconfirmedDecisions).toBe(false);

        // Restored is still interaction-locked.
        coordinator.setPageStatuses({
            1: "exempted",
        });

        expect(getView().pageStatuses).toEqual({
            1: "deleted",
        });

        coordinator.dismissConnectionRestored();

        expect(getView().connectionState).toBe("connected");
        expect(coordinator.canInteract()).toBe(true);
    });

    it("reconciles a committed save whose response was lost", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson
            .mockRejectedValueOnce(
                new ApiError("Network failure", null, true),
            )
            .mockResolvedValueOnce(
                persisted(5, [deletedPage]),
            );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);
        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(putRequests()).toHaveLength(1);
        expect(getView().connectionState).toBe("restored");
        expect(getView().hasDecisionConflict).toBe(false);

        coordinator.dismissConnectionRestored();

        mocks.fetchJson.mockResolvedValueOnce(saved(6));

        coordinator.setPageStatuses({
            1: "exempted",
        });

        await advance(AUTOSAVE_DELAY_MS);

        expect(putRequests()[1]).toEqual({
            documentId: DOCUMENT_ID,
            expectedRevision: 5,
            decisions: [exemptedPage],
        });
    });

    it("preserves changes made while the failed save was in flight", async () => {
        const { coordinator, getView } = await mount();

        const firstSave = deferred<unknown>();

        mocks.fetchJson
            .mockReturnValueOnce(firstSave.promise)
            .mockResolvedValueOnce(
                persisted(5, [deletedPage]),
            )
            .mockResolvedValueOnce(saved(6));

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);

        coordinator.setPageStatuses({
            1: "deleted",
            2: "deleted",
        });

        firstSave.reject(unavailable());

        await advance(0);

        expect(getView().connectionState).toBe("interrupted");

        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(putRequests()).toEqual([
            {
                documentId: DOCUMENT_ID,
                expectedRevision: 4,
                decisions: [deletedPage],
            },
            {
                documentId: DOCUMENT_ID,
                expectedRevision: 5,
                decisions: [
                    deletedPage,
                    deletedSecondPage,
                ],
            },
        ]);

        expect(getView().connectionState).toBe("restored");
        expect(getView().hasUnconfirmedDecisions).toBe(false);
    });

    it("does not overwrite genuine concurrent edits", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson
            .mockRejectedValueOnce(unavailable())
            .mockResolvedValueOnce(
                persisted(5, [exemptedPage]),
            );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);
        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(getView().hasDecisionConflict).toBe(true);
        expect(getView().decisionSaveError).toContain(
            "Refresh the page",
        );

        expect(getView().connectionState).not.toBe("restored");
        expect(coordinator.canInteract()).toBe(false);

        await advance(CONNECTION_RETRY_DELAY_MS * 2);

        expect(putRequests()).toHaveLength(1);
    });

    it("reconciles when the timed-out write commits during a retry", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson
            .mockRejectedValueOnce(unavailable())
            .mockResolvedValueOnce(persisted(4))
            .mockRejectedValueOnce(
                new ApiError("Conflict", 409, false),
            )
            .mockResolvedValueOnce(
                persisted(5, [deletedPage]),
            );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);
        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(getView().connectionState).toBe("interrupted");
        expect(getView().hasDecisionConflict).toBe(false);

        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(getView().connectionState).toBe("restored");
        expect(getView().hasDecisionConflict).toBe(false);
        expect(putRequests()).toHaveLength(2);
    });

    it("detects offline while idle and verifies restoration", async () => {
        const { coordinator, getView } = await mount();

        window.dispatchEvent(new Event("offline"));

        expect(getView().connectionState).toBe("interrupted");
        expect(getView().hasUnconfirmedDecisions).toBe(false);
        expect(coordinator.canInteract()).toBe(false);

        const recovery = deferred<unknown>();

        mocks.fetchJson.mockReturnValueOnce(
            recovery.promise,
        );

        window.dispatchEvent(new Event("online"));

        await advance(0);

        expect(getView().connectionState).toBe("interrupted");

        recovery.resolve(persisted(4));

        await advance(0);

        expect(getView().connectionState).toBe("restored");
        expect(putRequests()).toHaveLength(0);
    });

    it("does not overlap recovery requests", async () => {
        const { coordinator, getView } = await mount();

        const recovery = deferred<unknown>();

        mocks.fetchJson
            .mockRejectedValueOnce(unavailable())
            .mockReturnValueOnce(recovery.promise);

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);
        await advance(CONNECTION_RETRY_DELAY_MS);

        window.dispatchEvent(new Event("online"));
        window.dispatchEvent(new Event("online"));

        await advance(1_000);

        // Initial GET, failed PUT, active recovery GET.
        expect(mocks.fetchJson).toHaveBeenCalledTimes(3);

        recovery.reject(unavailable());

        await advance(0);

        expect(getView().connectionState).toBe("interrupted");
    });

    it("interrupts when a save exceeds its timeout", async () => {
        const { coordinator, getView } = await mount();

        const stalledSave = deferred<unknown>();

        mocks.fetchJson.mockReturnValueOnce(
            stalledSave.promise,
        );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);

        expect(getView().connectionState).toBe("connected");

        const signal = mocks.fetchJson.mock.calls[1][1].signal;

        await advance(DECISION_REQUEST_TIMEOUT_MS);

        expect(signal.aborted).toBe(true);
        expect(getView().connectionState).toBe("interrupted");
        expect(getView().hasUnconfirmedDecisions).toBe(true);
    });

    it("handles document expiry during recovery without retrying forever", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson
            .mockRejectedValueOnce(unavailable())
            .mockRejectedValueOnce(
                new ApiError("Document link expired", 410, false),
            );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);
        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(getView().terminalError).toBe(
            "resume-link-expired",
        );

        expect(coordinator.canInteract()).toBe(false);

        await advance(CONNECTION_RETRY_DELAY_MS * 2);

        expect(mocks.fetchJson).toHaveBeenCalledTimes(3);
    });

    it("does not treat validation failures as connectivity loss", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson.mockRejectedValueOnce(
            new ApiError("Invalid decisions", 422, false),
        );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);
        await advance(CONNECTION_RETRY_DELAY_MS * 2);

        expect(getView().connectionState).toBe("connected");
        expect(getView().decisionSaveError).toContain(
            "Unable to save redaction decisions",
        );

        expect(putRequests()).toHaveLength(1);
    });

    it("interrupts a failed explicit pre-Apply save", async () => {
        const { coordinator, getView } = await mount();

        mocks.fetchJson.mockRejectedValueOnce(
            unavailable(),
        );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await expect(
            coordinator.saveBeforeApply(
                [],
                { 1: "deleted" },
            ),
        ).rejects.toThrow();

        expect(getView().connectionState).toBe("interrupted");
        expect(coordinator.canInteract()).toBe(false);
        expect(putRequests()).toHaveLength(1);
    });

    it("preserves image-area counters after a lost save acknowledgement", async () => {
        const { coordinator, getView } = await mount();

        const rect = {
            x0: 0.1,
            y0: 0.2,
            x1: 0.5,
            y1: 0.6,
        };

        mocks.fetchJson
            .mockRejectedValueOnce(unavailable())
            .mockResolvedValueOnce(
                persisted(
                    5,
                    [{
                        source: "manual",
                        action: "redact",
                        rect,
                        areaNumber: 1,
                        areaId: "area-1",
                        imageId: "image-1",
                        pageNumber: 1,
                        kind: "image_area",
                    }],
                    { "1:image-1": 1 },
                ),
            );

        coordinator.addImageAreaDecision({
            documentId: DOCUMENT_ID,
            pageNumber: 1,
            imageId: "image-1",
            areaId: "area-1",
            rect,
        });

        await advance(AUTOSAVE_DELAY_MS);
        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(getView().connectionState).toBe("restored");
        expect(getView().imageAreaCounters).toEqual({
            "1:image-1": 1,
        });

        expect(putRequests()).toHaveLength(1);

        coordinator.dismissConnectionRestored();

        coordinator.addImageAreaDecision({
            documentId: DOCUMENT_ID,
            pageNumber: 1,
            imageId: "image-1",
            areaId: "area-2",
            rect,
        });

        expect(
            getView().manualSelections,
        ).toEqual([
            expect.objectContaining({
                areaNumber: 1,
            }),
            expect.objectContaining({
                areaNumber: 2,
            }),
        ]);
    });

    it("cancels recovery timers and ignores events after disposal", async () => {
        const { coordinator } = await mount();

        mocks.fetchJson.mockRejectedValueOnce(
            unavailable(),
        );

        coordinator.setPageStatuses({
            1: "deleted",
        });

        await advance(AUTOSAVE_DELAY_MS);

        coordinator.dispose();

        window.dispatchEvent(new Event("online"));

        await advance(CONNECTION_RETRY_DELAY_MS * 3);

        expect(mocks.fetchJson).toHaveBeenCalledTimes(2);
    });
});


describe("recoverable Review reads", () => {
    it("intercepts a failed Review read without rejecting its consumer", async () => {
        const { coordinator, getView } = await mount();

        const retry = deferred<string>();

        const operation = vi.fn()
            .mockRejectedValueOnce(unavailable())
            .mockReturnValueOnce(retry.promise);

        let settled = false;

        const result = coordinator.runReviewRead(operation);

        void result.then(
            () => { settled = true; },
            () => { settled = true; },
        );

        await advance(0);

        expect(getView().connectionState).toBe("interrupted");
        expect(settled).toBe(false);
        expect(coordinator.canInteract()).toBe(false);

        mocks.fetchJson.mockResolvedValueOnce(
            persisted(4),
        );

        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(operation).toHaveBeenCalledTimes(2);

        // The database is reachable, but the interrupted
        // Review read has not completed yet.
        expect(getView().connectionState).toBe("interrupted");
        expect(settled).toBe(false);

        retry.resolve("recovered Review data");

        await advance(0);

        await expect(result).resolves.toBe(
            "recovered Review data",
        );

        expect(getView().connectionState).toBe("restored");
        expect(getView().hasUnconfirmedDecisions).toBe(false);
    });

    it("recovers when initial persisted decisions cannot be loaded", async () => {
        mocks.fetchJson
            .mockRejectedValueOnce(unavailable())
            .mockResolvedValueOnce(
                persisted(4, [deletedPage]),
            );

        let view = createInitialPersistenceView();

        const coordinator =
            createReviewDecisionCoordinator(
                DOCUMENT_ID,
                next => { view = next; },
            );

        disposers.push(coordinator.dispose);

        await coordinator.load();

        expect(view.hasLoadedPersistedDecisions).toBe(false);
        expect(view.decisionLoadError).toBe(false);
        expect(view.connectionState).toBe("interrupted");

        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(view.hasLoadedPersistedDecisions).toBe(true);
        expect(view.pageStatuses).toEqual({
            1: "deleted",
        });

        expect(view.connectionState).toBe("restored");
        expect(putRequests()).toHaveLength(0);
    });

    it("recovers both initial decisions and initial Review data", async () => {
        mocks.fetchJson
            .mockRejectedValueOnce(unavailable())
            .mockResolvedValueOnce(persisted(4));

        let view = createInitialPersistenceView();

        const coordinator =
            createReviewDecisionCoordinator(
                DOCUMENT_ID,
                next => { view = next; },
            );

        disposers.push(coordinator.dispose);

        const operation = vi.fn()
            .mockRejectedValueOnce(unavailable())
            .mockResolvedValueOnce("Review data");

        const loading = coordinator.load();

        const result = coordinator.runReviewRead(operation);

        await loading;
        await advance(0);

        expect(view.connectionState).toBe("interrupted");

        await advance(CONNECTION_RETRY_DELAY_MS);

        await expect(result).resolves.toBe("Review data");

        expect(view.hasLoadedPersistedDecisions).toBe(true);
        expect(view.connectionState).toBe("restored");
    });

    it("keeps non-retryable Review errors available to existing error handling", async () => {
        const { coordinator, getView } = await mount();

        const error = new ApiError(
            "Invalid page range",
            400,
            false,
        );

        await expect(
            coordinator.runReviewRead(
                () => Promise.reject(error),
            ),
        ).rejects.toBe(error);

        expect(getView().connectionState).toBe("connected");

        await advance(CONNECTION_RETRY_DELAY_MS * 2);

        expect(mocks.fetchJson).toHaveBeenCalledTimes(1);
    });

    it("does not restore until pending saves and interrupted reads have completed", async () => {
        const { coordinator, getView } = await mount();

        const read = deferred<string>();

        const operation = vi.fn()
            .mockRejectedValueOnce(unavailable())
            .mockReturnValueOnce(read.promise);

        mocks.fetchJson
            .mockResolvedValueOnce(persisted(4))
            .mockResolvedValueOnce(saved(5));

        // A decision is pending but not yet autosaved.
        coordinator.setPageStatuses({
            1: "deleted",
        });

        const result = coordinator.runReviewRead(operation);

        await advance(0);

        expect(getView().connectionState).toBe("interrupted");
        expect(getView().hasUnconfirmedDecisions).toBe(true);

        await advance(CONNECTION_RETRY_DELAY_MS);

        expect(putRequests()).toHaveLength(1);
        expect(getView().hasUnconfirmedDecisions).toBe(false);

        // Saving the decisions alone must not restore Review.
        expect(getView().connectionState).toBe("interrupted");

        read.resolve("Recovered page");

        await advance(0);

        await expect(result).resolves.toBe("Recovered page");

        expect(getView().connectionState).toBe("restored");
    });

    it("detects a change to navigator.onLine without a browser event", async () => {
        const { coordinator, getView } = await mount();

        const online = vi.spyOn(
            window.navigator,
            "onLine",
            "get",
        );

        try {
            online.mockReturnValue(false);

            // No synthetic offline event.
            await advance(1_000);

            expect(getView().connectionState).toBe("interrupted");
            expect(coordinator.canInteract()).toBe(false);

            await advance(CONNECTION_RETRY_DELAY_MS);

            expect(mocks.fetchJson).toHaveBeenCalledTimes(1);

            mocks.fetchJson.mockResolvedValueOnce(
                persisted(4),
            );

            online.mockReturnValue(true);

            // No synthetic online event.
            await advance(1_000);

            expect(getView().connectionState).toBe("restored");
        } finally {
            online.mockRestore();
        }
    });

    it("cancels interrupted reads when the Review session is disposed", async () => {
        const { coordinator } = await mount();

        const operation = vi.fn()
            .mockRejectedValueOnce(unavailable());

        const result = coordinator.runReviewRead(operation);

        const rejection = expect(result).rejects.toMatchObject({
            name: "AbortError",
        });

        await advance(0);

        coordinator.dispose();

        await rejection;

        await advance(CONNECTION_RETRY_DELAY_MS * 2);

        expect(operation).toHaveBeenCalledTimes(1);
    });
});


it("blocks Review if initial decision recovery encounters a definitive failure", async () => {
    mocks.fetchJson
        .mockRejectedValueOnce(unavailable())
        .mockRejectedValueOnce(
            new ApiError(
                "Invalid decision request",
                422,
                false,
            ),
        );

    let view = createInitialPersistenceView();

    const coordinator =
        createReviewDecisionCoordinator(
            DOCUMENT_ID,
            next => { view = next; },
        );

    disposers.push(coordinator.dispose);

    await coordinator.load();

    expect(view.connectionState).toBe("interrupted");
    expect(view.hasLoadedPersistedDecisions).toBe(false);
    expect(view.decisionLoadError).toBe(false);

    await advance(CONNECTION_RETRY_DELAY_MS);

    expect(view.connectionState).not.toBe("restored");
    expect(view.hasLoadedPersistedDecisions).toBe(false);
    expect(view.decisionLoadError).toBe(true);
    expect(coordinator.canInteract()).toBe(false);

    await advance(CONNECTION_RETRY_DELAY_MS * 2);

    expect(mocks.fetchJson).toHaveBeenCalledTimes(2);
});


it("does not replay pending decisions after a concurrent read confirms document expiry", async () => {
    const { coordinator, getView } = await mount();

    const activeRead = deferred<string>();
    const recovery = deferred<unknown>();

    const result = coordinator.runReviewRead(
        () => activeRead.promise,
    );

    const rejectedRead = expect(result).rejects.toMatchObject({
        status: 410,
    });

    await advance(0);

    coordinator.setPageStatuses({
        1: "deleted",
    });

    window.dispatchEvent(new Event("offline"));

    mocks.fetchJson.mockReturnValueOnce(
        recovery.promise,
    );

    window.dispatchEvent(new Event("online"));

    await advance(0);

    expect(getView().connectionState).toBe("interrupted");

    activeRead.reject(
        new ApiError("Document link expired", 410, false),
    );

    await advance(0);
    await rejectedRead;

    expect(getView().terminalError).toBe(
        "resume-link-expired",
    );

    // Simulate the already outstanding decision GET
    // returning after the definitive expiry response.
    recovery.resolve(persisted(4));

    await advance(0);

    expect(putRequests()).toHaveLength(0);
    expect(getView().connectionState).not.toBe("restored");
    expect(coordinator.canInteract()).toBe(false);

    await advance(CONNECTION_RETRY_DELAY_MS * 2);

    expect(mocks.fetchJson).toHaveBeenCalledTimes(2);
});
