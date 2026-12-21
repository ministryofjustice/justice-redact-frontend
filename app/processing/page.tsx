
"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";

import ProcessingProgress from "../components/ProcessingProgress";
import ServiceErrorPage from "../components/ServiceErrorPage";
import { useWorkflowGuard } from "../lib/useWorkflowGuard";
import BackLink from "../components/BackLink";
import { useDocumentProcessing } from "../../features/documents/processing/useDocumentProcessing";

function ProcessingContent() {
  const searchParams = useSearchParams();
  const documentId = searchParams.get("documentId");

  const {
    isChecking: isCheckingWorkflow,
    errorVariant: workflowErrorVariant,
  } = useWorkflowGuard("processing", documentId);

  const {
    processingProgress,
    errorVariant,
    returnError,
    isReturning,
    handleBackToSubjectDetails,
  } = useDocumentProcessing(
    documentId,
    !isCheckingWorkflow && !workflowErrorVariant,
  );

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

  if (!documentId || errorVariant) {
    return (
      <ServiceErrorPage
        variant={errorVariant ?? 500}
        documentId={documentId}
      />
    );
  }

  return (
    <div className="govuk-grid-row">
      <div className="govuk-grid-column-two-thirds">
        <section aria-labelledby="processing-heading">
          <BackLink
            href={`/subject-details?documentId=${encodeURIComponent(documentId)}`}
            onBack={handleBackToSubjectDetails}
            disabled={isReturning}
          >
            {isReturning
              ? "Returning to subject details..."
              : "Back"}
          </BackLink>

          {returnError && (
            <p className="govuk-error-message" role="alert">
              {returnError}
            </p>
          )}

          <h1
            className="govuk-heading-xl"
            id="processing-heading"
          >
            Your file is being processed
          </h1>

          <ProcessingProgress
            progress={processingProgress}
            ariaLabel="File processing progress"
          />
        </section>
      </div>
    </div>
  );
}

export default function ProcessingPage() {
  return (
    <Suspense fallback={null}>
      <ProcessingContent />
    </Suspense>
  );
}
