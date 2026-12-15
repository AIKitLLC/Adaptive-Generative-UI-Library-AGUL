import type { Resource } from './resources.js';

export interface ResourceHierarchyNode {
  /** Resource key (e.g. '/orgs', '/projects', '/orgs/{orgId}/projects'). */
  resourceKey: string;
  /** Optional display label override for breadcrumbs, drill-down buttons, and tree navigation. */
  label?: string;
  /**
   * Optional mapping from child path/query parameter name to parent record field name
   * (e.g. `{ orgId: 'id' }` or `{ projectId: 'publicId' }`).
   */
  paramMap?: Record<string, string>;
  /** Nested child resources under this level (supports arbitrary depth). */
  children?: ResourceHierarchyNode[];
}

export interface ResolvedHierarchyLink {
  parentKey: string;
  childKey: string;
  label: string;
  paramMap: Record<string, string>;
}

/**
 * Infers a multi-level resource hierarchy from nested REST OpenAPI paths, e.g.:
 * `/orgs` -> `/orgs/{orgId}/projects` -> `/orgs/{orgId}/projects/{projectId}/work-items`.
 */
export function inferResourceHierarchy(resources: readonly Resource[]): ResourceHierarchyNode[] {
  const byKey = new Map<string, Resource>();
  for (const r of resources) byKey.set(r.key, r);

  const parentOf = new Map<string, { parentKey: string; paramMap: Record<string, string> }>();
  const sortedByLenDesc = [...resources].sort((a, b) => b.key.length - a.key.length);

  for (const child of resources) {
    // Find the longest parent resource key whose item prefix `/parent/{param}/` starts `child.key`
    for (const candidate of sortedByLenDesc) {
      if (candidate.key === child.key) continue;
      if (!child.key.startsWith(`${candidate.key}/`)) continue;
      const rest = child.key.slice(candidate.key.length + 1);
      const paramMatch = /^\{([^{}]+)\}\//.exec(rest);
      if (paramMatch) {
        const paramName = paramMatch[1];
        parentOf.set(child.key, {
          parentKey: candidate.key,
          paramMap: { [paramName]: candidate.idParam ?? 'id' },
        });
        break;
      }
    }
  }

  const childrenMap = new Map<string, ResourceHierarchyNode[]>();
  const roots: ResourceHierarchyNode[] = [];
  const nodeByKey = new Map<string, ResourceHierarchyNode>();

  for (const r of resources) {
    const link = parentOf.get(r.key);
    nodeByKey.set(r.key, {
      resourceKey: r.key,
      label: r.label,
      ...(link ? { paramMap: link.paramMap } : {}),
    });
  }

  for (const r of resources) {
    const node = nodeByKey.get(r.key)!;
    const link = parentOf.get(r.key);
    if (link && nodeByKey.has(link.parentKey)) {
      const list = childrenMap.get(link.parentKey) ?? [];
      list.push(node);
      childrenMap.set(link.parentKey, list);
    } else {
      roots.push(node);
    }
  }

  for (const [key, kids] of childrenMap) {
    const parentNode = nodeByKey.get(key);
    if (parentNode && kids.length > 0) parentNode.children = kids;
  }

  return roots;
}

/**
 * Applies either an explicit declarative `hierarchy` config (works for both flat and nested APIs)
 * or automatic path-inferred hierarchy, returning cloned `Resource[]` enriched with `parentKey`,
 * `childKeys`, and `childLinks` (without mutating cached input resources).
 */
export function applyResourceHierarchy(
  resources: readonly Resource[],
  explicitConfig?: readonly ResourceHierarchyNode[],
): { resources: Resource[]; hierarchy: ResourceHierarchyNode[] } {
  const byKey = new Map<string, Resource>();
  for (const r of resources) byKey.set(r.key, r);

  const rawTree = explicitConfig && explicitConfig.length > 0 ? explicitConfig : inferResourceHierarchy(resources);

  const parentKeyByChild = new Map<string, string>();
  const childLinksByParent = new Map<string, ResolvedHierarchyLink[]>();
  const labelOverrideByKey = new Map<string, string>();

  const sanitizeTree = (
    nodes: readonly ResourceHierarchyNode[],
    parentKey: string | undefined,
    visited: Set<string>,
  ): ResourceHierarchyNode[] => {
    const out: ResourceHierarchyNode[] = [];
    for (const node of nodes) {
      if (!node || typeof node.resourceKey !== 'string') continue;
      const target = byKey.get(node.resourceKey);
      if (!target || visited.has(node.resourceKey)) continue;
      const nextVisited = new Set(visited);
      nextVisited.add(node.resourceKey);

      const label = node.label?.trim() || target.label;
      if (node.label?.trim()) labelOverrideByKey.set(node.resourceKey, label);

      if (parentKey) {
        parentKeyByChild.set(node.resourceKey, parentKey);
        const existing = childLinksByParent.get(parentKey) ?? [];
        existing.push({
          parentKey,
          childKey: node.resourceKey,
          label,
          paramMap: node.paramMap ? { ...node.paramMap } : {},
        });
        childLinksByParent.set(parentKey, existing);
      }

      const kids = node.children?.length ? sanitizeTree(node.children, node.resourceKey, nextVisited) : undefined;
      out.push({
        resourceKey: node.resourceKey,
        label,
        ...(node.paramMap && Object.keys(node.paramMap).length > 0 ? { paramMap: { ...node.paramMap } } : {}),
        ...(kids && kids.length > 0 ? { children: kids } : {}),
      });
    }
    return out;
  };

  const hierarchy = sanitizeTree(rawTree, undefined, new Set());
  const hasAnyLink = parentKeyByChild.size > 0 || labelOverrideByKey.size > 0;
  if (!hasAnyLink) {
    return { resources: [...resources], hierarchy };
  }

  const enriched = resources.map((res): Resource => {
    const parentKey = parentKeyByChild.get(res.key);
    const childLinks = childLinksByParent.get(res.key);
    const label = labelOverrideByKey.get(res.key) ?? res.label;
    if (!parentKey && !childLinks && label === res.label) return res;
    return {
      ...res,
      label,
      ...(parentKey ? { parentKey } : {}),
      ...(childLinks && childLinks.length > 0
        ? { childKeys: childLinks.map((c) => c.childKey), childLinks }
        : {}),
    };
  });

  return { resources: enriched, hierarchy };
}

/** Returns the ordered ancestor chain `[root, ..., parent, current]` for breadcrumb navigation. */
export function getResourceAncestors(resourceKey: string, resources: readonly Resource[]): Resource[] {
  const byKey = new Map<string, Resource>();
  for (const r of resources) byKey.set(r.key, r);
  const chain: Resource[] = [];
  const seen = new Set<string>();
  let cur = byKey.get(resourceKey);
  while (cur && !seen.has(cur.key)) {
    seen.add(cur.key);
    chain.push(cur);
    cur = cur.parentKey ? byKey.get(cur.parentKey) : undefined;
  }
  chain.reverse();
  return chain;
}
