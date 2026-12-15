import { describe, it, expect } from 'vite-plus/test';
import { parseOpenAPISync } from './parser.js';
import { planUi } from './decisions.js';
import { getResourceAncestors, type ResourceHierarchyNode } from './hierarchy.js';

const ok = (schema: object) => ({ '200': { description: 'OK', content: { 'application/json': { schema } } } });
const Obj = (props: Record<string, object>) => ({ type: 'object', properties: props });
const Arr = (item: object) => ({ type: 'array', items: item });

describe('multi-level resource hierarchy', () => {
  it('auto-infers 3-level hierarchy from nested OpenAPI paths (org -> projects -> work-items / agents)', () => {
    const Org = Obj({ id: { type: 'string' }, name: { type: 'string' } });
    const Project = Obj({ id: { type: 'string' }, title: { type: 'string' } });
    const WorkItem = Obj({ id: { type: 'string' }, title: { type: 'string' } });
    const Agent = Obj({ id: { type: 'string' }, name: { type: 'string' } });

    const api = parseOpenAPISync({
      openapi: '3.0.3',
      info: { title: 'Nested Studio', version: '1.0' },
      paths: {
        '/orgs': { get: { operationId: 'listOrgs', responses: ok(Arr(Org)) } },
        '/orgs/{orgId}': { get: { operationId: 'getOrg', responses: ok(Org) } },
        '/orgs/{orgId}/projects': { get: { operationId: 'listOrgProjects', responses: ok(Arr(Project)) } },
        '/orgs/{orgId}/projects/{projectId}': { get: { operationId: 'getProject', responses: ok(Project) } },
        '/orgs/{orgId}/projects/{projectId}/work-items': {
          get: { operationId: 'listWorkItems', responses: ok(Arr(WorkItem)) },
        },
        '/orgs/{orgId}/projects/{projectId}/agents': {
          get: { operationId: 'listAgents', responses: ok(Arr(Agent)) },
        },
      },
    });

    const plan = planUi(api);
    expect(plan.hierarchy).toHaveLength(1);
    expect(plan.hierarchy[0].resourceKey).toBe('/orgs');
    expect(plan.hierarchy[0].children?.map((c) => c.resourceKey)).toEqual(['/orgs/{orgId}/projects']);
    expect(plan.hierarchy[0].children?.[0].children?.map((c) => c.resourceKey)).toEqual([
      '/orgs/{orgId}/projects/{projectId}/work-items',
      '/orgs/{orgId}/projects/{projectId}/agents',
    ]);

    const wi = plan.resources.find((r) => r.key === '/orgs/{orgId}/projects/{projectId}/work-items')!;
    expect(wi.parentKey).toBe('/orgs/{orgId}/projects');
    const ancestors = getResourceAncestors(wi.key, plan.resources);
    expect(ancestors.map((r) => r.key)).toEqual([
      '/orgs',
      '/orgs/{orgId}/projects',
      '/orgs/{orgId}/projects/{projectId}/work-items',
    ]);
  });

  it('supports declarative hierarchy config override over flat REST endpoints', () => {
    const Item = Obj({ id: { type: 'string' }, title: { type: 'string' } });
    const api = parseOpenAPISync({
      openapi: '3.0.3',
      info: { title: 'Flat Studio', version: '1.0' },
      paths: {
        '/orgs': { get: { operationId: 'listOrgs', responses: ok(Arr(Item)) } },
        '/orgs/{id}': { get: { operationId: 'getOrg', responses: ok(Item) } },
        '/projects': { get: { operationId: 'listProjects', responses: ok(Arr(Item)) } },
        '/projects/{id}': { get: { operationId: 'getProject', responses: ok(Item) } },
        '/work-items': { get: { operationId: 'listWorkItems', responses: ok(Arr(Item)) } },
        '/agents': { get: { operationId: 'listAgents', responses: ok(Arr(Item)) } },
      },
    });

    const config: ResourceHierarchyNode[] = [
      {
        resourceKey: '/orgs',
        label: 'Organizations',
        children: [
          {
            resourceKey: '/projects',
            label: 'Projects',
            paramMap: { organizationId: 'id' },
            children: [
              { resourceKey: '/work-items', label: 'Work Items', paramMap: { projectId: 'id' } },
              { resourceKey: '/agents', label: 'Agents', paramMap: { projectId: 'id' } },
            ],
          },
        ],
      },
    ];

    const plan = planUi(api, undefined, { hierarchy: config });
    const orgs = plan.resources.find((r) => r.key === '/orgs')!;
    const projects = plan.resources.find((r) => r.key === '/projects')!;
    expect(orgs.childKeys).toEqual(['/projects']);
    expect(orgs.childLinks?.[0].paramMap).toEqual({ organizationId: 'id' });
    expect(projects.parentKey).toBe('/orgs');
    expect(projects.childKeys).toEqual(['/work-items', '/agents']);
    expect(getResourceAncestors('/work-items', plan.resources).map((r) => r.label)).toEqual([
      'Organizations',
      'Projects',
      'Work Items',
    ]);
  });
});
