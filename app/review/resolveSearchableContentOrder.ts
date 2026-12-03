import { resolveReviewLayout } from "./resolveReviewLayout";

import type {
    ResolvedReviewLayoutNode,
} from "./resolveReviewLayout";

import type {
    ReviewPageData,
    ReviewTable,
    ReviewTextItem,
} from "./types";

export type OrderedSearchContent =
    | { kind: "text"; item: ReviewTextItem }
    | { kind: "table"; table: ReviewTable };

function projectLayout(
    nodes: ResolvedReviewLayoutNode[],
): OrderedSearchContent[] {
    const result: OrderedSearchContent[] = [];

    for (const node of nodes) {
        if (node.kind === "group") {
            result.push(...projectLayout(node.children));
        } else if (node.kind === "text") {
            result.push({ kind: "text", item: node.item });
        } else if (node.kind === "table") {
            result.push({ kind: "table", table: node.table });
        }
    }

    return result;
}

export function resolveSearchableContentOrder(
    page: ReviewPageData,
): OrderedSearchContent[] | null {
    if (page.searchOrder === undefined) {
        return page.layout != null
            ? projectLayout(resolveReviewLayout(page))
            : null;
    }

    if (!Array.isArray(page.searchOrder)) {
        throw new Error("Invalid canonical search order.");
    }

    const text = new Map(
        page.textItems.map(item => [item.itemId, item]),
    );

    const tables = new Map(
        page.tables.map(table => [table.tableId, table]),
    );

    if (
        text.size !== page.textItems.length ||
        tables.size !== page.tables.length
    ) {
        throw new Error("Duplicate canonical search content.");
    }

    const used = new Set<string>();
    const result: OrderedSearchContent[] = [];

    for (const reference of page.searchOrder) {
        if (!reference || typeof reference !== "object") {
            throw new Error("Invalid canonical search reference.");
        }

        if (reference.kind === "text") {
            const item = text.get(reference.itemId);
            const key = JSON.stringify(["text", reference.itemId]);

            if (!item || !reference.itemId || used.has(key)) {
                throw new Error("Invalid or duplicate search text reference.");
            }

            used.add(key);
            result.push({ kind: "text", item });
        } else if (reference.kind === "table") {
            const table = tables.get(reference.tableId);
            const key = JSON.stringify(["table", reference.tableId]);

            if (!table || !reference.tableId || used.has(key)) {
                throw new Error("Invalid or duplicate search table reference.");
            }

            used.add(key);
            result.push({ kind: "table", table });
        } else {
            throw new Error("Unsupported canonical search reference.");
        }
    }

    if (used.size !== text.size + tables.size) {
        throw new Error("Incomplete canonical search order.");
    }

    return result;
}
