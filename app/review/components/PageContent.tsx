import { hasExactReviewTextSpans } from "../reviewTextSpans";
import type { ReactNode } from "react";
import {
    resolveReviewLayout,
    type ResolvedReviewLayoutNode,
} from "../resolveReviewLayout";
import { buildTableRenderRows } from "../reviewTableTopology";
import {
    associateSemanticTableImages,
} from "../reviewTableImagePlacement";
import { getSoftTextLineBreakOffsets } from "../textLineBreaks";
import ImageRedactionFrame from "./ImageRedactionFrame";
import {
    buildAccessibleReviewText,
    getBoldRangesFromTextSpans,
    getExactLineRanges,
    renderStyledTextSegments,
    renderTextSegments,
} from "../textRendering";
import type {
    ImageAreaRect,
    ManualImageAreaDecision,
    ManualDecision,
    ManualTableCellDecision,
    ManualTextDecision,
    PageContentBlock,
    ReviewFinding,
    ReviewImage,
    ReviewLayoutTextRole,
    ReviewPageData,
    ReviewTable,
    ReviewTableRow,
} from "../types";

function meaningfulHorizontalBounds(
    item: ReviewPageData["textItems"][number],
) {
    const original = item.bbox;

    if (
        !original ||
        !Number.isFinite(original.x0) ||
        !Number.isFinite(original.x1) ||
        original.x1 <= original.x0
    ) {
        return null;
    }

    if (!hasExactReviewTextSpans(item.text, item.textSpans)) {
        return original;
    }

    const spans = item.textSpans.filter(
        span => span.text.trim() !== "",
    );

    if (spans.length === 0) {
        return original;
    }

    let x0 = Infinity;
    let x1 = -Infinity;

    for (const span of spans) {
        const bound = span.bbox;

        if (
            bound === null ||
            !Number.isFinite(bound.x0) ||
            !Number.isFinite(bound.x1) ||
            bound.x1 <= bound.x0 ||
            bound.x0 < original.x0 - 0.1 ||
            bound.x1 > original.x1 + 0.1
        ) {
            return original;
        }

        x0 = Math.min(x0, bound.x0);
        x1 = Math.max(x1, bound.x1);
    }

    return { x0, x1 };
}

/**
 * Recognise combined label/value fields already grouped
 * into a canonical row by the extraction layer.
 */
function isCombinedField(
    node: ResolvedReviewLayoutNode,
): boolean {
    if (
        node.kind !== "text" ||
        (node.role !== "paragraph" && node.role !== "label")
    ) {
        return false;
    }

    const item = node.item;

    if (!hasExactReviewTextSpans(item.text, item.textSpans)) {
        return false;
    }

    const spans = item.textSpans.filter(
        span => span.text.trim() !== "",
    );

    if (spans.length === 0 || !spans[0].isBold) {
        return false;
    }

    const valueIndex = spans.findIndex(span => !span.isBold);

    // A canonical label without a value remains valid.
    if (valueIndex === -1) {
        return node.role === "label";
    }

    if (valueIndex === 0) {
        return false;
    }

    return (
        spans.slice(valueIndex).every(span => !span.isBold) &&
        item.text.slice(
            spans[valueIndex - 1].end,
            spans[valueIndex].start,
        ).includes("\n")
    );
}

type PageContentProps = {
    page: ReviewPageData;
    findings: ReviewFinding[];
    manualSelections: ManualDecision[];
    documentManualSelections?: ManualDecision[];
    isPreviewMode: boolean;
    isRedactMode?: boolean;
    isReadOnly?: boolean;
    onToggleImageRedaction: (pageNumber: number, imageId: string) => void;
    onAddImageArea?: (
        pageNumber: number,
        imageId: string,
        rect: ImageAreaRect,
    ) => string | void;
    onRemoveImageArea?: (
        pageNumber: number,
        imageId: string,
        areaId: string,
    ) => void;
};

type ImageBounds = NonNullable<ReviewImage["bbox"]>;

type TableRowImageAssociations = {
    imagesByRow: Map<ReviewTableRow, ReviewImage[]>;
    assignedImages: Set<ReviewImage>;
};

