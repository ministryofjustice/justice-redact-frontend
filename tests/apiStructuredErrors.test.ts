import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import {
    ApiError,
    fetchJson,
    fetchResponse,
} from "../app/lib/api";

import {
    isReviewContentIntegrityError,
    REVIEW_CONTENT_INCOMPLETE,
} from "../app/lib/documentFailures";


function mockJsonResponse(
    body: unknown,
    status: number,
) {
    const response = new Response(
        JSON.stringify(body),
        {
            status,
            headers: {
                "Content-Type": "application/json",
            },
        },
    );

    vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(response),
    );
}


afterEach(() => {
    vi.unstubAllGlobals();
});


describe("structured API failures", () => {
    it("preserves the backend integrity failure code", async () => {
        mockJsonResponse(
            {
                detail: {
                    code: REVIEW_CONTENT_INCOMPLETE,
                    message: "Review content is incomplete or invalid",
                },
            },
            409,
        );

        await expect(
            fetchJson("/review/pages"),
        ).rejects.toMatchObject({
            name: "ApiError",
            status: 409,
            retryable: false,
            code: REVIEW_CONTENT_INCOMPLETE,
            message: "Review content is incomplete or invalid",
        });
    });

    it("retains compatibility with existing string error details", async () => {
        mockJsonResponse(
            {
                detail: "Document not found",
            },
            404,
        );

        await expect(
            fetchJson("/documents/example"),
        ).rejects.toMatchObject({
            status: 404,
            retryable: false,
            code: null,
            message: "Document not found",
        });
    });

    it("retains service-unavailable retryability", async () => {
        mockJsonResponse(
            {
                detail: "Review data is temporarily unavailable",
            },
            503,
        );

        await expect(
            fetchJson("/review/search"),
        ).rejects.toMatchObject({
            status: 503,
            retryable: true,
            code: null,
        });
    });

    it("provides a safe message for structured errors without a message", async () => {
        mockJsonResponse(
            {
                detail: {
                    code: REVIEW_CONTENT_INCOMPLETE,
                },
            },
            409,
        );

        await expect(
            fetchJson("/review/pages"),
        ).rejects.toMatchObject({
            status: 409,
            code: REVIEW_CONTENT_INCOMPLETE,
            message: "The request failed with status 409.",
        });
    });

    it("does not classify unrelated conflicts as content integrity errors", () => {
        const error = new ApiError(
            "Example conflict",
            409,
            false,
            "UNRELATED_CONFLICT",
        );

        expect(
            isReviewContentIntegrityError(error),
        ).toBe(false);
    });

    it("does not reinterpret a transient response as confirmed missing content", () => {
        const error = new ApiError(
            "Temporarily unavailable",
            503,
            true,
            REVIEW_CONTENT_INCOMPLETE,
        );

        expect(
            isReviewContentIntegrityError(error),
        ).toBe(false);
    });

    it("exposes structured failures for binary image requests", async () => {
        mockJsonResponse(
            {
                detail: {
                    code: REVIEW_CONTENT_INCOMPLETE,
                    message: "Review content is incomplete or invalid",
                },
            },
            409,
        );

        await expect(
            fetchResponse(
                "/documents/example/images/image-1.png",
                {
                    headers: {
                        Accept: "image/png",
                    },
                },
            ),
        ).rejects.toMatchObject({
            status: 409,
            retryable: false,
            code: REVIEW_CONTENT_INCOMPLETE,
        });
    });

    it("retains credentials and the requested binary content type", async () => {
        const response = new Response(
            new Uint8Array([1, 2, 3]),
            {
                status: 200,
                headers: {
                    "Content-Type": "image/png",
                },
            },
        );

        const fetchMock = vi.fn()
            .mockResolvedValue(response);

        vi.stubGlobal("fetch", fetchMock);

        const result = await fetchResponse(
            "/documents/example/images/image-1.png",
            {
                headers: {
                    Accept: "image/png",
                },
                cache: "no-store",
            },
        );

        expect(result).toBe(response);

        const init = fetchMock.mock.calls[0][1];

        expect(init.credentials).toBe("include");
        expect(init.cache).toBe("no-store");

        expect(
            init.headers.get("Accept"),
        ).toBe("image/png");
    });
});
