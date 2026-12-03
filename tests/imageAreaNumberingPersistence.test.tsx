// @vitest-environment jsdom

import {
    act,
    cleanup,
    renderHook,
} from "@testing-library/react";

import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    useReviewDecisionPersistence,
} from "../features/documents/review/useReviewDecisionPersistence";

import type {
    NewImageArea,
} from "../app/review/imageAreaNumbering";

const mocks = vi.hoisted(() => ({
    fetchJson: vi.fn(),
}));

vi.mock("../app/lib/api", () => ({
    fetchJson: mocks.fetchJson,
    ApiError: class extends Error {
        status = 500;
    },
}));

const DOCUMENT_ID = "document-1";
const KEY = "1:image-1";

function area(areaId: string): NewImageArea {
    return {
        documentId: DOCUMENT_ID,
        pageNumber: 1,
        imageId: "image-1",
        areaId,
        rect: {
            x0: 0.1,
            y0: 0.2,
            x1: 0.5,
            y1: 0.6,
        },
    };
}

function savedArea(areaId: string, areaNumber: number) {
    return {
        kind: "image_area",
        pageNumber: 1,
        imageId: "image-1",
        areaId,
        areaNumber,
        rect: area(areaId).rect,
        action: "redact",
        source: "manual",
    };
}

function loadResponse(
    decisions: ReturnType<typeof savedArea>[],
    counters?: Record<string, number>,
) {
    return {
        documentId: DOCUMENT_ID,
        revision: 4,
        decisions,
        ...(counters ? { imageAreaCounters: counters } : {}),
        updatedAt: null,
    };
}

function saveResponse(revision = 5) {
    return {
        documentId: DOCUMENT_ID,
        status: "saved",
        revision,
    };
}

function lastSavedRequest() {
    const putCalls = mocks.fetchJson.mock.calls.filter(
        call => call[1]?.method === "PUT",
    );

    expect(putCalls.length).toBeGreaterThan(0);

    const options = putCalls[putCalls.length - 1][1];

    return JSON.parse(String(options.body));
}

async function mountPersistence() {
    const hook = renderHook(() =>
        useReviewDecisionPersistence(DOCUMENT_ID, true),
    );

    // Flush the initial GET and the resulting React updates.
    await act(async () => {
        await Promise.resolve();
    });

    expect(
        hook.result.current.hasLoadedPersistedDecisions,
    ).toBe(true);

    return hook;
}

beforeEach(() => {
    vi.useFakeTimers();
    mocks.fetchJson.mockReset();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

describe("Image area numbering persistence", () => {
    it("autosaves a counter even when an area is created and removed before autosave", async () => {
        mocks.fetchJson
            .mockResolvedValueOnce(loadResponse([]))
            .mockResolvedValueOnce(saveResponse());

        const { result } = await mountPersistence();

        act(() => {
            result.current.addImageAreaDecision(area("area-1"));
            result.current.setManualSelections([]);
        });

        expect(result.current.manualSelections).toEqual([]);

        await act(async () => {
            await vi.advanceTimersByTimeAsync(500);
        });

        expect(lastSavedRequest()).toEqual({
            documentId: DOCUMENT_ID,
            decisions: [],
            imageAreaCounters: { [KEY]: 1 },
            expectedRevision: 4,
        });
    });

    it("restores an empty image counter and allocates the next number", async () => {
        mocks.fetchJson
            .mockResolvedValueOnce(
                loadResponse([], { [KEY]: 7 }),
            )
            .mockResolvedValueOnce(saveResponse());

        const { result } = await mountPersistence();

        act(() => {
            result.current.addImageAreaDecision(area("area-8"));
        });

        expect(result.current.manualSelections).toEqual([
            expect.objectContaining({
                areaId: "area-8",
                areaNumber: 8,
            }),
        ]);

        await act(async () => {
            await vi.advanceTimersByTimeAsync(500);
        });

        expect(lastSavedRequest()).toEqual({
            documentId: DOCUMENT_ID,
            decisions: [savedArea("area-8", 8)],
            imageAreaCounters: { [KEY]: 8 },
            expectedRevision: 4,
        });
    });

    it("saves current numbering with the exact save-before-Apply revision", async () => {
        mocks.fetchJson
            .mockResolvedValueOnce(
                loadResponse(
                    [savedArea("area-5", 5)],
                    { [KEY]: 7 },
                ),
            )
            .mockResolvedValueOnce(saveResponse(5));

        const { result } = await mountPersistence();

        act(() => {
            result.current.addImageAreaDecision(area("area-8"));

            result.current.setManualSelections(previous =>
                previous.filter(decision =>
                    decision.kind !== "image_area" ||
                    decision.areaId !== "area-5",
                ),
            );
        });

        let revision: number | undefined;

        await act(async () => {
            revision = await result.current.saveBeforeApply(
                result.current.manualSelections,
                result.current.pageStatuses,
            );
        });

        expect(revision).toBe(5);

        expect(lastSavedRequest()).toEqual({
            documentId: DOCUMENT_ID,
            decisions: [savedArea("area-8", 8)],
            imageAreaCounters: { [KEY]: 8 },
            expectedRevision: 4,
        });

        // The scheduled autosave must not issue a redundant
        // write after the same state has been explicitly saved.
        await act(async () => {
            await vi.advanceTimersByTimeAsync(500);
        });

        expect(mocks.fetchJson).toHaveBeenCalledTimes(2);
    });

    it("allocates unique numbers for multiple creations in one React batch", async () => {
        mocks.fetchJson.mockResolvedValueOnce(
            loadResponse([], { [KEY]: 5 }),
        );

        const { result } = await mountPersistence();

        act(() => {
            result.current.addImageAreaDecision(area("area-6"));
            result.current.addImageAreaDecision(area("area-7"));
            result.current.addImageAreaDecision(area("area-8"));
        });

        expect(result.current.manualSelections).toEqual([
            expect.objectContaining({ areaNumber: 6 }),
            expect.objectContaining({ areaNumber: 7 }),
            expect.objectContaining({ areaNumber: 8 }),
        ]);
    });

    it("retains counters when page exemption clears active redactions", async () => {
        mocks.fetchJson
            .mockResolvedValueOnce(
                loadResponse(
                    [savedArea("area-5", 5)],
                    { [KEY]: 7 },
                ),
            )
            .mockResolvedValueOnce(saveResponse());

        const { result } = await mountPersistence();

        act(() => {
            result.current.setManualSelections([]);
            result.current.setPageStatuses({ 1: "exempted" });
        });

        await act(async () => {
            await vi.advanceTimersByTimeAsync(500);
        });

        expect(lastSavedRequest()).toEqual({
            documentId: DOCUMENT_ID,
            decisions: [{
                kind: "page",
                pageNumber: 1,
                action: "exempt",
                source: "manual",
            }],
            imageAreaCounters: { [KEY]: 7 },
            expectedRevision: 4,
        });
    });
});