function isValidImageBounds(
    bounds: ReviewImage["bbox"],
): bounds is ImageBounds {
    return (
        bounds !== null &&
        Number.isFinite(bounds.x0) &&
        Number.isFinite(bounds.y0) &&
        Number.isFinite(bounds.x1) &&
        Number.isFinite(bounds.y1) &&
        bounds.x1 > bounds.x0 &&
        bounds.y1 > bounds.y0
    );
}

function getTableRowBounds(
    row: ReviewTableRow,
): ImageBounds | null {
    const boxes = row.cells
        .map(cell => cell.bbox)
        .filter(isValidImageBounds);

    if (boxes.length === 0) {
        return null;
    }

    return {
        x0: Math.min(...boxes.map(box => box.x0)),
        y0: Math.min(...boxes.map(box => box.y0)),
        x1: Math.max(...boxes.map(box => box.x1)),
        y1: Math.max(...boxes.map(box => box.y1)),
    };
}

function associateImagesWithTableRows(
    images: ReviewImage[],
    tables: ReviewTable[],
): TableRowImageAssociations {
    const imagesByRow = new Map<
        ReviewTableRow,
        ReviewImage[]
    >();

    const assignedImages = new Set<ReviewImage>();

    const candidates = tables.flatMap(table =>
        table.rows.flatMap(row => {
            const bounds = getTableRowBounds(row);

            return bounds ? [{ row, bounds }] : [];
        }),
    );

    // Preserve extraction order within each row.
    for (const image of images) {
        const imageBox = image.bbox;

        if (!isValidImageBounds(imageBox)) {
            continue;
        }

        let bestRow: ReviewTableRow | null = null;
        let bestOverlap = -1;
        let bestHorizontalGap = Number.POSITIVE_INFINITY;
        let bestCentreDistance = Number.POSITIVE_INFINITY;

        for (const { row, bounds } of candidates) {
            const overlap = Math.max(
                0,
                Math.min(bounds.y1, imageBox.y1) -
                Math.max(bounds.y0, imageBox.y0),
            );

            const smallerHeight = Math.min(
                bounds.y1 - bounds.y0,
                imageBox.y1 - imageBox.y0,
            );

            // Retain the existing vertical-overlap threshold.
            if (overlap / smallerHeight < 0.5) {
                continue;
            }

            const horizontalGap = Math.max(
                0,
                bounds.x0 - imageBox.x1,
                imageBox.x0 - bounds.x1,
            );

            const centreDistance = Math.abs(
                (bounds.y0 + bounds.y1) / 2 -
                (imageBox.y0 + imageBox.y1) / 2,
            );

            // Prefer the strongest vertical overlap.
            // Resolve ties by horizontal proximity, then
            // vertical centre proximity, then source order.
            const isBetterMatch = (
                overlap > bestOverlap ||
                (
                    overlap === bestOverlap &&
                    horizontalGap < bestHorizontalGap
                ) ||
                (
                    overlap === bestOverlap &&
                    horizontalGap === bestHorizontalGap &&
                    centreDistance < bestCentreDistance
                )
            );

            if (isBetterMatch) {
                bestRow = row;
                bestOverlap = overlap;
                bestHorizontalGap = horizontalGap;
                bestCentreDistance = centreDistance;
            }
        }

        if (bestRow !== null) {
            const rowImages = imagesByRow.get(bestRow) ?? [];

            rowImages.push(image);

            imagesByRow.set(bestRow, rowImages);
            assignedImages.add(image);
        }
    }

    return {
        imagesByRow,
        assignedImages,
    };
}

