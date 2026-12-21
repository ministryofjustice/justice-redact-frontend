export class ApiError extends Error {
    constructor(
        message: string,
        public readonly status: number | null,
        public readonly retryable: boolean,
        public readonly code: string | null = null,
    ) {
        super(message);
        this.name = "ApiError";
    }
}

function isJsonContentType(contentType: string): boolean {
    const normalisedContentType = contentType.toLowerCase();

    return (
        normalisedContentType.includes("application/json") ||
        normalisedContentType.includes("+json")
    );
}

function isRetryableStatus(status: number): boolean {
    return [408, 429, 502, 503, 504].includes(status);
}

type ApiErrorDetail = {
    message: string | null;
    code: string | null;
};

function getErrorDetail(body: unknown): ApiErrorDetail {
    const fallback: ApiErrorDetail = {
        message: null,
        code: null,
    };

    if (
        typeof body !== "object" ||
        body === null ||
        !("detail" in body)
    ) {
        return fallback;
    }

    const detail = body.detail;

    // Preserve the existing string-detail API contract.
    if (typeof detail === "string") {
        return {
            message: detail,
            code: null,
        };
    }

    if (
        typeof detail !== "object" ||
        detail === null
    ) {
        return fallback;
    }

    return {
        message:
            "message" in detail &&
            typeof detail.message === "string"
                ? detail.message
                : null,

        code:
            "code" in detail &&
            typeof detail.code === "string"
                ? detail.code
                : null,
    };
}

async function readErrorBody(
    response: Response,
): Promise<unknown> {
    const contentType =
        response.headers.get("content-type") ?? "";

    try {
        if (isJsonContentType(contentType)) {
            return await response.json();
        }

        return await response.text();
    } catch {
        return null;
    }
}

export type FetchJsonInit = RequestInit & {
    redirectOnUnauthorized?: boolean;
};

/**
 * Shared HTTP transport for JSON and binary Review assets.
 *
 * Retains the existing credentials, authentication redirects,
 * cancellation and retryability behaviour.
 */
export async function fetchResponse(
    input: RequestInfo | URL,
    init?: FetchJsonInit,
): Promise<Response> {
    const {
        redirectOnUnauthorized = true,
        ...requestInit
    } = init ?? {};

    const headers = new Headers(requestInit.headers);

    if (!headers.has("Accept")) {
        headers.set("Accept", "application/json");
    }

    let response: Response;

    try {
        response = await fetch(input, {
            ...requestInit,
            credentials: requestInit.credentials ?? "include",
            headers,
        });
    } catch (error) {
        if (
            error instanceof DOMException &&
            error.name === "AbortError"
        ) {
            throw error;
        }

        throw new ApiError(
            "The service is temporarily unavailable.",
            null,
            true,
        );
    }

    if (
        response.status === 401 &&
        redirectOnUnauthorized &&
        typeof window !== "undefined"
    ) {
        window.location.replace("/");
    }

    if (!response.ok) {
        const body = await readErrorBody(response);
        const detail = getErrorDetail(body);

        throw new ApiError(
            detail.message ??
                `The request failed with status ${response.status}.`,
            response.status,
            isRetryableStatus(response.status),
            detail.code,
        );
    }

    return response;
}

export async function fetchJson<T>(
    input: RequestInfo | URL,
    init?: FetchJsonInit,
): Promise<T> {
    const response = await fetchResponse(
        input,
        init,
    );

    const contentType =
        response.headers.get("content-type") ?? "";

    if (!isJsonContentType(contentType)) {
        throw new ApiError(
            "The service returned an unexpected response.",
            response.status,
            true,
        );
    }

    try {
        return await response.json() as T;
    } catch {
        throw new ApiError(
            "The service returned an invalid JSON response.",
            response.status,
            true,
        );
    }
}
