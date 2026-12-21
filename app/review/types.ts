export type ReviewBBox = { x0: number; y0: number; x1: number; y1: number };

export type ReviewTextItem = {
    itemId: string;
    text: string;
    renderText: string;
    bbox: ReviewBBox | null;
    style?: {
        is_bold?: boolean;
        font_names?: string[];
        font_size?: number | null;
    };
    textSpans?: ReviewTextSpan[];
};

export type ReviewTextSpan = {
    text: string;
    start: number;
    end: number;
    bbox: ReviewBBox | null;
    fontName: string | null;
    fontSize: number | null;
    isBold: boolean;
};

export type ReviewTableCell = {
    cellId: string;
    tableId: string;
    rowIndex: number;
    colIndex: number;
    text: string;
    renderText: string;
    bbox: ReviewBBox | null;
    isHeader: boolean;
    isNumeric: boolean;
    textSpans?: ReviewTextSpan[];
};

export type ReviewTableRow = { rowIndex: number; cells: ReviewTableCell[] };

export type ReviewTable = {
    tableId: string;
    bbox: ReviewBBox | null;
    rows: ReviewTableRow[];
};

export type ReviewImage = {
    imageId: string;
    imageNumber?: number;
    imageRecordId: string | null;
    imageUrl: string | null;
    previewSha256?: string;
    alt: string | null;
    bbox: ReviewBBox | null;
};

export type ReviewPageData = {
    pageNumber: number;
    pageId?: string;
    textItems: ReviewTextItem[];
    tables: ReviewTable[];
    images: ReviewImage[];
};

export type ReviewFinding = {
    id: string;
    kind: "text" | "table_cell" | "image";
    pageNumber: number;
    itemId: string | null;
    tableId: string | null;
    cellId: string | null;
    imageId: string | null;
    imageRecordId: string | null;
    entityType: string;
    entityText: string;
    entityStart: number | null;
    entityEnd: number | null;
    entityScore: number;
    context: string;
    decision: string;
    sectionLabel: string | null;
};

export type ReviewProcessingAssets = {
    layout: "job" | "claim";
    jobId: string;
    claimId?: string;
    reviewIntegrityVersion?: number;
    reviewManifestSha256?: string;
};

export type ReviewResponse = {
    documentId: string;
    filename: string;
    status: string;
    processingAssets?: ReviewProcessingAssets | null;
    pages: ReviewPageData[];
    findings: ReviewFinding[];
    subjectDetails: {
        subjectName: string;
        subjectPrisonNumber: string;
        otherPhrases: string[];
    };
    summary: {
        totalPages: number;
        totalTextItems?: number;
        totalFindings: number;
    };
};

export type PageContentBlock =
    | { kind: "text"; y: number; item: ReviewTextItem }
    | { kind: "table"; y: number; table: ReviewTable }
    | { kind: "image"; y: number; image: ReviewImage };

export type ManualTextDecision = {
    id: string;
    documentId: string;
    kind: "text";
    pageNumber: number;
    itemId: string;
    start: number;
    end: number;
    text: string;
    redactionGroupId?: string;
};

export type ManualTableCellDecision = {
    id: string;
    documentId: string;
    kind: "table_cell";
    pageNumber: number;
    tableId: string;
    cellId: string;
    start: number;
    end: number;
    text: string;
    redactionGroupId?: string;
};

export type ManualImageDecision = {
    id: string;
    documentId: string;
    kind: "image";
    pageNumber: number;
    imageId: string;
};

export type ImageAreaRect = {
    drawnWidth?: number;
    drawnHeight?: number;
    x0: number;
    y0: number;
    x1: number;
    y1: number;
};

/**
 * Highest allocated area number per page/image combination.
 * Keys use the format `${pageNumber}:${imageId}`.
 */
export type ImageAreaCounters = Record<string, number>;

export type ManualImageAreaDecision = {
    id: string;
    documentId: string;
    kind: "image_area";
    pageNumber: number;
    imageId: string;
    areaId: string;
    areaNumber: number;
    rect: ImageAreaRect;
};

export type PersistedTextRedactionDecision = {
    kind: "text";
    pageNumber: number;
    itemId: string;
    start: number;
    end: number;
    text: string;
    action: "redact";
    source: "manual";
    redactionGroupId?: string;
};

export type PersistedTableRedactionDecision = {
    kind: "table_cell";
    pageNumber: number;
    tableId: string;
    cellId: string;
    start: number;
    end: number;
    text: string;
    action: "redact";
    source: "manual";
    redactionGroupId?: string;
};

export type PersistedImageRedactionDecision = {
    kind: "image";
    pageNumber: number;
    imageId: string;
    action: "redact";
    source: "manual";
};

export type PersistedImageAreaRedactionDecision = {
    kind: "image_area";
    pageNumber: number;
    imageId: string;
    areaId: string;
    areaNumber?: number;
    rect: ImageAreaRect;
    action: "redact";
    source: "manual";
};

export type PersistedPageDecision = {
    kind: "page";
    pageNumber: number;
    action: "exempt" | "delete";
    source: "manual";
};

export type PersistedRedactionDecision =
    | PersistedTextRedactionDecision
    | PersistedTableRedactionDecision
    | PersistedImageRedactionDecision
    | PersistedImageAreaRedactionDecision
    | PersistedPageDecision;

export type RedactionDecisionSet = {
    documentId: string;
    revision: number;
    decisions: PersistedRedactionDecision[];
    imageAreaCounters?: ImageAreaCounters;
    updatedAt: string | null;
};

export type ManualDecision =
    | ManualTextDecision
    | ManualTableCellDecision
    | ManualImageDecision
    | ManualImageAreaDecision;

export type RenderRange = {
    start: number;
    end: number;
    className: string;
    key: string;
    manualId?: string;
    redactionGroupId?: string;
};

export type ManualSpan = {
    pageNumber: number;
    itemId: string;
    start: number;
    end: number;
};

export type PageStatus = "deleted" | "exempted";

export type ReviewMode = "select" | "redact" | "preview";
