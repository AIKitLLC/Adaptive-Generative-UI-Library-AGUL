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

function getNode(
  nodes: Readonly<Record<string, MessageTreeNode>>,
  id: string,
): MessageTreeNode | undefined {
  return Object.prototype.hasOwnProperty.call(nodes, id) ? nodes[id] : undefined;
}

function setNode(nodes: Record<string, MessageTreeNode>, id: string, value: MessageTreeNode): void {
  if (id === '__proto__') {
    Object.defineProperty(nodes, id, { value, enumerable: true, writable: true, configurable: true });
  } else {
    nodes[id] = value;
  }
}

function cloneNodes(nodes: Readonly<Record<string, MessageTreeNode>>): Record<string, MessageTreeNode> {
  const copy: Record<string, MessageTreeNode> = {};
  const keys = Object.keys(nodes);
  for (let i = 0; i < keys.length; i += 1) {
    const k = keys[i]!;
    setNode(copy, k, nodes[k]!);
  }
  return copy;
}

/** Creates an empty tree, or seeds a linear root-to-leaf path from an existing `ChatMessage[]` in O(N). */
export function createMessageTree(messages: readonly ChatMessage[] = []): MessageTree {
  const len = messages.length;
  if (len === 0) return { nodes: {}, rootIds: [], activeRootIndex: 0 };

  const nodes: Record<string, MessageTreeNode> = {};
  const rootIds: string[] = [];
  let activeRootIndex = 0;
  let parentId: string | null = null;

  for (let i = 0; i < len; i += 1) {
    const msg = messages[i]!;
    const id = msg.id;
    const newNode: MessageTreeNode = {
      id,
      parentId,
      message: msg,
      childIds: [],
      activeChildIndex: 0,
    };

    if (parentId === null) {
      const existingIdx = rootIds.indexOf(id);
      if (existingIdx === -1) {
        rootIds.push(id);
        activeRootIndex = rootIds.length - 1;
      } else {
        activeRootIndex = existingIdx;
      }
      setNode(nodes, id, newNode);
    } else {
      const parent = getNode(nodes, parentId)!;
      const existingIdx = parent.childIds.indexOf(id);
      if (existingIdx === -1) {
        (parent.childIds as string[]).push(id);
        setNode(nodes, parentId, { ...parent, activeChildIndex: parent.childIds.length - 1 });
      } else {
        setNode(nodes, parentId, { ...parent, activeChildIndex: existingIdx });
      }
      setNode(nodes, id, newNode);
    }
    parentId = id;
  }

  return { nodes, rootIds, activeRootIndex };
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
    const nextNodes = cloneNodes(tree.nodes);
    setNode(nextNodes, id, newNode);
    return {
      nodes: nextNodes,
      rootIds,
      activeRootIndex,
    };
  }

  const parent = getNode(tree.nodes, parentId);
  if (!parent) {
    throw new Error(`Parent message "${parentId}" not found in MessageTree`);
  }
  const existingIdx = parent.childIds.indexOf(id);
  const childIds = existingIdx === -1 ? [...parent.childIds, id] : parent.childIds;
  const activeChildIndex = existingIdx === -1 ? childIds.length - 1 : existingIdx;
  const nextParent: MessageTreeNode = { ...parent, childIds, activeChildIndex };
  const nextNodes = cloneNodes(tree.nodes);
  setNode(nextNodes, parentId, nextParent);
  setNode(nextNodes, id, newNode);

  return {
    ...tree,
    nodes: nextNodes,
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
  const target = getNode(tree.nodes, targetNodeId);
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
  const node = getNode(tree.nodes, nodeId);
  if (!node) return tree;

  if (node.parentId === null) {
    const idx =
      typeof siblingIndexOrId === 'number' ? siblingIndexOrId : tree.rootIds.indexOf(siblingIndexOrId);
    if (idx < 0 || idx >= tree.rootIds.length || idx === tree.activeRootIndex) return tree;
    return { ...tree, activeRootIndex: idx };
  }

  const parent = getNode(tree.nodes, node.parentId);
  if (!parent) return tree;
  const idx =
    typeof siblingIndexOrId === 'number' ? siblingIndexOrId : parent.childIds.indexOf(siblingIndexOrId);
  if (idx < 0 || idx >= parent.childIds.length || idx === parent.activeChildIndex) return tree;

  const nextParent: MessageTreeNode = { ...parent, activeChildIndex: idx };
  const nextNodes = cloneNodes(tree.nodes);
  setNode(nextNodes, parent.id, nextParent);
  return {
    ...tree,
    nodes: nextNodes,
  };
}

/** Materializes the active root-to-leaf conversation path as a standard `ChatMessage[]`. */
export function getActivePath(tree: MessageTree): ChatMessage[] {
  if (tree.rootIds.length === 0) return [];
  const rootId = tree.rootIds[tree.activeRootIndex];
  if (!rootId) return [];

  const path: ChatMessage[] = [];
  let cur = getNode(tree.nodes, rootId);
  let steps = 0;
  while (cur && steps < MAX_TREE_DEPTH) {
    path.push(cur.message);
    if (cur.childIds.length === 0) break;
    const nextId = cur.childIds[cur.activeChildIndex];
    if (!nextId) break;
    cur = getNode(tree.nodes, nextId);
    steps += 1;
  }
  return path;
}

/** Returns sibling metadata (`index`, `count`, `siblingIds`) for rendering a `< 1 / N >` branch picker. */
export function getBranchInfo(tree: MessageTree, nodeId: string): BranchInfo | undefined {
  const node = getNode(tree.nodes, nodeId);
  if (!node) return undefined;
  const siblings = node.parentId === null ? tree.rootIds : getNode(tree.nodes, node.parentId)?.childIds;
  if (!siblings || siblings.length === 0) return undefined;
  const index = siblings.indexOf(nodeId);
  if (index === -1) return undefined;
  return { nodeId, index, count: siblings.length, siblingIds: siblings };
}
