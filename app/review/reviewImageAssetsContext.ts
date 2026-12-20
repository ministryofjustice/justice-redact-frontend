import { createContext } from "react";

import type {
    VerifiedImageSources,
} from "./reviewImageAssets";

export type ReviewImageAssetsContextValue = {
    sources: VerifiedImageSources;

    reportRendered: (
        pageNumber: number,
        imageId: string,
        source: string,
    ) => void;

    reportFailure: (
        pageNumber: number,
        imageId: string,
        source: string,
    ) => void;
};

export const ReviewImageAssetsContext =
    createContext<ReviewImageAssetsContextValue | null>(
        null,
    );
