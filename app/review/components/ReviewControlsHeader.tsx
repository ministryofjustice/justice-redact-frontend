import FilenameBar from "@/app/components/FilenameBar";
import type { ReviewMode } from "../types";
import ModeToggleGroup from "./ModeToggleGroup";
import FindInDocumentMenu from "./FindInDocumentMenu";
// import QuickHelpButton from "./QuickHelpButton";

type ReviewControlsHeaderProps = {
    filename: string;
    interactionLocked?: boolean;
    reviewMode: ReviewMode;
    onReviewModeChange: (mode: ReviewMode) => void;
    onQuickHelp: () => void;
    onFindAndRedact: () => void;
    onFindAndPartiallyRedact: () => void;
    onFindAndDisclose: () => void;
};

export default function ReviewControlsHeader({
    filename,
    interactionLocked = false,
    reviewMode,
    onReviewModeChange,
    onFindAndRedact,
    onFindAndPartiallyRedact,
    onFindAndDisclose,
}: ReviewControlsHeaderProps) {
    return (
        <header className="sticky-container" aria-label="Review controls">
            <FilenameBar filename={filename} />

            <div
                className="actions-bar"
                aria-label="Review actions"
                inert={interactionLocked ? true : undefined}
            >
                <div className="actions-bar__left">
                    <FindInDocumentMenu
                        onFindAndRedact={onFindAndRedact}
                        onFindAndPartiallyRedact={onFindAndPartiallyRedact}
                        onFindAndDisclose={onFindAndDisclose}
                    />

                    <ModeToggleGroup
                        value={reviewMode}
                        onChange={onReviewModeChange}
                    />
                </div>
            </div>
        </header>
    );
}