function flattenSemanticBlocks(
    nodes: ResolvedReviewLayoutNode[],
): PageContentBlock[] {
    const blocks: PageContentBlock[] = [];

    for (const node of nodes) {
        switch (node.kind) {
            case "group":
                blocks.push(...flattenSemanticBlocks(node.children));
                break;
            case "text":
                blocks.push({
                    kind: "text",
                    item: node.item,
                    y: node.item.bbox?.y0 ?? Number.POSITIVE_INFINITY,
                });
                break;
            case "table":
                blocks.push({
                    kind: "table",
                    table: node.table,
                    y: node.table.bbox?.y0 ?? Number.POSITIVE_INFINITY,
                });
                break;
            case "image":
                blocks.push({
                    kind: "image",
                    image: node.image,
                    y: node.image.bbox?.y0 ?? Number.POSITIVE_INFINITY,
                });
                break;
        }
    }

    // The y field is retained for compatibility with the
    // existing flat block type. Do not sort semantic blocks.
    return blocks;
}

type TextualManualDecision =
    | ManualTextDecision
    | ManualTableCellDecision;

function getOrderedPageManualSelections(
    page: ReviewPageData,
    pageContentBlocks: PageContentBlock[],
    manualSelections: ManualDecision[]
): TextualManualDecision[] {
    const pageSelections = manualSelections.filter(
        (
            selection
        ): selection is TextualManualDecision =>
            selection.pageNumber === page.pageNumber &&
            (selection.kind !== "image" && selection.kind !== "image_area")
    );

    const orderedSelections: TextualManualDecision[] = [];

    pageContentBlocks.forEach((block) => {
        if (block.kind === "text") {
            orderedSelections.push(
                ...pageSelections
                    .filter(
                        (
                            selection
                        ): selection is ManualTextDecision =>
                            selection.kind === "text" &&
                            selection.itemId ===
                            block.item.itemId
                    )
                    .sort(
                        (left, right) =>
                            left.start - right.start ||
                            left.end - right.end
                    )
            );

            return;
        }

        if (block.kind !== "table") {
            return;
        }

        buildTableRenderRows(block.table).forEach(({ slots }) => {
            slots.forEach(slot => {
                if (slot.kind !== "cell") {
                    return;
                }

                const cell = slot.cell;
                orderedSelections.push(
                    ...pageSelections
                        .filter(
                            (
                                selection
                            ): selection is ManualTableCellDecision =>
                                selection.kind ===
                                "table_cell" &&
                                selection.tableId ===
                                block.table.tableId &&
                                selection.cellId ===
                                cell.cellId
                        )
                        .sort(
                            (left, right) =>
                                left.start -
                                right.start ||
                                left.end -
                                right.end
                        )
                );
            });
        });
    });

    return orderedSelections;
}

function getRedactionAnnouncementFlags(
    selection: TextualManualDecision,
    orderedPageSelections: TextualManualDecision[],
    documentManualSelections: ManualDecision[]
) {
    if (!selection.redactionGroupId) {
        return {
            announceStart: true,
            announceEnd: true,
        };
    }

    const groupId = selection.redactionGroupId;

    const groupSelectionsOnPage =
        orderedPageSelections.filter(
            (candidate) =>
                candidate.redactionGroupId === groupId
        );

    const firstSelectionOnPage =
        groupSelectionsOnPage[0];

    const lastSelectionOnPage =
        groupSelectionsOnPage[
        groupSelectionsOnPage.length - 1
        ];

    const hasEarlierPageSelection =
        documentManualSelections.some(
            (candidate) =>
                (candidate.kind !== "image" && candidate.kind !== "image_area") &&
                candidate.redactionGroupId === groupId &&
                candidate.pageNumber <
                selection.pageNumber
        );

    const hasLaterPageSelection =
        documentManualSelections.some(
            (candidate) =>
                (candidate.kind !== "image" && candidate.kind !== "image_area") &&
                candidate.redactionGroupId === groupId &&
                candidate.pageNumber >
                selection.pageNumber
        );

    return {
        announceStart:
            selection.id === firstSelectionOnPage?.id &&
            !hasEarlierPageSelection,
        announceEnd:
            selection.id === lastSelectionOnPage?.id &&
            !hasLaterPageSelection,
    };
}

