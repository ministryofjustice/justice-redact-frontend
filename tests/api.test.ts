// @vitest-environment node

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
    fetchJson,
} from "../app/lib/api";

const locationReplace = vi.fn();

const localStorage = {
    getItem: vi.fn(),
    setItem: vi.fn(),
    removeItem: vi.fn(),
};

function mockResponse(
    status: number,
    body: unknown,
) {
    const fetchMock = vi.fn().mockResolvedValue(
        new Response(
            JSON.stringify(body),
            {
                status,
                headers: {
                    "Content-Type": "application/json",
                },
            },
        ),
    );

    vi.stubGlobal("fetch", fetchMock);

    return fetchMock;
}

function expectNoReturnPathStorage() {
    expect(localStorage.getItem).not.toHaveBeenCalled();
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(localStorage.removeItem).not.toHaveBeenCalled();
}

beforeEach(() => {
    vi.clearAllMocks();

    vi.stubGlobal("window", {
        location: {
            pathname: "/review",
            search: "?documentId=document-123",
            replace: locationReplace,
        },
        localStorage,
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("fetchJson authentication handling", () => {
    it.each([
        ["/upload", ""],
        ["/document-warning", "?documentId=document-123"],
        ["/subject-details", "?documentId=document-123"],
        ["/processing", "?documentId=document-123"],
        ["/review", "?documentId=document-123"],
        [
            "/applying-redactions",
            "?documentId=document-123&runId=run-123",
        ],
        [
            "/export",
            "?documentId=document-123&runId=run-123",
        ],
    ])(
        "redirects an unauthorized request from %s without preserving the previous destination",
        async (pathname, search) => {
            vi.stubGlobal("window", {
                location: {
                    pathname,
                    search,
                    replace: locationReplace,
                },
                localStorage,
            });

            mockResponse(401, {
                detail: "Authentication required",
            });

            await expect(
                fetchJson(
                    "http://localhost:8000/api/test",
                ),
            ).rejects.toMatchObject({
                name: "ApiError",
                status: 401,
                retryable: false,
            });

            expect(
                locationReplace,
            ).toHaveBeenCalledExactlyOnceWith("/");

            expectNoReturnPathStorage();
        },
    );

    it("does not navigate when unauthorized redirects are disabled", async () => {
        mockResponse(401, {
            detail: "Authentication required",
        });

        await expect(
            fetchJson(
                "http://localhost:8000/auth/me",
                {
                    redirectOnUnauthorized: false,
                },
            ),
        ).rejects.toBeInstanceOf(ApiError);

        expect(locationReplace).not.toHaveBeenCalled();

        expectNoReturnPathStorage();
    });

    it.each([
        [403, "Document access denied"],
        [404, "Document not found"],
        [410, "Document link expired"],
        [503, "Service unavailable"],
    ])(
        "preserves HTTP %s error handling without redirecting to authentication",
        async (status, detail) => {
            mockResponse(status, { detail });

            await expect(
                fetchJson(
                    "http://localhost:8000/documents/document-123/workflow",
                ),
            ).rejects.toMatchObject({
                name: "ApiError",
                status,
                message: detail,
            });

            expect(locationReplace).not.toHaveBeenCalled();

            expectNoReturnPathStorage();
        },
    );

    it("preserves successful authenticated requests and session cookies", async () => {
        const user = {
            userId: "user-123",
            email: "vetter@justice.gov.uk",
        };

        const fetchMock = mockResponse(200, user);

        await expect(
            fetchJson(
                "http://localhost:8000/auth/me",
            ),
        ).resolves.toEqual(user);

        expect(fetchMock).toHaveBeenCalledWith(
            "http://localhost:8000/auth/me",
            expect.objectContaining({
                credentials: "include",
            }),
        );

        expect(locationReplace).not.toHaveBeenCalled();

        expectNoReturnPathStorage();
    });

    it("handles unauthorized responses without browser navigation in server-side execution", async () => {
        vi.stubGlobal("window", undefined);

        mockResponse(401, {
            detail: "Authentication required",
        });

        await expect(
            fetchJson(
                "http://localhost:8000/api/test",
            ),
        ).rejects.toMatchObject({
            status: 401,
        });

        expect(locationReplace).not.toHaveBeenCalled();

        expectNoReturnPathStorage();
    });
});
