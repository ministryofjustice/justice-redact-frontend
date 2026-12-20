"use client";

import { useRedactionRemoveMenuPosition } from "@/features/documents/review/useRedactionRemoveMenuPosition";
import {
  Suspense,
  useMemo,
  useCallback,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { useSearchParams } from "next/navigation";
import { useReviewData } from "./useReviewData";
import { useReviewPages } from "./useReviewPages";
import { useReviewImageAssets } from "./useReviewImageAssets";
import { ReviewImageAssetsContext } from "./reviewImageAssetsContext";
import type { ReviewRead } from "./reviewRead";
import {
  isReviewContentIntegrityError,
} from "../lib/documentFailures";
import { useReviewDecisionPersistence } from "../../features/documents/review/useReviewDecisionPersistence";
import { useApplyRedactions } from "../../features/documents/review/useApplyRedactions";
import { useReviewFindWorkflows } from "../../features/documents/review/useReviewFindWorkflows";
import { useRedactionInteractions } from "../../features/documents/review/useRedactionInteractions";
import {
  addManualTableSelections,
  addManualTextSelections,
} from "../../features/documents/review/manualRedactionOperations";
import {
  addPartialFindRedactions,
  applyFindRedactionReplacements,
  prepareFindRedactionReplacements,
} from "../../features/documents/review/findRedactionOperations";
import { usePageTitle } from "../components/PageTitle";
import EndOfDocumentActions from "./components/EndOfDocumentActions";
import PageContent from "./components/PageContent";
import ReviewControlsHeader from "./components/ReviewControlsHeader";
import ReviewPageHeader from "./components/ReviewPageHeader";
import ReviewPagination from "./components/ReviewPagination";
import ReviewStatusMessages from "./components/ReviewStatusMessages";
import QuickHelpModal from "./components/QuickHelpModal";
import ConnectionStatusModal from "./components/ConnectionStatusModal";
import { resolveSelectedTextRanges } from "./textSelectionRanges";
import HighlightKey from "./components/HighlightKey";
import ApplyRedactionsFailureAlert from "./components/ApplyRedactionsFailureAlert";
import {
  getClosestElementWithAttribute,
  getTextOffsetWithinItem,
} from "./selectionUtils";
import type {
  ManualSpan,
  ReviewPageData,
  ReviewTableCell,
  ReviewMode,
} from "./types";
import { buildSelectedTableCellRanges } from "./tableSelectionRanges";
import FindAndRedactModal from "./components/FindAndRedactModal";
import FindAndPartiallyRedactModal from "./components/FindAndPartiallyRedactModal";
import FindAndDiscloseModal from "./components/FindAndDiscloseModal";
import ServiceErrorPage from "../components/ServiceErrorPage";
import { useWorkflowGuard } from "../lib/useWorkflowGuard";
import BetaBanner from "../components/BetaBanner";
import {
  type FindInDocumentResult,
} from "./findInDocument";
import { discloseManualRedactions } from "./discloseManualRedactions";
import type { FindInManualRedactionResult } from "./findInManualRedactions";

const PAGES_PER_BATCH = 50;

function ReviewContent() {
  const searchParams = useSearchParams();
  const documentId = searchParams.get("documentId");
  const returnToEnd = searchParams.get("returnTo") === "end";

  const {
    isChecking: isCheckingWorkflow,
    workflow,
    errorVariant: workflowErrorVariant,
  } = useWorkflowGuard("review", documentId);

  if (isCheckingWorkflow) {
    return null;
  }

  if (workflowErrorVariant) {
    return (
      <ServiceErrorPage
        variant={workflowErrorVariant}
        documentId={documentId}
      />
    );
  }

  return (
    <ReviewDocument
      key={`${documentId ?? "missing-document-id"}-${returnToEnd ? "end" : "default"}`}
      documentId={documentId}
      returnToEnd={returnToEnd}
      resumeExpiresAt={workflow?.resumeExpiresAt ?? null}
    />
  );
}

function ReviewDocument({
  documentId,
  returnToEnd,
  resumeExpiresAt,
}: {
  documentId: string | null;
  returnToEnd: boolean;
  resumeExpiresAt: string | null;
}) {
  const [selectedRangeStartOverride, setSelectedRangeStart] =
    useState<number | null>(null);

  const hasScrolledToEndRef = useRef(false);

  const {
    runReviewRead,
    manualSelections,
    setManualSelections: persistManualSelections,
    addImageAreaDecision,
    pageStatuses,
    setPageStatuses: persistPageStatuses,
    pageActionAnnouncement,
    hasLoadedPersistedDecisions,
    decisionLoadError,
    decisionSaveError,
    hasDecisionConflict,
    clearDecisionSaveError,
    saveBeforeApply,
    connectionState,
    hasUnconfirmedDecisions,
    isReviewInteractionLocked: isConnectionInteractionLocked,
    terminalError,
    dismissConnectionRestored,
    releaseApplyReservation,
    canInteract: canPersistInteraction,
    isConnectionBlocked: isPersistenceConnectionBlocked,
  } = useReviewDecisionPersistence(
    documentId,
    Boolean(documentId),
  );

  const [
    hasReviewIntegrityFailure,
    setHasReviewIntegrityFailure,
  ] = useState(false);

  const contentReadyRef = useRef(false);
  const integrityFailureRef = useRef(false);

  const markReviewIntegrityFailure = useCallback(() => {
    integrityFailureRef.current = true;
    contentReadyRef.current = false;

    setHasReviewIntegrityFailure(true);
  }, []);

  const runValidatedReviewRead: ReviewRead = useCallback(
    <T,>(operation: () => Promise<T>): Promise<T> =>
      runReviewRead(async () => {
        try {
          return await operation();
        } catch (cause) {
          if (isReviewContentIntegrityError(cause)) {
            markReviewIntegrityFailure();
          }

          throw cause;
        }
      }),
    [
      runReviewRead,
      markReviewIntegrityFailure,
    ],
  );

  const { data, isLoading, error } = useReviewData(
    documentId,
    true,
    runValidatedReviewRead,
  );

  const isReturnToEndReady =
    !returnToEnd || Boolean(data);

  const initialRangeStart =
    returnToEnd && data
      ? Math.floor(
        Math.max(0, data.summary.totalPages - 1) /
        PAGES_PER_BATCH
      ) * PAGES_PER_BATCH
      : 0;

  const selectedRangeStart =
    selectedRangeStartOverride ?? initialRangeStart;

  const requestedPageStart =
    selectedRangeStart + 1;

  const requestedPageEnd =
    data && data.summary.totalPages > 0
      ? Math.min(
        data.summary.totalPages,
        selectedRangeStart + PAGES_PER_BATCH
      )
      : null;

  const {
    pages: visiblePages,
    isLoading: isPagesLoading,
    error: pagesError,
  } = useReviewPages(
    documentId,
    requestedPageStart,
    requestedPageEnd,
    Boolean(data) && isReturnToEndReady,
    runValidatedReviewRead,
  );

  const imageBatch = useReviewImageAssets({
    documentId,
    batchKey: `${requestedPageStart}:${requestedPageEnd}`,
    pages: visiblePages,
    enabled: Boolean(
      documentId &&
      data &&
      requestedPageEnd !== null &&
      !isLoading &&
      !error &&
      !isPagesLoading &&
      !pagesError &&
      !hasReviewIntegrityFailure &&
      !terminalError &&
      !decisionLoadError &&
      visiblePages.length ===
      requestedPageEnd - requestedPageStart + 1
    ),
    renderingEnabled:
      hasLoadedPersistedDecisions ||
      isConnectionInteractionLocked,
    runReviewRead: runValidatedReviewRead,
    onIntegrityFailure: markReviewIntegrityFailure,
  });

  const hasReadyReviewContent = (
    Boolean(data) &&
    imageBatch.isReady &&
    !hasReviewIntegrityFailure
  );

  const isReviewInteractionLocked = (
    isConnectionInteractionLocked ||
    !hasReadyReviewContent
  );

  useLayoutEffect(() => {
    contentReadyRef.current =
      hasReadyReviewContent &&
      !integrityFailureRef.current;

    return () => {
      contentReadyRef.current = false;
    };
  }, [
    hasReadyReviewContent,
    requestedPageStart,
    requestedPageEnd,
  ]);

  const canInteract = useCallback(() => (
    contentReadyRef.current &&
    !integrityFailureRef.current &&
    canPersistInteraction()
  ), [canPersistInteraction]);

  const isConnectionBlocked = useCallback(() => (
    !contentReadyRef.current ||
    integrityFailureRef.current ||
    isPersistenceConnectionBlocked()
  ), [isPersistenceConnectionBlocked]);

  const setManualSelections = useCallback(
    (
      action: Parameters<typeof persistManualSelections>[0],
    ) => {
      if (canInteract()) {
        persistManualSelections(action);
      }
    },
    [canInteract, persistManualSelections],
  );

  const setPageStatuses = useCallback(
    (
      action: Parameters<typeof persistPageStatuses>[0],
    ) => {
      if (canInteract()) {
        persistPageStatuses(action);
      }
    },
    [canInteract, persistPageStatuses],
  );

  function handleSelectRangeStart(start: number) {
    if (
      !canInteract() ||
      start === selectedRangeStart
    ) {
      return;
    }

    // Close the interaction gate before requesting
    // the next batch.
    contentReadyRef.current = false;
    setSelectedRangeStart(start);
  }

  const [reviewMode, setReviewMode] = useState<ReviewMode>("redact");
  const {
    isApplyingRedactions,
    applyRedactionsError,
    showApplyRedactionsFailure,
    showNoChangesValidation,
    validationFocusRequest,
    handleApplyRedactions,
  } = useApplyRedactions({
    documentId,
    documentData: data,
    manualSelections,
    pageStatuses,
    hasDecisionConflict,
    clearDecisionSaveError,
    saveBeforeApply,
    isConnectionBlocked,
    releaseApplyReservation,
  });

  const [isQuickHelpOpen, setIsQuickHelpOpen] = useState(false);
  const {
    cancelFindWorkflows,
    isFindAndRedactOpen,
    setIsFindAndRedactOpen,
    isFindAndPartiallyRedactOpen,
    setIsFindAndPartiallyRedactOpen,
    isFindAndDiscloseOpen,
    setIsFindAndDiscloseOpen,
    hasFindAndRedactError,
    setHasFindAndRedactError,
    hasFindAndPartiallyRedactError,
    setHasFindAndPartiallyRedactError,
    hasFindAndDiscloseError,
    setHasFindAndDiscloseError,
    searchPages,
    isSearchLoading,
    searchError,
    openFindAndRedact,
    openFindAndPartiallyRedact,
    openFindAndDisclose,
  } = useReviewFindWorkflows(
    documentId,
    canInteract,
    runValidatedReviewRead,
  );

  useEffect(() => {
    if (
      isReviewInteractionLocked ||
      hasReviewIntegrityFailure
    ) {
      cancelFindWorkflows();
      window.getSelection()?.removeAllRanges();
    }
  }, [
    isReviewInteractionLocked,
    hasReviewIntegrityFailure,
    cancelFindWorkflows,
  ]);

  function handleDismissConnectionRestored() {
    cancelFindWorkflows();
    setIsQuickHelpOpen(false);

    dismissConnectionRestored();

    window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) {
        document
          .getElementById("review-document-heading")
          ?.focus({ preventScroll: true });
      }
    });
  }

  const displayedConnectionState =
    connectionState === "restored" &&
      (
        isLoading ||
        isPagesLoading ||
        imageBatch.isLoading ||
        isSearchLoading ||
        (!data && !error)
      )
      ? "interrupted"
      : connectionState;

  usePageTitle(
    "Make redactions",
    Boolean(
      hasReviewIntegrityFailure ||
      showApplyRedactionsFailure ||
      showNoChangesValidation ||
      connectionState === "interrupted" ||
      error ||
      pagesError ||
      imageBatch.error ||
      searchError ||
      decisionSaveError ||
      applyRedactionsError ||
      hasFindAndRedactError ||
      hasFindAndPartiallyRedactError ||
      hasFindAndDiscloseError
    ),
  );

  const isPreviewMode = reviewMode === "preview";
  const isRedactMode = reviewMode === "redact";

  const {
    redactionRemoveMenu,
    redactionRemoveMenuRef,
    setManualRedactionHover,
    removeManualSelection,
    closeRedactionRemoveMenu,
    handleRedactionMouseOver,
    handleRedactionMouseOut,
    handleRedactionClick,
    redactionClickGuard,
  } = useRedactionInteractions({
    isRedactMode:
      isRedactMode && !isReviewInteractionLocked,
    setManualSelections,
  });

  useRedactionRemoveMenuPosition(
    redactionRemoveMenuRef,
    redactionRemoveMenu,
  );

  const pageRanges = useMemo(() => {
    const totalPages = data?.summary.totalPages ?? 0;
    const count = Math.ceil(totalPages / PAGES_PER_BATCH);

    return Array.from({ length: count }, (_, index) => {
      const start = index * PAGES_PER_BATCH;
      const end = Math.min(totalPages - 1, start + PAGES_PER_BATCH - 1);

      return { start, end };
    });
  }, [data]);

  const isLastBatch = useMemo(() => {
    if (!data) return false;

    return selectedRangeStart + PAGES_PER_BATCH >= data.summary.totalPages;
  }, [data, selectedRangeStart]);

  useEffect(() => {
    if (
      !returnToEnd ||
      !isReturnToEndReady ||
      hasScrolledToEndRef.current ||
      !data ||
      !hasLoadedPersistedDecisions ||
      isPagesLoading ||
      pagesError ||
      !hasReadyReviewContent ||
      !isLastBatch ||
      visiblePages[visiblePages.length - 1]?.pageNumber !==
      data.summary.totalPages
    ) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      const endOfDocument =
        document.querySelector<HTMLElement>(".end-of-page");

      if (!endOfDocument) {
        return;
      }

      endOfDocument.scrollIntoView({
        behavior: "instant",
        block: "end",
      });

      hasScrolledToEndRef.current = true;
    });

    return () => window.cancelAnimationFrame(frame);
  }, [
    returnToEnd,
    isReturnToEndReady,
    data,
    hasLoadedPersistedDecisions,
    isPagesLoading,
    pagesError,
    hasReadyReviewContent,
    isLastBatch,
    visiblePages,
  ]);

  function manualSelectionsForCurrentDocument() {
    if (!documentId) return [];

    return manualSelections.filter(
      (selection) => selection.documentId === documentId
    );
  }

  function addManualTextSelectionGroup(
    page: ReviewPageData,
    spansToAdd: ManualSpan[],
    redactionGroupId: string
  ) {
    if (
      !documentId ||
      spansToAdd.length === 0 ||
      pageStatuses[page.pageNumber]
    ) {
      return;
    }

    setManualSelections((previous) =>
      addManualTextSelections(
        previous,
        page,
        spansToAdd,
        documentId,
        redactionGroupId,
        () => crypto.randomUUID()
      )
    );
  }

  function addManualTableSelectionGroup(
    pageNumber: number,
    tableId: string,
    cellRanges: Array<{
      cell: ReviewTableCell;
      start: number;
      end: number;
    }>,
    redactionGroupId: string
  ) {
    if (
      !documentId ||
      !data ||
      cellRanges.length === 0 ||
      pageStatuses[pageNumber]
    ) {
      return;
    }

    setManualSelections((previous) =>
      addManualTableSelections(
        previous,
        pageNumber,
        tableId,
        cellRanges,
        visiblePages,
        documentId,
        redactionGroupId,
        () => crypto.randomUUID()
      )
    );
  }

  function handleTableCellSelection() {
    if (!isRedactMode || !data) {
      return false;
    }

    const selection = window.getSelection();

    if (
      !selection ||
      selection.rangeCount === 0 ||
      selection.isCollapsed
    ) {
      return false;
    }

    const range = selection.getRangeAt(0);

    const startElement =
      getClosestElementWithAttribute(
        range.startContainer,
        "data-cell-id"
      );

    const endElement =
      getClosestElementWithAttribute(
        range.endContainer,
        "data-cell-id"
      );

    if (!startElement || !endElement) {
      return false;
    }

    const startCellId = startElement.dataset.cellId;
    const endCellId = endElement.dataset.cellId;

    const startTableId = startElement.dataset.tableId;
    const endTableId = endElement.dataset.tableId;

    const startPageNumber =
      startElement.dataset.pageNumber;

    const endPageNumber =
      endElement.dataset.pageNumber;

    if (
      !startCellId ||
      !endCellId ||
      !startTableId ||
      !endTableId ||
      !startPageNumber ||
      !endPageNumber
    ) {
      selection.removeAllRanges();
      return true;
    }

    if (
      startTableId !== endTableId ||
      startPageNumber !== endPageNumber
    ) {
      selection.removeAllRanges();
      return true;
    }

    const pageNumber = Number(startPageNumber);

    const page = visiblePages.find(
      (candidate) =>
        candidate.pageNumber === pageNumber
    );

    const table = page?.tables.find(
      (candidate) =>
        candidate.tableId === startTableId
    );

    if (!page || !table) {
      selection.removeAllRanges();
      return true;
    }

    const cellRanges = buildSelectedTableCellRanges(
      table.rows.flatMap((row) => row.cells),
      startCellId,
      endCellId,
      () =>
        getTextOffsetWithinItem(
          startElement,
          range.startContainer,
          range.startOffset,
        ),
      () =>
        getTextOffsetWithinItem(
          endElement,
          range.endContainer,
          range.endOffset,
        ),
    );

    if (cellRanges === null) {
      selection.removeAllRanges();
      return true;
    }

    if (cellRanges.length > 0) {
      addManualTableSelectionGroup(
        pageNumber,
        startTableId,
        cellRanges,
        crypto.randomUUID()
      );
    }

    selection.removeAllRanges();

    return true;
  }

  function handleTextSelection() {
    if (!isRedactMode || !data) {
      return;
    }

    const selection = window.getSelection();

    if (
      !selection ||
      selection.rangeCount === 0 ||
      selection.isCollapsed
    ) {
      return;
    }

    const result = resolveSelectedTextRanges(
      selection.getRangeAt(0),
      visiblePages
    );

    if (result.kind === "ignore") {
      return;
    }

    if (result.kind === "apply") {
      addManualTextSelectionGroup(
        result.page,
        result.spans,
        crypto.randomUUID()
      );
    }

    selection.removeAllRanges();
  }

  function handleReviewModeChange(nextMode: ReviewMode) {
    if (!canInteract()) {
      return;
    }

    if (nextMode !== "redact") {
      closeRedactionRemoveMenu();
    }

    setReviewMode(nextMode);
  }

  function addImageArea(
    pageNumber: number,
    imageId: string,
    rect: {
      x0: number;
      y0: number;
      x1: number;
      y1: number;
    },
  ) {
    if (
      !canInteract() ||
      !documentId ||
      !isRedactMode ||
      pageStatuses[pageNumber]
    ) {
      return;
    }

    if (
      !Object.values(rect).every(
        value =>
          Number.isFinite(value) &&
          value >= 0 &&
          value <= 1
      ) ||
      rect.x1 <= rect.x0 ||
      rect.y1 <= rect.y0
    ) {
      return;
    }

    const areaId = crypto.randomUUID();

    addImageAreaDecision({
      documentId,
      pageNumber,
      imageId,
      areaId,
      rect,
    });

    return areaId;
  }

  function removeImageArea(
    pageNumber: number,
    imageId: string,
    areaId: string,
  ) {
    if (
      !canInteract() ||
      !documentId ||
      !isRedactMode ||
      pageStatuses[pageNumber]
    ) {
      return;
    }

    setManualSelections(previous =>
      previous.filter(
        selection =>
          !(
            selection.documentId === documentId &&
            selection.kind === "image_area" &&
            selection.pageNumber === pageNumber &&
            selection.imageId === imageId &&
            selection.areaId === areaId
          )
      )
    );
  }

  function toggleImageRedaction(pageNumber: number, imageId: string) {
    if (
      !canInteract() ||
      !documentId ||
      !isRedactMode ||
      pageStatuses[pageNumber]
    ) return;

    setManualSelections((prev) => {
      const existing = prev.find(
        (selection) =>
          selection.kind === "image" &&
          selection.pageNumber === pageNumber &&
          selection.imageId === imageId
      );

      if (existing) {
        return prev.filter((selection) => selection.id !== existing.id);
      }

      const hasPartialAreas = prev.some(
        selection =>
          selection.documentId === documentId &&
          selection.kind === "image_area" &&
          selection.pageNumber === pageNumber &&
          selection.imageId === imageId
      );

      if (hasPartialAreas) {
        return prev;
      }

      return [
        ...prev,
        {
          id: crypto.randomUUID(),
          documentId,
          kind: "image",
          pageNumber,
          imageId,
        },
      ];
    });
  }

  function removeRedactionsForPage(pageNumber: number) {
    setManualSelections((previous) =>
      previous.filter(
        (selection) =>
          selection.pageNumber !== pageNumber
      )
    );
  }

  function markPageDeleted(pageNumber: number) {
    removeRedactionsForPage(pageNumber);

    setPageStatuses((prev) => ({
      ...prev,
      [pageNumber]: "deleted",
    }));
  }

  function markPageExempted(pageNumber: number) {
    removeRedactionsForPage(pageNumber);

    setPageStatuses((prev) => ({
      ...prev,
      [pageNumber]: "exempted",
    }));
  }

  function restorePage(pageNumber: number) {
    setPageStatuses((prev) => {
      const next = { ...prev };
      delete next[pageNumber];
      return next;
    });
  }

  function handleHighlightSelected(
    selectedResults: FindInDocumentResult[]
  ): number {
    if (
      !canInteract() ||
      !documentId ||
      !searchPages ||
      selectedResults.length === 0
    ) {
      return 0;
    }

    const plan = prepareFindRedactionReplacements(
      selectedResults,
      searchPages,
      documentId,
      () => crypto.randomUUID()
    );

    if (plan.resultCount === 0) {
      return 0;
    }

    setManualSelections((previous) =>
      applyFindRedactionReplacements(
        previous,
        plan,
        () => crypto.randomUUID()
      )
    );

    return plan.resultCount;
  }

  function handleFindAndPartiallyRedact(
    results: FindInDocumentResult[],
    selectedResultIds: Set<string>,
    selectedRange: {
      start: number;
      end: number;
    }
  ): number {
    if (!canInteract() || !documentId || !searchPages) {
      return 0;
    }

    const selectedResults = results.filter((result) =>
      selectedResultIds.has(result.id)
    );

    if (selectedResults.length === 0) {
      return 0;
    }

    const preview = addPartialFindRedactions(
      manualSelections,
      selectedResults,
      selectedRange,
      searchPages,
      documentId,
      () => "preview-only"
    );

    setManualSelections((previous) =>
      addPartialFindRedactions(
        previous,
        selectedResults,
        selectedRange,
        searchPages,
        documentId,
        () => crypto.randomUUID()
      ).nextSelections
    );

    return preview.addedResultCount;
  }

  function handleUndoSelected(
    selectedResults: FindInManualRedactionResult[]
  ): number {
    if (
      !canInteract() ||
      !documentId ||
      !data ||
      selectedResults.length === 0
    ) {
      return 0;
    }

    const preview = discloseManualRedactions(
      manualSelections,
      selectedResults,
      () => "preview-only"
    );

    setManualSelections((previous) =>
      discloseManualRedactions(
        previous,
        selectedResults,
        () => crypto.randomUUID()
      ).remainingSelections
    );

    return preview.disclosedCount;
  }

  useEffect(() => {
    if (!isRedactMode || !data) {
      return;
    }

    function handleDocumentMouseUp(
      event: globalThis.MouseEvent
    ) {
      if (
        event.button !== 0 ||
        !canInteract()
      ) {
        return;
      }

      const selection = window.getSelection();

      if (
        !selection ||
        selection.rangeCount === 0 ||
        selection.isCollapsed
      ) {
        return;
      }

      const range = selection.getRangeAt(0);

      const intersectedRedactableElements =
        Array.from(
          document.querySelectorAll<HTMLElement>(
            ".jr-review-block.redactable[data-page-number][data-item-id], [data-cell-id]"
          )
        ).filter((element) => {
          try {
            return range.intersectsNode(element);
          } catch {
            return false;
          }
        });

      if (intersectedRedactableElements.length === 0) {
        return;
      }

      const intersectsInactivePage =
        intersectedRedactableElements.some((element) =>
          Boolean(
            pageStatuses[Number(element.dataset.pageNumber)]
          )
        );

      if (intersectsInactivePage) {
        return;
      }

      const handledTable =
        handleTableCellSelection();

      if (!handledTable) {
        handleTextSelection();
      }

      window.requestAnimationFrame(() => {
        window.getSelection()?.removeAllRanges();
      });
    }

    document.addEventListener(
      "mouseup",
      handleDocumentMouseUp
    );

    return () => {
      document.removeEventListener(
        "mouseup",
        handleDocumentMouseUp
      );
    };
  });

  if (hasReviewIntegrityFailure) {
    return (
      <ServiceErrorPage
        variant="review-content-incomplete"
        documentId={documentId}
      />
    );
  }

  if (terminalError) {
    return (
      <ServiceErrorPage
        variant={terminalError}
        documentId={documentId}
      />
    );
  }

  if (decisionLoadError) {
    return (
      <ServiceErrorPage
        variant={500}
        documentId={documentId}
      />
    );
  }

  if (
    data &&
    !hasLoadedPersistedDecisions &&
    !isConnectionInteractionLocked
  ) {
    return null;
  }

  return (
    <div className="jr-review-root">
      <div
        id="review-page-action-announcement"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="govuk-visually-hidden"
      >
        <span key={pageActionAnnouncement.revision}>
          {pageActionAnnouncement.text}
        </span>
      </div>

      {redactionRemoveMenu &&
        !isReviewInteractionLocked && (
          <button
            ref={redactionRemoveMenuRef}
            type="button"
            className="jr-redaction-remove-menu"
            aria-label="Remove redaction"
            title="Remove redaction"
            style={{
              position: "fixed",
              left: `var(--jr-remove-menu-x, ${redactionRemoveMenu.x}px)`,
              top: `var(--jr-remove-menu-y, ${redactionRemoveMenu.y}px)`,
              zIndex: 20,
            }}
            onMouseEnter={() => {
              setManualRedactionHover(
                redactionRemoveMenu.manualId,
                redactionRemoveMenu.redactionGroupId,
                true
              );
            }}
            onMouseLeave={() => {
              setManualRedactionHover(
                redactionRemoveMenu.manualId,
                redactionRemoveMenu.redactionGroupId,
                false
              );
            }}
            onClick={() => {
              removeManualSelection(
                redactionRemoveMenu.manualId,
                redactionRemoveMenu.redactionGroupId
              );
              closeRedactionRemoveMenu();
            }}
          >
            <span className="jr-redaction-remove-menu__item">
              Remove redaction
            </span>
          </button>
        )}
      <ReviewControlsHeader
        filename={data?.filename || "Document"}
        interactionLocked={isReviewInteractionLocked}
        reviewMode={reviewMode}
        onReviewModeChange={handleReviewModeChange}
        onQuickHelp={() => {
          if (canInteract()) {
            setIsQuickHelpOpen(true);
          }
        }}
        onFindAndRedact={() => {
          void openFindAndRedact();
        }}
        onFindAndPartiallyRedact={() => {
          void openFindAndPartiallyRedact();
        }}
        onFindAndDisclose={() => {
          void openFindAndDisclose();
        }}
      />

      <BetaBanner contained={false} />

      {!isReviewInteractionLocked &&
        (showApplyRedactionsFailure || showNoChangesValidation) && (
          <ApplyRedactionsFailureAlert
            variant={
              showNoChangesValidation
                ? "no-changes"
                : "apply-failure"
            }
            focusRequest={validationFocusRequest}
          />
        )}

      <FindAndRedactModal
        isOpen={isFindAndRedactOpen && !isReviewInteractionLocked}
        pages={searchPages ?? []}
        manualSelections={manualSelections}
        findings={data?.findings ?? []}
        onClose={() => setIsFindAndRedactOpen(false)}
        onErrorChange={setHasFindAndRedactError}
        onHighlightSelected={handleHighlightSelected}
      />
      <FindAndPartiallyRedactModal
        isOpen={isFindAndPartiallyRedactOpen && !isReviewInteractionLocked}
        pages={searchPages ?? []}
        manualSelections={manualSelections}
        findings={data?.findings ?? []}
        onClose={() => setIsFindAndPartiallyRedactOpen(false)}
        onErrorChange={setHasFindAndPartiallyRedactError}
        onHighlightSelected={handleFindAndPartiallyRedact}
      />
      <FindAndDiscloseModal
        isOpen={isFindAndDiscloseOpen && !isReviewInteractionLocked}
        pages={searchPages ?? []}
        manualSelections={manualSelections}
        findings={data?.findings ?? []}
        onClose={() => setIsFindAndDiscloseOpen(false)}
        onErrorChange={setHasFindAndDiscloseError}
        onUndoSelected={handleUndoSelected}
      />
      <QuickHelpModal
        isOpen={isQuickHelpOpen && !isReviewInteractionLocked}
        onClose={() => setIsQuickHelpOpen(false)}
      />

      <ConnectionStatusModal
        connectionState={displayedConnectionState}
        hasUnconfirmedDecisions={hasUnconfirmedDecisions}
        hasConfirmedSavedState={hasLoadedPersistedDecisions}
        resumeExpiresAt={resumeExpiresAt}
        onClose={handleDismissConnectionRestored}
      />

      <h1
        id="review-document-heading"
        tabIndex={-1}
        className={[
          "govuk-heading-xl",
          "jr-review-intro__heading",
          (showApplyRedactionsFailure || showNoChangesValidation)
            ? "jr-review-intro__heading--after-alert"
            : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        Make redactions
      </h1>

      <HighlightKey />

      <ReviewStatusMessages
        isLoading={
          isLoading ||
          isPagesLoading ||
          imageBatch.isLoading ||
          isSearchLoading
        }
        error={
          isConnectionInteractionLocked
            ? null
            : decisionSaveError ??
            error ??
            pagesError ??
            imageBatch.error ??
            searchError
        }
      />

      {data && imageBatch.context && visiblePages.length > 0 && (
        <>
          <ReviewImageAssetsContext.Provider
            value={imageBatch.context}
          >
            <div
              inert={isReviewInteractionLocked ? true : undefined}
              onMouseOver={handleRedactionMouseOver}
              onMouseOut={handleRedactionMouseOut}
              onMouseDownCapture={redactionClickGuard.onMouseDownCapture}
              onMouseMoveCapture={redactionClickGuard.onMouseMoveCapture}
              onMouseUpCapture={redactionClickGuard.onMouseUpCapture}
              onClick={handleRedactionClick}
            >
              {visiblePages.map((page) => {
                const findingsForPage = data.findings.filter(
                  (finding) => finding.pageNumber === page.pageNumber
                );

                const manualSelectionsForPage = manualSelections.filter(
                  (selection) =>
                    selection.documentId === documentId &&
                    selection.pageNumber === page.pageNumber
                );

                return (
                  <section
                    key={page.pageNumber}
                    className="jr-review-page"
                    aria-labelledby={`review-page-${page.pageNumber}-heading`}
                  >
                    <ReviewPageHeader
                      pageNumber={page.pageNumber}
                      pageStatus={pageStatuses[page.pageNumber]}
                      isPreviewMode={isPreviewMode}
                      onExempt={markPageExempted}
                      onDelete={markPageDeleted}
                      onRestore={restorePage}
                    />

                    {pageStatuses[page.pageNumber] ? (
                      <details className="govuk-details jr-review-page__details">
                        <summary className="govuk-details__summary">
                          <span className="govuk-details__summary-text">
                            View original content from page {page.pageNumber}
                          </span>
                        </summary>

                        <div className="govuk-details__text">
                          <PageContent
                            page={page}
                            findings={findingsForPage}
                            manualSelections={manualSelectionsForPage}
                            documentManualSelections={manualSelectionsForCurrentDocument()}
                            isPreviewMode={isPreviewMode}
                            isReadOnly
                            isRedactMode={isRedactMode}
                            onToggleImageRedaction={toggleImageRedaction}
                            onAddImageArea={addImageArea}
                            onRemoveImageArea={removeImageArea}
                          />
                        </div>
                      </details>
                    ) : (
                      <PageContent
                        page={page}
                        findings={findingsForPage}
                        manualSelections={manualSelectionsForPage}
                        documentManualSelections={manualSelectionsForCurrentDocument()}
                        isPreviewMode={isPreviewMode}
                        isRedactMode={isRedactMode}
                        onToggleImageRedaction={toggleImageRedaction}
                        onAddImageArea={addImageArea}
                        onRemoveImageArea={removeImageArea}
                      />
                    )}
                  </section>
                );
              })}
            </div>
          </ReviewImageAssetsContext.Provider>

          <hr className="govuk-section-break govuk-section-break--m govuk-section-break--visible" />

          <ReviewPagination
            pageRanges={pageRanges}
            selectedRangeStart={selectedRangeStart}
            totalPages={data.summary.totalPages}
            interactionLocked={isReviewInteractionLocked}
            onSelectRangeStart={handleSelectRangeStart}
          />

          {isLastBatch && (
            <EndOfDocumentActions
              interactionLocked={isReviewInteractionLocked}
              isApplyingRedactions={isApplyingRedactions}
              error={applyRedactionsError}
              onApplyRedactions={handleApplyRedactions}
            />
          )}
        </>
      )}
    </div>
  );
}

function ReviewDocumentBoundary() {
  const searchParams = useSearchParams();
  const documentId = searchParams.get("documentId");

  return <ReviewContent key={documentId ?? ""} />;
}

export default function ReviewPage() {
  return (
    <Suspense fallback={null}>
      <ReviewDocumentBoundary />
    </Suspense>
  );
}