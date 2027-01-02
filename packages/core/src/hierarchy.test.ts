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

  it('O(R) inferResourceHierarchy (#183) matches exact topology on deep, sibling, flat, multi-root, and shared-prefix graphs', () => {
    const Node = Obj({ id: { type: 'string' }, name: { type: 'string' } });
    const api = parseOpenAPISync({
      openapi: '3.0.3',
      info: { title: 'Complex Graph API', version: '1.0' },
      paths: {
        // Root A: 4-level deep chain with siblings at levels 2, 3, and 4
        '/orgs': { get: { operationId: 'listOrgs', responses: ok(Arr(Node)) } },
        '/orgs/{orgId}': { get: { operationId: 'getOrg', responses: ok(Node) } },
        '/orgs/{orgId}/teams': { get: { operationId: 'listTeams', responses: ok(Arr(Node)) } },
        '/orgs/{orgId}/teams/{teamId}': { get: { operationId: 'getTeam', responses: ok(Node) } },
        '/orgs/{orgId}/teams/{teamId}/repos': { get: { operationId: 'listRepos', responses: ok(Arr(Node)) } },
        '/orgs/{orgId}/teams/{teamId}/repos/{repoId}': { get: { operationId: 'getRepo', responses: ok(Node) } },
        '/orgs/{orgId}/teams/{teamId}/repos/{repoId}/runs': { get: { operationId: 'listRuns', responses: ok(Arr(Node)) } },
        '/orgs/{orgId}/teams/{teamId}/repos/{repoId}/artifacts': { get: { operationId: 'listArtifacts', responses: ok(Arr(Node)) } },
        '/orgs/{orgId}/billing': { get: { operationId: 'listBilling', responses: ok(Arr(Node)) } },
        // Shared string prefix (must NOT falsely nest under /orgs)
        '/orgs-archive': { get: { operationId: 'listOrgsArchive', responses: ok(Arr(Node)) } },
        '/orgs-archive/{archiveId}': { get: { operationId: 'getOrgsArchive', responses: ok(Node) } },
        // Second independent root B with child
        '/clusters': { get: { operationId: 'listClusters', responses: ok(Arr(Node)) } },
        '/clusters/{clusterId}': { get: { operationId: 'getCluster', responses: ok(Node) } },
        '/clusters/{clusterId}/nodes': { get: { operationId: 'listNodes', responses: ok(Arr(Node)) } },
        // Flat unnested root C
        '/audit-logs': { get: { operationId: 'listAuditLogs', responses: ok(Arr(Node)) } },
      },
    });

    const plan = planUi(api);
    const rootKeys = plan.hierarchy.map((n) => n.resourceKey);
    expect(rootKeys).toEqual(['/orgs', '/orgs-archive', '/clusters', '/audit-logs']);

    const byKey = new Map(plan.resources.map((r) => [r.key, r]));
    expect(byKey.get('/orgs-archive')?.parentKey).toBeUndefined();
    expect(byKey.get('/audit-logs')?.parentKey).toBeUndefined();
    expect(byKey.get('/clusters/{clusterId}/nodes')?.parentKey).toBe('/clusters');
    expect(byKey.get('/orgs/{orgId}/teams')?.parentKey).toBe('/orgs');
    expect(byKey.get('/orgs/{orgId}/billing')?.parentKey).toBe('/orgs');
    expect(byKey.get('/orgs/{orgId}/teams/{teamId}/repos')?.parentKey).toBe('/orgs/{orgId}/teams');
    expect(byKey.get('/orgs/{orgId}/teams/{teamId}/repos/{repoId}/runs')?.parentKey).toBe(
      '/orgs/{orgId}/teams/{teamId}/repos',
    );
    expect(byKey.get('/orgs/{orgId}/teams/{teamId}/repos/{repoId}/artifacts')?.parentKey).toBe(
      '/orgs/{orgId}/teams/{teamId}/repos',
    );
    expect(getResourceAncestors('/orgs/{orgId}/teams/{teamId}/repos/{repoId}/runs', plan.resources).map((r) => r.key)).toEqual([
      '/orgs',
      '/orgs/{orgId}/teams',
      '/orgs/{orgId}/teams/{teamId}/repos',
      '/orgs/{orgId}/teams/{teamId}/repos/{repoId}/runs',
    ]);
  });
});
