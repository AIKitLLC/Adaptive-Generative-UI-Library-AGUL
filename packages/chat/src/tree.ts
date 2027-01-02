import type { ChatMessage } from './model.js';

/**
 * Pure, structurally shared message branching tree (`@aikitstudio/agul-chat/tree`).
 * Powers inline edit & resend, regenerate sibling replies, and `< 1 / N >` branch pickers
 * with zero external runtime dependencies and O(depth) active-path traversal.
 */

export interface MessageTreeNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly message: ChatMessage;
  readonly childIds: readonly string[];
  /** Index into `childIds` currently selected as the active branch under this node. */
  readonly activeChildIndex: number;
}

export interface MessageTree {
  readonly nodes: Readonly<Record<string, MessageTreeNode>>;
  readonly rootIds: readonly string[];
  readonly activeRootIndex: number;
}

export interface BranchInfo {
  readonly nodeId: string;
  /** 0-based index among siblings (display as `index + 1` of `count`). */
  readonly index: number;
  readonly count: number;
  readonly siblingIds: readonly string[];
}

const MAX_TREE_DEPTH = 10_000;

/** Creates an empty tree, or seeds a linear root-to-leaf path from an existing `ChatMessage[]`. */
export function createMessageTree(messages: readonly ChatMessage[] = []): MessageTree {
  let tree: MessageTree = { nodes: {}, rootIds: [], activeRootIndex: 0 };
  let parentId: string | null = null;
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]!;
    tree = appendChild(tree, parentId, msg);
    parentId = msg.id;
  }
  return tree;
}

/** Appends `message` as the newest active child of `parentId` (or a new root when `parentId === null`). */
export function appendChild(tree: MessageTree, parentId: string | null, message: ChatMessage): MessageTree {
  const id = message.id;
  const newNode: MessageTreeNode = {
    id,
    parentId,
    message,
    childIds: [],
    activeChildIndex: 0,
  };

  if (parentId === null) {
    const existingIdx = tree.rootIds.indexOf(id);
    const rootIds = existingIdx === -1 ? [...tree.rootIds, id] : tree.rootIds;
    const activeRootIndex = existingIdx === -1 ? rootIds.length - 1 : existingIdx;
    return {
      nodes: { ...tree.nodes, [id]: newNode },
      rootIds,
      activeRootIndex,
    };
  }

  const parent = tree.nodes[parentId];
  if (!parent) {
    throw new Error(`Parent message "${parentId}" not found in MessageTree`);
  }
  const existingIdx = parent.childIds.indexOf(id);
  const childIds = existingIdx === -1 ? [...parent.childIds, id] : parent.childIds;
  const activeChildIndex = existingIdx === -1 ? childIds.length - 1 : existingIdx;
  const nextParent: MessageTreeNode = { ...parent, childIds, activeChildIndex };

  return {
    ...tree,
    nodes: { ...tree.nodes, [parentId]: nextParent, [id]: newNode },
  };
}

/**
 * Forks a new sibling branch beside `targetNodeId` (under the same parent) containing `editedMessage`,
 * and immediately selects the new branch as active. Used for inline edit & regenerate flows.
 */
export function editMessageBranch(
  tree: MessageTree,
  targetNodeId: string,
  editedMessage: ChatMessage,
): MessageTree {
  const target = tree.nodes[targetNodeId];
  if (!target) {
    throw new Error(`Target message "${targetNodeId}" not found in MessageTree`);
  }
  return appendChild(tree, target.parentId, editedMessage);
}

/**
 * Switches the active sibling branch at `nodeId`'s level by 0-based sibling index or target sibling id.
 * Returns the original `tree` unchanged if the target index/id is out of range or already active.
 */
export function switchBranch(tree: MessageTree, nodeId: string, siblingIndexOrId: number | string): MessageTree {
  const node = tree.nodes[nodeId];
  if (!node) return tree;

  if (node.parentId === null) {
    const idx =
      typeof siblingIndexOrId === 'number' ? siblingIndexOrId : tree.rootIds.indexOf(siblingIndexOrId);
    if (idx < 0 || idx >= tree.rootIds.length || idx === tree.activeRootIndex) return tree;
    return { ...tree, activeRootIndex: idx };
  }

  const parent = tree.nodes[node.parentId];
  if (!parent) return tree;
  const idx =
    typeof siblingIndexOrId === 'number' ? siblingIndexOrId : parent.childIds.indexOf(siblingIndexOrId);
  if (idx < 0 || idx >= parent.childIds.length || idx === parent.activeChildIndex) return tree;

  const nextParent: MessageTreeNode = { ...parent, activeChildIndex: idx };
  return {
    ...tree,
    nodes: { ...tree.nodes, [parent.id]: nextParent },
  };
}

/** Materializes the active root-to-leaf conversation path as a standard `ChatMessage[]`. */
export function getActivePath(tree: MessageTree): ChatMessage[] {
  if (tree.rootIds.length === 0) return [];
  const rootId = tree.rootIds[tree.activeRootIndex];
  if (!rootId) return [];

  const path: ChatMessage[] = [];
  let cur = tree.nodes[rootId];
  let steps = 0;
  while (cur && steps < MAX_TREE_DEPTH) {
    path.push(cur.message);
    if (cur.childIds.length === 0) break;
    const nextId = cur.childIds[cur.activeChildIndex];
    if (!nextId) break;
    cur = tree.nodes[nextId];
    steps += 1;
  }
  return path;
}

/** Returns sibling metadata (`index`, `count`, `siblingIds`) for rendering a `< 1 / N >` branch picker. */
export function getBranchInfo(tree: MessageTree, nodeId: string): BranchInfo | undefined {
  const node = tree.nodes[nodeId];
  if (!node) return undefined;
  const siblings = node.parentId === null ? tree.rootIds : tree.nodes[node.parentId]?.childIds;
  if (!siblings || siblings.length === 0) return undefined;
  const index = siblings.indexOf(nodeId);
  if (index === -1) return undefined;
  return { nodeId, index, count: siblings.length, siblingIds: siblings };
}
