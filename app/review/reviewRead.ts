
export type ReviewRead = <T>(
    operation: () => Promise<T>,
) => Promise<T>;


export const directReviewRead: ReviewRead = operation =>
    operation();