export default function PageContent({
    page,
    findings,
    manualSelections,
    documentManualSelections = manualSelections,
    isPreviewMode,
    isRedactMode = true,
    isReadOnly = false,
    onToggleImageRedaction,
    onAddImageArea,
    onRemoveImageArea,
}: PageContentProps) {
    const textFindings = findings.filter(
        (finding) => finding.pageNumber === page.pageNumber && finding.kind === "text" && !!finding.itemId
    );

    const tableFindings = findings.filter(
        (finding) => finding.pageNumber === page.pageNumber && finding.kind === "table_cell" && !!finding.cellId
    );

    const semanticNodes = page.layout == null
        ? null
        : resolveReviewLayout(page);

    const {
        imagesByRow,
        assignedImages,
    } = semanticNodes === null
            ? associateImagesWithTableRows(
                page.images ?? [],
                page.tables ?? [],
            )
            : {
                imagesByRow: new Map<ReviewTableRow, ReviewImage[]>(),
                assignedImages: new Set<ReviewImage>(),
            };

    const semanticImagePlacement = semanticNodes !== null
        ? associateSemanticTableImages(
            semanticNodes,
            page.tables,
        )
        : null;

    const pageContentBlocks: PageContentBlock[] =
        semanticNodes !== null
            ? flattenSemanticBlocks(semanticNodes)
            : [
                ...page.textItems.map((item) => ({
                    kind: "text" as const,
                    y: item.bbox?.y0 ?? Number.POSITIVE_INFINITY,
                    item,
                })),
                ...(page.tables ?? []).map((table) => ({
                    kind: "table" as const,
                    y: table.bbox?.y0 ?? Number.POSITIVE_INFINITY,
                    table,
                })),
                ...(page.images ?? [])
                    .filter((image) => !assignedImages.has(image))
                    .map((image) => ({
                        kind: "image" as const,
                        y: image.bbox?.y0 ?? Number.POSITIVE_INFINITY,
                        image,
                    })),
            ].sort((a, b) => a.y - b.y);

    const orderedPageManualSelections =
        getOrderedPageManualSelections(
            page,
            pageContentBlocks,
            manualSelections
        );

    function renderEmbeddedImage(image: ReviewImage) {
        return (
            <ImageRedactionFrame
                key={image.imageId}
                image={image}
                pageNumber={page.pageNumber}
                imageNumber={image.imageNumber}
                isPreviewMode={isPreviewMode}
                isRedactMode={isRedactMode && !isReadOnly}
                isManuallyRedacted={manualSelections.some(
                    selection =>
                        selection.kind === "image" &&
                        selection.pageNumber === page.pageNumber &&
                        selection.imageId === image.imageId
                )}
                areas={manualSelections.filter(
                    (selection): selection is ManualImageAreaDecision =>
                        selection.kind === "image_area" &&
                        selection.pageNumber === page.pageNumber &&
                        selection.imageId === image.imageId
                )}
                showButton={!isReadOnly}
                onToggle={onToggleImageRedaction}
                onAddArea={onAddImageArea}
                onRemoveArea={onRemoveImageArea}
            />
        );
    }

    function renderBlock(
        block: PageContentBlock,
        blockIndex: number | string,
        textRole: ReviewLayoutTextRole = "paragraph",
        headingLevel: number = 1,
    ): ReactNode {
        if (block.kind === "text") {
            const item = block.item;

            const suggestionsForItem = textFindings.filter(
                (finding) =>
                    finding.itemId === item.itemId &&
                    typeof finding.entityStart === "number" &&
                    typeof finding.entityEnd === "number"
            );

            const manualForItem = manualSelections
                .filter(
                    (selection): selection is ManualTextDecision =>
                        selection.kind === "text" &&
                        selection.pageNumber === page.pageNumber &&
                        selection.itemId === item.itemId
                )
                .map((selection) => {
                    const {
                        announceStart,
                        announceEnd,
                    } = getRedactionAnnouncementFlags(
                        selection,
                        orderedPageManualSelections,
                        documentManualSelections
                    );

                    return {
                        id: selection.id,
                        start: selection.start,
                        end: selection.end,
                        redactionGroupId:
                            selection.redactionGroupId,
                        announceStart,
                        announceEnd,
                    };
                });

            const headingTags = [
                "h2", "h3", "h4", "h5", "h6",
            ] as const;

            const TextTag = textRole === "heading"
                ? headingTags[headingLevel - 1] ?? "h6"
                : "p";

            const textClassName = textRole === "heading"
                ? headingLevel === 1
                    ? "govuk-heading-m"
                    : "govuk-heading-s"
                : textRole === "label"
                    ? "govuk-body govuk-!-font-weight-bold"
                    : textRole === "caption"
                        ? "govuk-body-s"
                        : "govuk-body";

            const sourceText = item.text;

            const softLineBreakOffsets =
                getSoftTextLineBreakOffsets(item);
            const pdfBoldRanges = getBoldRangesFromTextSpans(
                sourceText,
                hasExactReviewTextSpans(sourceText, item.textSpans)
                    ? item.textSpans
                    : undefined,
            );
            const fallbackBoldRanges = getExactLineRanges(sourceText, "Case Note");
            const boldRanges = [...pdfBoldRanges, ...fallbackBoldRanges];

            const accessibleText = buildAccessibleReviewText(
                sourceText,
                suggestionsForItem,
                manualForItem,
                isPreviewMode
            );

            return (
                <div
                    key={`text-${item.itemId}-${blockIndex}`}
                    className="jr-review-block redactable"
                    data-page-number={page.pageNumber}
                    data-item-id={item.itemId}
                >
                    <TextTag className={textClassName}>
                        <span
                            className="govuk-visually-hidden"
                            data-selection-offset-ignore
                            aria-live="polite"
                        >
                            {accessibleText}
                        </span>

                        <span aria-hidden="true">
                            {hasExactReviewTextSpans(sourceText, item.textSpans)
                                ? renderStyledTextSegments(
                                    item.textSpans,
                                    suggestionsForItem,
                                    manualForItem,
                                    isPreviewMode,
                                    softLineBreakOffsets
                                )
                                : renderTextSegments(
                                    sourceText,
                                    suggestionsForItem,
                                    manualForItem,
                                    isPreviewMode,
                                    boldRanges
                                )}
                        </span>
                    </TextTag>
                </div>
            );
        }

        if (block.kind === "table") {
            const table = block.table;

            const hasImageColumn = table.rows.some(
                row => imagesByRow.has(row),
            );

            return (
                <div
                    key={`table-${table.tableId}-${blockIndex}`}
                    className="jr-review-table-wrapper"
                >
                    <table className="govuk-table govuk-table--small-text-until-tablet">
                        <tbody className="govuk-table__body">
                            {buildTableRenderRows(table).map(({ row, slots }) => {
                                const rowImages = imagesByRow.get(row) ?? [];

                                return (
                                    <tr
                                        key={`${table.tableId}-${row.rowIndex}`}
                                        className="govuk-table__row"
                                    >
                                        {hasImageColumn && (
                                            <td className="govuk-table__cell jr-review-table-images">
                                                {rowImages.map(rowImage => (
                                                    <ImageRedactionFrame
                                                        key={rowImage.imageId}
                                                        image={rowImage}
                                                        pageNumber={page.pageNumber}
                                                        imageNumber={rowImage.imageNumber}
                                                        isPreviewMode={isPreviewMode}
                                                        isRedactMode={isRedactMode && !isReadOnly}
                                                        isManuallyRedacted={manualSelections.some(
                                                            selection =>
                                                                selection.kind === "image" &&
                                                                selection.pageNumber === page.pageNumber &&
                                                                selection.imageId === rowImage.imageId,
                                                        )}
                                                        areas={manualSelections.filter(
                                                            (selection): selection is ManualImageAreaDecision =>
                                                                selection.kind === "image_area" &&
                                                                selection.pageNumber === page.pageNumber &&
                                                                selection.imageId === rowImage.imageId,
                                                        )}
                                                        showButton={!isReadOnly}
                                                        onToggle={onToggleImageRedaction}
                                                        onAddArea={onAddImageArea}
                                                        onRemoveArea={onRemoveImageArea}
                                                    />
                                                ))}
                                            </td>
                                        )}

                                        {slots.map(slot => {
                                            if (slot.kind === "gap") {
                                                return (
                                                    <td
                                                        key={`gap-${slot.colIndex}`}
                                                        className="govuk-table__cell"
                                                    />
                                                );
                                            }

                                            const cell = slot.cell;
                                            const cellImages =
                                                semanticImagePlacement
                                                    ?.imagesByCell.get(cell) ?? [];

                                            const suggestionsForCell = tableFindings.filter(
                                                (finding) =>
                                                    finding.tableId === table.tableId &&
                                                    finding.cellId === cell.cellId &&
                                                    typeof finding.entityStart === "number" &&
                                                    typeof finding.entityEnd === "number"
                                            );

                                            const manualForCell = manualSelections
                                                .filter(
                                                    (
                                                        selection
                                                    ): selection is ManualTableCellDecision =>
                                                        selection.kind === "table_cell" &&
                                                        selection.pageNumber === page.pageNumber &&
                                                        selection.tableId === table.tableId &&
                                                        selection.cellId === cell.cellId
                                                )
                                                .map((selection) => {
                                                    const {
                                                        announceStart,
                                                        announceEnd,
                                                    } = getRedactionAnnouncementFlags(
                                                        selection,
                                                        orderedPageManualSelections,
                                                        documentManualSelections
                                                    );

                                                    return {
                                                        id: selection.id,
                                                        start: selection.start,
                                                        end: selection.end,
                                                        redactionGroupId:
                                                            selection.redactionGroupId,
                                                        announceStart,
                                                        announceEnd,
                                                    };
                                                });

                                            const isManuallyRedacted = manualForCell.length > 0;
                                            const hasSuggestion = suggestionsForCell.length > 0;
                                            const sourceText = cell.text;
                                            const boldRanges: Array<{ start: number; end: number }> = [];

                                            const accessibleText = buildAccessibleReviewText(
                                                sourceText,
                                                suggestionsForCell,
                                                manualForCell,
                                                isPreviewMode
                                            );

                                            const cellClassName = [
                                                semanticNodes === null && cell.isNumeric
                                                    ? "govuk-table__cell govuk-table__cell--numeric"
                                                    : "govuk-table__cell",
                                                "redactable",
                                                cellImages.length > 0
                                                    ? "jr-review-table-images"
                                                    : "",
                                                hasSuggestion ? "jr-table-cell--has-suggestion" : "",
                                                isManuallyRedacted ? "jr-table-cell--manual-redaction" : "",
                                            ]
                                                .join(" ")
                                                .trim();

                                            const headerClassName = cellClassName.replace(
                                                "govuk-table__cell",
                                                "govuk-table__header"
                                            );

                                            const content = (
                                                <span className="jr-table-cell-text" style={{ whiteSpace: "pre-line" }}>
                                                    <span
                                                        className="govuk-visually-hidden"
                                                        data-selection-offset-ignore
                                                        aria-live="polite"
                                                    >
                                                        {accessibleText}
                                                    </span>

                                                    <span aria-hidden="true">
                                                        {hasExactReviewTextSpans(sourceText, cell.textSpans)
                                                            ? renderStyledTextSegments(
                                                                cell.textSpans,
                                                                suggestionsForCell,
                                                                manualForCell,
                                                                isPreviewMode
                                                            )
                                                            : renderTextSegments(
                                                                sourceText,
                                                                suggestionsForCell,
                                                                manualForCell,
                                                                isPreviewMode,
                                                                boldRanges
                                                            )}
                                                    </span>
                                                </span>
                                            );

                                            if (
                                                cell.isHeader &&
                                                cellImages.length === 0
                                            ) {
                                                return (
                                                    <th
                                                        key={cell.cellId}
                                                        rowSpan={cell.rowSpan ?? 1}
                                                        colSpan={cell.colSpan ?? 1}
                                                        scope={(cell.colSpan ?? 1) === 1 ? "col" : undefined}
                                                        className={headerClassName}
                                                        data-page-number={page.pageNumber}
                                                        data-table-id={table.tableId}
                                                        data-cell-id={cell.cellId}
                                                    >
                                                        {content}
                                                    </th>
                                                );
                                            }

                                            return (
                                                <td
                                                    key={cell.cellId}
                                                    rowSpan={cell.rowSpan ?? 1}
                                                    colSpan={cell.colSpan ?? 1}
                                                    className={cellClassName}
                                                    data-page-number={page.pageNumber}
                                                    data-table-id={table.tableId}
                                                    data-cell-id={cell.cellId}
                                                >
                                                    {content}
                                                    {cellImages.length > 0 && (
                                                        <div
                                                            className="jr-review-table-cell-images"
                                                            data-selection-offset-ignore
                                                        >
                                                            {cellImages.map(renderEmbeddedImage)}
                                                        </div>
                                                    )}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            );
        }

        const image = block.image;
        const manualForImage = manualSelections.some(
            (selection) =>
                selection.kind === "image" && selection.pageNumber === page.pageNumber && selection.imageId === image.imageId
        );

        return (
            <div
                key={`image-${image.imageId}-${blockIndex}`}
                className="jr-review-image-wrapper govuk-!-margin-top-6"
            >
                <ImageRedactionFrame
                    image={image}
                    pageNumber={page.pageNumber}
                    imageNumber={image.imageNumber}
                    isPreviewMode={isPreviewMode}
                    isRedactMode={isRedactMode && !isReadOnly}
                    isManuallyRedacted={manualForImage}
                    areas={manualSelections.filter(
                        (selection): selection is ManualImageAreaDecision =>
                            selection.kind === "image_area" &&
                            selection.pageNumber === page.pageNumber &&
                            selection.imageId === image.imageId
                    )}
                    showButton={!isReadOnly}
                    onToggle={onToggleImageRedaction}
                    onAddArea={onAddImageArea}
                    onRemoveArea={onRemoveImageArea}
                />
            </div>
        );
    }

    const pageContentRight = page.textItems.reduce(
        (right, item) => Math.max(
            right,
            meaningfulHorizontalBounds(item)?.x1 ?? 0,
        ),
        0,
    );

    function renderSemanticNode(
        node: ResolvedReviewLayoutNode,
        key: string,
    ): ReactNode {
        switch (node.kind) {
            case "text":
                return renderBlock(
                    { kind: "text", item: node.item, y: 0 },
                    key,
                    node.role,
                    node.headingLevel,
                );

            case "table":
                return renderBlock(
                    { kind: "table", table: node.table, y: 0 },
                    key,
                );

            case "image":
                if (
                    semanticImagePlacement
                        ?.assignedImageIds.has(node.image.imageId)
                ) {
                    // Already rendered in its verified cell.
                    return null;
                }

                return renderBlock(
                    { kind: "image", image: node.image, y: 0 },
                    key,
                );

            case "group": {
                const children = node.children.map(
                    (child, index) =>
                        renderSemanticNode(child, `${key}-${index}`),
                );

                if (
                    node.role === "row" ||
                    node.role === "columns"
                ) {
                    const minimumColumnWidth =
                        node.role === "columns"
                            ? "16rem"
                            : "8rem";

                    const combinedFieldRow =
                        node.role === "row" &&
                        node.children.length >= 2 &&
                        node.children.every(isCombinedField);

                    type HorizontalBounds = {
                        x0: number;
                        x1: number;
                    };

                    function horizontalBounds(
                        child: ResolvedReviewLayoutNode,
                    ): HorizontalBounds | null {
                        if (child.kind === "text") {
                            const bounds = combinedFieldRow
                                ? meaningfulHorizontalBounds(child.item)
                                : child.item.bbox;

                            if (
                                !bounds ||
                                !Number.isFinite(bounds.x0) ||
                                !Number.isFinite(bounds.x1) ||
                                bounds.x1 <= bounds.x0
                            ) {
                                return null;
                            }

                            return {
                                x0: bounds.x0,
                                x1: bounds.x1,
                            };
                        }

                        if (child.kind !== "group") {
                            return null;
                        }

                        const bounds = child.children.map(
                            horizontalBounds,
                        );

                        if (
                            !bounds.every(
                                (value): value is HorizontalBounds =>
                                    value !== null,
                            )
                        ) {
                            return null;
                        }

                        return {
                            x0: Math.min(
                                ...bounds.map(value => value.x0),
                            ),
                            x1: Math.max(
                                ...bounds.map(value => value.x1),
                            ),
                        };
                    }

                    const bounds = node.children.map(
                        horizontalBounds,
                    );

                    let weights = node.children.map(() => 1);
                    let structuredFieldRow = false;

                    if (
                        bounds.every(
                            (value): value is HorizontalBounds =>
                                value !== null,
                        ) &&
                        bounds.every(
                            (value, index) =>
                                index === 0 ||
                                value.x0 >= bounds[index - 1].x1,
                        )
                    ) {
                        const widths = bounds.map(
                            (value, index) =>
                                index + 1 < bounds.length
                                    ? bounds[index + 1].x0 - value.x0
                                    : (
                                        combinedFieldRow
                                            ? Math.max(
                                                pageContentRight,
                                                value.x1,
                                            )
                                            : value.x1
                                    ) - value.x0,
                        );

                        const minimumWidth = Math.min(...widths);

                        if (minimumWidth > 0) {
                            // Approximate the original relative
                            // widths without allowing a narrow
                            // source field to dominate the UI.
                            structuredFieldRow = combinedFieldRow;

                            weights = widths.map(
                                width => combinedFieldRow
                                    ? width / minimumWidth
                                    : Math.min(
                                        3,
                                        width / minimumWidth,
                                    ),
                            );
                        }
                    }

                    return (
                        <div
                            key={key}
                            className={
                                structuredFieldRow
                                    ? "jr-review-horizontal-layout jr-review-field-row"
                                    : "jr-review-horizontal-layout"
                            }
                            data-layout-role={node.role}
                            style={{
                                display: "flex",
                                flexWrap: "wrap",
                                alignItems: "flex-start",
                                gap: "1rem",
                                borderBottom: structuredFieldRow
                                    ? "1px solid #b1b4b6"
                                    : undefined,
                                marginBottom: structuredFieldRow
                                    ? "1rem"
                                    : undefined,
                                width: "100%",
                                minWidth: 0,
                            }}
                        >
                            {children.map((child, index) => (
                                <div
                                    key={`${key}-track-${index}`}
                                    className="jr-review-horizontal-track"
                                    style={{
                                        flex: `${weights[index]} 1 0px`,
                                        minWidth:
                                            `min(100%, ${minimumColumnWidth})`,
                                        maxWidth: "100%",
                                        overflowWrap: "anywhere",
                                    }}
                                >
                                    {child}
                                </div>
                            ))}
                        </div>
                    );
                }

                if (node.role === "field_group") {
                    return (
                        <dl
                            key={key}
                            className="jr-review-field-group govuk-!-margin-bottom-4"
                        >
                            <dt>{children[0]}</dt>
                            <dd style={{ marginInlineStart: 0 }}>
                                {children[1]}
                            </dd>
                        </dl>
                    );
                }

                if (node.role === "list") {
                    const ListTag = node.listStyle === "ordered"
                        ? "ol"
                        : "ul";

                    return (
                        <ListTag
                            key={key}
                            role="list"
                            className="govuk-list"
                            style={{ listStyle: "none", paddingInlineStart: 0 }}
                        >
                            {children}
                        </ListTag>
                    );
                }

                if (node.role === "list_item") {
                    return <li key={key}>{children}</li>;
                }

                return (
                    <div
                        key={key}
                        className={`jr-review-layout-${node.role}`}
                    >
                        {children}
                    </div>
                );
            }
        }
    }

    return (
        <div className="jr-review-page__content">
            {semanticNodes !== null
                ? semanticNodes.map(
                    (node, index) =>
                        renderSemanticNode(node, `layout-${index}`),
                )
                : pageContentBlocks.map(
                    (block, index) => renderBlock(block, index),
                )}
        </div>
    );
}
