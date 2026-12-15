import type { PageStatus } from "./types";

export function getPageActionAnnouncement(
    previous: Readonly<Record<number, PageStatus>>,
    current: Readonly<Record<number, PageStatus>>,
): string {
    const pageNumbers = Array.from(new Set([
        ...Object.keys(previous).map(Number),
        ...Object.keys(current).map(Number),
    ])).sort((a, b) => a - b);

    const messages: string[] = [];

    for (const pageNumber of pageNumbers) {
        const previousStatus = previous[pageNumber];
        const currentStatus = current[pageNumber];

        if (previousStatus === currentStatus) {
            continue;
        }

        switch (currentStatus) {
            case "deleted":
                messages.push(
                    `Page ${pageNumber} has been deleted.`,
                );
                break;

            case "exempted":
                messages.push(
                    `Page ${pageNumber} has been exempted.`,
                );
                break;

            default:
                if (previousStatus !== undefined) {
                    messages.push(
                        `Page ${pageNumber} has been restored.`,
                    );
                }
        }
    }

    return messages.join(" ");
}
