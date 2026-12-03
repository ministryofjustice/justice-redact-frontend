import type {
    ReviewImage,
    ReviewLayoutGroup,
    ReviewLayoutImageRef,
    ReviewLayoutNode,
    ReviewLayoutTableRef,
    ReviewLayoutTextRef,
    ReviewPageData,
    ReviewTable,
    ReviewTextItem,
} from "./types";

export type ResolvedReviewLayoutNode =
    | (ReviewLayoutTextRef & { item: ReviewTextItem })
    | (ReviewLayoutTableRef & { table: ReviewTable })
    | (ReviewLayoutImageRef & { image: ReviewImage })
    | (
        Omit<ReviewLayoutGroup, "children"> & {
            children: ResolvedReviewLayoutNode[];
        }
    );

function indexContent<T>(
    values: T[],
    getId: (value: T) => string,
): Map<string, T> {
    const index = new Map<string, T>();

    for (const value of values) {
        const id = getId(value);

        if (typeof id !== "string" || !id || index.has(id)) {
            throw new Error("Invalid canonical Review content identity.");
        }

        index.set(id, value);
    }

    return index;
}

const textRoles = new Set([
    "paragraph", "heading", "label", "value", "caption",
]);

const groupRoles = new Set([
    "flow", "columns", "column", "row",
    "list", "list_item", "field_group",
]);

export function resolveReviewLayout(
    page: ReviewPageData,
): ResolvedReviewLayoutNode[] {
    const layout = page.layout;

    if (
        !layout ||
        layout.version !== 1 ||
        !Array.isArray(layout.blocks)
    ) {
        throw new Error("Invalid or missing Review layout.");
    }

    const text = indexContent(page.textItems, item => item.itemId);
    const tables = indexContent(page.tables, table => table.tableId);
    const images = indexContent(page.images, image => image.imageId);

    const used = new Set<string>();

    function claim<T>(
        kind: string,
        id: string,
        index: Map<string, T>,
    ): T {
        const value = index.get(id);
        const key = JSON.stringify([kind, id]);

        if (value === undefined || used.has(key)) {
            throw new Error("Invalid or duplicate Review layout reference.");
        }

        used.add(key);

        return value;
    }

    function resolve(node: ReviewLayoutNode): ResolvedReviewLayoutNode {
        if (!node || typeof node !== "object") {
            throw new Error("Invalid Review layout node.");
        }

        switch (node.kind) {
            case "text": {
                if (!textRoles.has(node.role)) {
                    throw new Error("Invalid Review text role.");
                }

                if ("headingSizeKey" in node) {
                    throw new Error("Unresolved Review heading metadata.");
                }

                if (node.role === "heading") {
                    const level = node.headingLevel;

                    if (
                        typeof level !== "number" ||
                        !Number.isInteger(level) ||
                        level < 1 ||
                        level > 5
                    ) {
                        throw new Error("Invalid Review heading level.");
                    }
                } else if (node.headingLevel !== undefined) {
                    throw new Error("Unexpected Review heading level.");
                }

                return {
                    ...node,
                    item: claim("text", node.itemId, text),
                };
            }

            case "table":
                return {
                    ...node,
                    table: claim("table", node.tableId, tables),
                };

            case "image":
                return {
                    ...node,
                    image: claim("image", node.imageId, images),
                };

            case "group": {
                if (
                    !groupRoles.has(node.role) ||
                    !Array.isArray(node.children) ||
                    node.children.length === 0
                ) {
                    throw new Error("Invalid Review layout group.");
                }

                const children = node.children.map(resolve);

                if (node.role === "columns" && (
                    children.length < 2 ||
                    children.some(child =>
                        child.kind !== "group" ||
                        child.role !== "column"
                    )
                )) {
                    throw new Error("Invalid Review columns.");
                }

                if (node.role === "list") {
                    if (
                        node.listStyle !== "ordered" &&
                        node.listStyle !== "unordered"
                    ) {
                        throw new Error("Invalid Review list style.");
                    }

                    if (children.some(child =>
                        child.kind !== "group" ||
                        child.role !== "list_item"
                    )) {
                        throw new Error("Invalid Review list items.");
                    }
                } else if (node.listStyle !== undefined) {
                    throw new Error("Unexpected Review list style.");
                }

                if (node.role === "field_group" && (
                    children.length !== 2 ||
                    children[0].kind !== "text" ||
                    children[0].role !== "label" ||
                    children[1].kind !== "text" ||
                    children[1].role !== "value"
                )) {
                    throw new Error("Invalid Review field group.");
                }

                return {...node, children};
            }

            default:
                throw new Error("Unsupported Review layout node.");
        }
    }

    const resolved = layout.blocks.map(resolve);

    if (used.size !== text.size + tables.size + images.size) {
        throw new Error("Incomplete Review layout coverage.");
    }

    return resolved;
}
