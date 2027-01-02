import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import {
  ALLOWED_COMPONENT_KINDS,
  COMPONENT_NODE_CATEGORIES,
  MAX_COMPONENT_DEPTH,
  MAX_COMPONENT_NODES,
  classifyComponentKind,
  evaluateWhenPredicate,
  flattenComponentTree,
  isAllowedComponentKind,
  isForbiddenKey,
  isValidComponentIdent,
  isValidStateBinding,
  isValidVirtualizeHint,
  planDesktopApp,
  resolveSafeStateBinding,
  validateComponentTree,
  validateDesktopSpecV2,
  type ComponentNodeSpec,
  type DesktopAppSpecV2,
  type WhenPredicate,
} from './index';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCHEMA_PATH = resolve(HERE, '../schema/component-ir.schema.json');
const ALIEN_PATH = resolve(HERE, '../alien/component_ir.aln');

describe('@aikitstudio/agul-desktop Dynamic Component Node IR (v2)', () => {
  it('exposes exact 23 allowlisted kinds matching Pure-Alien component_ir.aln and JSON Schema', () => {
    expect(ALLOWED_COMPONENT_KINDS).toHaveLength(23);
    expect(COMPONENT_NODE_CATEGORIES.layout).toHaveLength(5);
    expect(COMPONENT_NODE_CATEGORIES.agentic).toHaveLength(10);
    expect(COMPONENT_NODE_CATEGORIES.data).toHaveLength(8);

    const schema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')) as {
      $defs: { componentKind: { enum: string[] } };
    };
    expect(schema.$defs.componentKind.enum).toEqual(ALLOWED_COMPONENT_KINDS);

    const alnSrc = readFileSync(ALIEN_PATH, 'utf8');
    for (const kind of ALLOWED_COMPONENT_KINDS) {
      expect(isAllowedComponentKind(kind)).toBe(true);
      expect(classifyComponentKind(kind)).not.toBe('invalid');
      expect(alnSrc).toContain(`"${kind}"`);
    }
    expect(classifyComponentKind('script')).toBe('invalid');
    expect(isAllowedComponentKind('iframe')).toBe(false);
    expect(isAllowedComponentKind('webview')).toBe(false);
  });

  it('validates a realistic ADE DesktopAppSpec v2 while keeping v1 backwards-compatible', () => {
    const v1 = planDesktopApp({
      id: 'alien-ade',
      title: 'Alien Harness ADE',
      capabilities: ['chat', 'codegraph', 'approvals'],
    });
    expect(validateDesktopSpecV2(v1)).toEqual([]);

    const v2: DesktopAppSpecV2 = {
      ...v1,
      specVersion: 2,
      actions: ['chat.send', 'approval.approve', 'approval.deny', 'diff.apply'],
      components: [
        {
          id: 'workspace-root',
          kind: 'split',
          props: { direction: 'horizontal', ratio: 0.25 },
          children: [
            {
              id: 'sidebar-files',
              kind: 'file-tree',
              stateBinding: '/workspace/files',
              virtualize: { enabled: true, rowHeight: 24, overscan: 12 },
            },
            {
              id: 'main-stack',
              kind: 'stack',
              props: { gap: 8, tags: ['ade', 'native'] },
              children: [
                {
                  id: 'chat-list',
                  kind: 'virtual-list',
                  stateBinding: '/session/messages',
                  virtualize: { enabled: true, rowHeight: 64, overscan: 8 },
                  children: [
                    { id: 'msg-md', kind: 'markdown', stateBinding: '/session/active/markdown' },
                    { id: 'msg-thought', kind: 'thought-chain', stateBinding: '/session/active/reasoning' },
                    { id: 'msg-tool', kind: 'tool-call-card', stateBinding: '/session/active/tool' },
                  ],
                },
                {
                  id: 'approval-box',
                  kind: 'approval-card',
                  stateBinding: '/approvals/pending',
                  actionId: 'approval.approve',
                  when: {
                    op: 'and',
                    args: [
                      { op: 'exists', path: '/approvals/pending' },
                      { op: 'gt', path: '/approvals/count', value: 0 },
                    ],
                  },
                },
                {
                  id: 'composer-send',
                  kind: 'button',
                  actionId: 'chat.send',
                  props: { label: 'Send', primary: true },
                  when: { op: 'not-empty', path: '/composer/text' },
                },
              ],
            },
          ],
        },
      ],
    };

    expect(validateDesktopSpecV2(v2)).toEqual([]);
    const flat = flattenComponentTree(v2.components!);
    expect(flat).toHaveLength(9);
    expect(flat[0]).toMatchObject({ id: 'workspace-root', parentIdx: -1, depth: 1 });
    expect(flat[1]).toMatchObject({ id: 'sidebar-files', parentIdx: 0, depth: 2, virtEnabled: true, virtRowHeight: 24 });
    expect(flat[4]).toMatchObject({ id: 'msg-md', parentIdx: 3, depth: 4 });
  });

  it('rejects all hostile inputs fail-closed (unknown kind, proto-keys, deep nesting, oversize, cycle, undeclared action, bad props/when/virt)', () => {
    // Unknown kind
    const rKind = validateComponentTree([{ id: 'x', kind: 'script' as ComponentNodeSpec['kind'] }]);
    expect(rKind.valid).toBe(false);
    expect(rKind.issues[0]?.code).toBe('unknown-kind');

    // Proto-key bindings
    for (const badPath of ['/__proto__/polluted', '/a/constructor/b', '/a/prototype', 'no-leading-slash', '/a//b', '/' + 'a'.repeat(256), '/a/b/c/d/e/f/g/h/i/j/k/l/m/n/o/p/q']) {
      expect(isValidStateBinding(badPath)).toBe(false);
      const r = validateComponentTree([{ id: 'n1', kind: 'markdown', stateBinding: badPath }]);
      expect(r.valid).toBe(false);
      expect(r.issues.some((i) => i.code === 'unsafe-state-binding')).toBe(true);
    }
    expect(isForbiddenKey('__proto__')).toBe(true);
    expect(isForbiddenKey('constructor')).toBe(true);
    expect(isForbiddenKey('prototype')).toBe(true);
    expect(isValidComponentIdent('ok_node-1:2.3')).toBe(true);
    expect(isValidComponentIdent('bad node!')).toBe(false);

    // Undeclared actionId
    const rAct = validateComponentTree(
      [{ id: 'b1', kind: 'button', actionId: 'shell.exec' }],
      { allowedActions: ['chat.send'] },
    );
    expect(rAct.valid).toBe(false);
    expect(rAct.issues[0]?.code).toBe('undeclared-action');

    // Deep nesting (> MAX_COMPONENT_DEPTH = 16)
    let deep: ComponentNodeSpec = { id: `n${MAX_COMPONENT_DEPTH + 1}`, kind: 'badge' };
    for (let d = MAX_COMPONENT_DEPTH; d >= 1; d -= 1) {
      deep = { id: `n${d}`, kind: 'stack', children: [deep] };
    }
    const rDeep = validateComponentTree([deep]);
    expect(rDeep.valid).toBe(false);
    expect(rDeep.issues.some((i) => i.code === 'max-depth-exceeded')).toBe(true);

    // Oversize tree (> MAX_COMPONENT_NODES = 1024)
    const many: ComponentNodeSpec[] = Array.from({ length: MAX_COMPONENT_NODES + 5 }, (_, i) => ({
      id: `item-${i}`,
      kind: 'badge',
    }));
    const rMany = validateComponentTree(many);
    expect(rMany.valid).toBe(false);
    expect(rMany.issues.some((i) => i.code === 'max-nodes-exceeded')).toBe(true);

    // Cyclic object reference
    const cyclic: { id: string; kind: 'stack'; children: unknown[] } = {
      id: 'cyc',
      kind: 'stack',
      children: [],
    };
    cyclic.children.push(cyclic);
    const rCyc = validateComponentTree([cyclic as ComponentNodeSpec]);
    expect(rCyc.valid).toBe(false);
    expect(rCyc.issues.some((i) => i.code === 'cycle-detected')).toBe(true);

    // Duplicate IDs
    const rDup = validateComponentTree([
      { id: 'dup', kind: 'badge' },
      { id: 'dup', kind: 'callout' },
    ]);
    expect(rDup.valid).toBe(false);
    expect(rDup.issues.some((i) => i.code === 'duplicate-node-id')).toBe(true);

    // Unsafe props (function, nested object, NaN, proto-key)
    const badPropsNode = {
      id: 'p1',
      kind: 'button',
      props: { onClick: () => {}, nested: { a: 1 }, badNum: Number.NaN },
    } as unknown as ComponentNodeSpec;
    const rProps = validateComponentTree([badPropsNode]);
    expect(rProps.valid).toBe(false);
    expect(rProps.issues.filter((i) => i.code === 'invalid-props').length).toBeGreaterThanOrEqual(3);

    // Invalid when predicate (unknown op, proto path, deep nesting)
    const badWhen = { op: 'eval', path: '/a', value: 1 } as unknown as WhenPredicate;
    expect(validateComponentTree([{ id: 'w1', kind: 'badge', when: badWhen }]).issues[0]?.code).toBe('invalid-when');
    expect(
      validateComponentTree([{ id: 'w2', kind: 'badge', when: { op: 'exists', path: '/__proto__/x' } }]).issues[0]
        ?.code,
    ).toBe('invalid-when');

    // Invalid virtualize bounds (enforced unconditionally even when enabled === false to block P0 Swift injection)
    expect(isValidVirtualizeHint({ enabled: false, rowHeight: 44 })).toBe(true);
    expect(isValidVirtualizeHint({ enabled: false, rowHeight: 0 })).toBe(false);
    expect(isValidVirtualizeHint({ enabled: false, rowHeight: '44); fatalError()' as unknown as number })).toBe(false);
    expect(isValidVirtualizeHint({ enabled: false, rowHeight: 44, overscan: -1 })).toBe(false);
    expect(isValidVirtualizeHint({ enabled: true, rowHeight: 16, overscan: 0 })).toBe(true);
    expect(isValidVirtualizeHint({ enabled: true, rowHeight: 512, overscan: 64 })).toBe(true);
    expect(isValidVirtualizeHint({ enabled: true, rowHeight: 12, overscan: 0 })).toBe(false);
    expect(isValidVirtualizeHint({ enabled: true, rowHeight: 48, overscan: 65 })).toBe(false);
    expect(
      validateComponentTree([{ id: 'v1', kind: 'virtual-list', virtualize: { enabled: true, rowHeight: 8 } }]).issues[0]
        ?.code,
    ).toBe('invalid-virtualize');
    expect(
      validateComponentTree([
        {
          id: 'v2',
          kind: 'virtual-list',
          virtualize: { enabled: false, rowHeight: '44); system("evil")' as unknown as number },
        },
      ]).issues[0]?.code,
    ).toBe('invalid-virtualize');
  });

  it('evaluates deterministic zero-eval when predicates safely without prototype traversal', () => {
    const state = {
      approvals: { count: 2, pending: true },
      composer: { text: 'hello', empty: '' },
      items: ['a', 'b'],
    };

    expect(resolveSafeStateBinding(state, '/approvals/count')).toEqual({ found: true, value: 2 });
    expect(resolveSafeStateBinding(state, '/items/1')).toEqual({ found: true, value: 'b' });
    expect(resolveSafeStateBinding(state, '/__proto__/toString')).toEqual({ found: false, value: undefined });
    expect(resolveSafeStateBinding(state, '/constructor')).toEqual({ found: false, value: undefined });

    expect(evaluateWhenPredicate({ op: 'exists', path: '/approvals/pending' }, state)).toBe(true);
    expect(evaluateWhenPredicate({ op: 'exists', path: '/missing/key' }, state)).toBe(false);
    expect(evaluateWhenPredicate({ op: 'not-empty', path: '/composer/text' }, state)).toBe(true);
    expect(evaluateWhenPredicate({ op: 'not-empty', path: '/composer/empty' }, state)).toBe(false);
    expect(evaluateWhenPredicate({ op: 'eq', path: '/approvals/count', value: 2 }, state)).toBe(true);
    expect(evaluateWhenPredicate({ op: 'neq', path: '/approvals/count', value: 3 }, state)).toBe(true);
    expect(evaluateWhenPredicate({ op: 'gt', path: '/approvals/count', value: 1 }, state)).toBe(true);
    expect(evaluateWhenPredicate({ op: 'gte', path: '/approvals/count', value: 2 }, state)).toBe(true);
    expect(evaluateWhenPredicate({ op: 'lt', path: '/approvals/count', value: 3 }, state)).toBe(true);
    expect(evaluateWhenPredicate({ op: 'lte', path: '/approvals/count', value: 2 }, state)).toBe(true);
    expect(
      evaluateWhenPredicate(
        {
          op: 'and',
          args: [
            { op: 'not', arg: { op: 'eq', path: '/approvals/count', value: 0 } },
            {
              op: 'or',
              args: [
                { op: 'eq', path: '/composer/text', value: 'nope' },
                { op: 'not-empty', path: '/items' },
              ],
            },
          ],
        },
        state,
      ),
    ).toBe(true);
  });

  it('enforces 7-bit ASCII pure --caps none hygiene on alien/component_ir.aln and passes hostile fuzz suite', () => {
    const alnBytes = readFileSync(ALIEN_PATH);
    for (let i = 0; i < alnBytes.length; i += 1) {
      expect(alnBytes[i]!).toBeLessThan(128);
    }
    const alnText = alnBytes.toString('utf8');
    expect(alnText).not.toMatch(/!(io|fs|net|proc)\b/);

    // Deterministic hostile fuzzing across 100 adversarial bindings, kinds, and props
    const badSegments = ['__proto__', 'constructor', 'prototype', '', 'a b', 'a\x00b', 'a\\b', 'x$y'];
    for (let i = 0; i < 100; i += 1) {
      const bad = badSegments[i % badSegments.length]!;
      const path = i % 2 === 0 ? `/ok/${bad}/tail` : `/${bad}`;
      expect(isValidStateBinding(path)).toBe(false);
      const res = validateComponentTree([{ id: `fuzz-${i}`, kind: 'markdown', stateBinding: path }]);
      expect(res.valid).toBe(false);
    }

    // Invalid validation caps fail closed
    expect(validateComponentTree([], { maxDepth: 0 }).issues[0]?.code).toBe('invalid-caps');
    expect(validateComponentTree([], { maxNodes: 0 }).issues[0]?.code).toBe('invalid-caps');
  });
});
