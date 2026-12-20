// @vitest-environment jsdom

import {
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";

import {
    afterEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import ImageRedactionFrame from
    "../app/review/components/ImageRedactionFrame";

import {
    ReviewImageAssetsContext,
} from "../app/review/reviewImageAssetsContext";

import {
    reviewImageAssetKey,
} from "../app/review/reviewImageAssets";

import type {
    ReviewImage,
} from "../app/review/types";

afterEach(cleanup);

const image: ReviewImage = {
    imageId: "image-1",
    imageRecordId: null,
    imageUrl: "/documents/document-123/images/image-1.png",
    alt: "Review image",
    bbox: {
        x0: 0,
        y0: 0,
        x1: 300,
        y1: 150,
    },
};

const verifiedSource = "blob:verified-image-1";

function renderVerifiedImage() {
    const reportRendered = vi.fn();
    const reportFailure = vi.fn();
    const onAdd = vi.fn();

    const result = render(
        <ReviewImageAssetsContext.Provider
            value={{
                sources: new Map([
                    [
                        reviewImageAssetKey(1, image.imageId),
                        verifiedSource,
                    ],
                ]),
                reportRendered,
                reportFailure,
            }}
        >
            <ImageRedactionFrame
                image={image}
                pageNumber={1}
                imageNumber={1}
                isPreviewMode={false}
                isRedactMode
                isManuallyRedacted={false}
                onToggle={vi.fn()}
                onAddArea={onAdd}
            />
        </ReviewImageAssetsContext.Provider>,
    );

    const imageElement =
        result.container.querySelector("img")!;

    const surface = screen.getByRole("button", {
        name: /draw a redaction area/i,
    });

    Object.defineProperty(surface, "getBoundingClientRect", {
        configurable: true,
        value: () => new DOMRect(0, 0, 400, 200),
    });

    return {
        imageElement,
        surface,
        reportRendered,
        reportFailure,
        onAdd,
    };
}

describe("Verified Review image rendering", () => {
    it("uses only the verified source and waits for the image to load", () => {
        const {
            imageElement,
            surface,
            reportRendered,
            onAdd,
        } = renderVerifiedImage();

        expect(imageElement.getAttribute("src"))
            .toBe(verifiedSource);

        expect(
            surface.getAttribute("aria-disabled"),
        ).toBe("true");

        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, { key: "ArrowDown" });
        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).not.toHaveBeenCalled();

        Object.defineProperties(imageElement, {
            naturalWidth: {
                configurable: true,
                value: 600,
            },
            naturalHeight: {
                configurable: true,
                value: 300,
            },
        });

        fireEvent.load(imageElement);

        expect(reportRendered).toHaveBeenCalledWith(
            1,
            "image-1",
            verifiedSource,
        );

        expect(
            surface.getAttribute("aria-disabled"),
        ).toBe("false");

        fireEvent.keyDown(surface, { key: "Enter" });
        fireEvent.keyDown(surface, { key: "ArrowRight" });
        fireEvent.keyDown(surface, { key: "ArrowDown" });
        fireEvent.keyDown(surface, { key: "Enter" });

        expect(onAdd).toHaveBeenCalledTimes(1);

        expect(onAdd).toHaveBeenCalledWith(
            1,
            "image-1",
            {
                x0: 0.5,
                y0: 0.5,
                x1: 0.6,
                y1: 0.7,
            },
        );
    });

    it("reports a browser rendering failure", () => {
        const {
            imageElement,
            surface,
            reportFailure,
            reportRendered,
        } = renderVerifiedImage();

        fireEvent.error(imageElement);

        expect(reportFailure).toHaveBeenCalledWith(
            1,
            "image-1",
            verifiedSource,
        );

        expect(reportRendered).not.toHaveBeenCalled();

        expect(
            surface.getAttribute("aria-disabled"),
        ).toBe("true");
    });

    it("rejects an image load without valid pixel dimensions", () => {
        const {
            imageElement,
            surface,
            reportFailure,
            reportRendered,
        } = renderVerifiedImage();

        Object.defineProperties(imageElement, {
            naturalWidth: {
                configurable: true,
                value: 0,
            },
            naturalHeight: {
                configurable: true,
                value: 0,
            },
        });

        fireEvent.load(imageElement);

        expect(reportFailure).toHaveBeenCalledWith(
            1,
            "image-1",
            verifiedSource,
        );

        expect(reportRendered).not.toHaveBeenCalled();

        expect(
            surface.getAttribute("aria-disabled"),
        ).toBe("true");
    });
});
