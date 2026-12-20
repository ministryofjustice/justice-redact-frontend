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
    const onToggle = vi.fn();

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
                onToggle={onToggle}
                onAddArea={vi.fn()}
            />
        </ReviewImageAssetsContext.Provider>,
    );

    const imageElement =
        result.container.querySelector("img")!;

    const wholeButton = screen.getByRole(
        "button",
        { name: "Redact whole image" },
    ) as HTMLButtonElement;

    return {
        imageElement,
        wholeButton,
        reportRendered,
        reportFailure,
        onToggle,
    };
}

describe("Verified Review image rendering", () => {
    it("uses only the verified source and waits for the image to load", () => {
        const {
            imageElement,
            wholeButton,
            reportRendered,
            onToggle,
        } = renderVerifiedImage();

        expect(imageElement.getAttribute("src"))
            .toBe(verifiedSource);

        expect(wholeButton.disabled).toBe(true);

        fireEvent.click(wholeButton);

        expect(onToggle).not.toHaveBeenCalled();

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

        expect(wholeButton.disabled).toBe(false);

        fireEvent.click(wholeButton);

        expect(onToggle).toHaveBeenCalledWith(
            1,
            "image-1",
        );
    });

    it("reports a browser rendering failure", () => {
        const {
            imageElement,
            wholeButton,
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

        expect(wholeButton.disabled).toBe(true);
    });

    it("rejects an image load without valid pixel dimensions", () => {
        const {
            imageElement,
            wholeButton,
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

        expect(wholeButton.disabled).toBe(true);
    });
});
