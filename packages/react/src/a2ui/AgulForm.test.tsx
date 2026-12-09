import { describe, it, expect } from 'vite-plus/test';
import type React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { App } from 'antd';
import { ComponentContext, MessageProcessor, type ActionPayload } from '@a2ui/web_core/v1_0';
import { AGUL_CATALOG_ID, AgulForm, createAgulCatalog } from './index.js';

// `A2uiSurface` renders on the client only (it reads the surface with `useSyncExternalStore` and no
// server snapshot), and this package tests without a DOM. So the component is drawn through its
// catalog entry with the surface's own `ComponentContext`: the same context `A2uiSurface` hands it.
const drawRoot = (surface: ConstructorParameters<typeof ComponentContext>[0]) => {
  if (!surface.componentsModel.get('root')) return '';
  const context = new ComponentContext(surface, 'root');
  // `render` is the catalog entry's context-based entry point; `A2uiSurface` prefers `view`, which wraps it
  const { render: Render } = AgulForm as unknown as { render: (props: { context: ComponentContext }) => React.ReactNode };
  return renderToStaticMarkup(<App>{Render({ context })}</App>);
};

const orderSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', title: 'Customer name' },
    quantity: { type: 'integer', title: 'Quantity', minimum: 1 },
    size: { type: 'string', enum: ['S', 'M', 'L'], title: 'Size' },
  },
  required: ['name'],
};

const form = (props: Record<string, unknown>) => ({ id: 'root', component: 'AgulForm', ...props });

const goodForm = form({
  schema: orderSchema,
  title: 'New order',
  value: { '@path': '/order' },
  submitLabel: 'Place order',
  action: { event: { name: 'save_order', context: { values: { '@path': '/order' }, name: { '@path': '/order/name' } } } },
});

function setup(component: Record<string, unknown>, data?: Record<string, unknown>) {
  const actions: ActionPayload[] = [];
  const errors: unknown[] = [];
  const processor = new MessageProcessor([createAgulCatalog()], (action) => void actions.push(action), {
    errorHandler: (error) => void errors.push(error),
    reportErrorsOnly: true,
  });
  processor.processMessages([
    { version: '1.0', createSurface: { surfaceId: 's1', catalogId: AGUL_CATALOG_ID } },
    { version: '1.0', updateComponents: { surfaceId: 's1', components: [component] } },
    ...(data ? [{ version: '1.0' as const, updateDataModel: { surfaceId: 's1', path: '/order', value: data } }] : []),
  ]);
  const surface = processor.model.surfacesMap.get('s1');
  if (!surface) throw new Error('no surface');
  surface.onError.subscribe((error) => void errors.push(error));
  const html = drawRoot(surface);
  return { processor, surface, actions, errors, html };
}

describe('AgulForm on an A2UI surface', () => {
  it('draws the fields from the schema, with title and submit label', () => {
    const { html, errors } = setup(goodForm);
    expect(html).toContain('data-testid="agul-a2ui-form"');
    expect(html).toContain('data-state="form"');
    expect(html).toContain('New order');
    expect(html).toContain('Customer name');
    expect(html).toContain('Quantity');
    expect(html).toContain('Size');
    expect(html).toContain('Place order');
    expect(errors).toEqual([]);
  });

  it('starts from the values in the data model', () => {
    const { html } = setup(goodForm, { name: 'Ann Lee', quantity: 3 });
    expect(html).toContain('value="Ann Lee"');
    expect(html).toContain('value="3"');
  });

  it('reads title and submit label from data bindings', () => {
    const bound = form({ schema: orderSchema, title: { '@path': '/order/heading' }, value: { '@path': '/order' }, action: { event: { name: 'x' } } });
    const { html } = setup(bound, { heading: 'Edit order 42' });
    expect(html).toContain('Edit order 42');
    expect(html).toContain('Submit');
  });
});

describe('AgulForm hostile input', () => {
  it('shows an alert for a schema that is deep, huge or has __proto__ keys, and does not pollute', () => {
    let deep: Record<string, unknown> = { type: 'string' };
    for (let i = 0; i < 50; i++) deep = { type: 'object', properties: { inner: deep } };
    const huge = { type: 'object', properties: Object.fromEntries(Array.from({ length: 5000 }, (_, i) => [`f${i}`, { type: 'string', title: `Field ${i}` }])) };
    const proto = JSON.parse('{"type":"object","properties":{"__proto__":{"type":"string","title":"Sneaky"},"ok":{"type":"string","title":"Fine"}}}');

    const nested = setup(form({ schema: { type: 'object', properties: { top: deep } }, value: { '@path': '/order' }, action: { event: { name: 'x' } } }));
    expect(nested.html).toContain('agul-a2ui-form');

    const big = setup(form({ schema: huge, value: { '@path': '/order' }, action: { event: { name: 'x' } } }));
    expect(big.html).toContain('Field 199');
    expect(big.html).not.toContain('Field 200');

    const sneaky = setup(form({ schema: proto, value: { '@path': '/order' }, action: { event: { name: 'x' } } }));
    expect(sneaky.html).toContain('Fine');
    expect(({} as Record<string, unknown>).type).toBeUndefined();
  });

  it('shows an alert when no field can be drawn, or the binding is missing', () => {
    const empty = setup(form({ schema: { properties: { a: null, b: 5 } }, value: { '@path': '/order' }, action: { event: { name: 'x' } } }));
    expect(empty.html).toContain('data-state="error"');
    expect(empty.html).toContain('cannot draw');
    const unbound = setup(form({ schema: orderSchema, value: { '@path': '' }, action: { event: { name: 'x' } } }));
    expect(unbound.html).toContain('data-state="error"');
    expect(unbound.html).toContain('needs `value`');
  });

  it('rejects a non-object schema or a missing action at the protocol, without a crash', () => {
    const scalar = setup(form({ schema: 'not a schema', value: { '@path': '/order' }, action: { event: { name: 'x' } } }));
    expect(JSON.stringify(scalar.errors)).toContain('VALIDATION_FAILED');
    const noAction = setup(form({ schema: orderSchema, value: { '@path': '/order' } }));
    expect(JSON.stringify(noAction.errors)).toContain('action');
  });
});

describe('AgulForm submit', () => {
  const contextOf = (surface: ReturnType<typeof setup>['surface']) => new ComponentContext(surface, 'root');

  it('writes the values to the data model and sends them with the action', async () => {
    const { surface, actions } = setup(goodForm, { name: 'Ann' });
    const { submitAgulForm } = await import('./submit.js');
    const raw = surface.componentsModel.get('root')?.properties as Record<string, unknown>;
    await submitAgulForm(contextOf(surface), '/order', raw.action as Record<string, unknown>, { name: 'Bob', quantity: 2, skip: undefined });
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ name: 'save_order', sourceComponentId: 'root', context: { values: { name: 'Bob', quantity: 2 }, name: 'Bob' } });
    expect(surface.dataModel.get('/order')).toEqual({ name: 'Bob', quantity: 2 });
  });

  it('sends a fast second submit only once', async () => {
    const { surface, actions } = setup(goodForm);
    const { oncePerFlight, submitAgulForm } = await import('./submit.js');
    const raw = surface.componentsModel.get('root')?.properties as Record<string, unknown>;
    const submit = oncePerFlight((values: unknown) => submitAgulForm(contextOf(surface), '/order', raw.action as Record<string, unknown>, values));
    const [first, second] = await Promise.all([submit({ name: 'A' }), submit({ name: 'A' })]);
    expect([first, second]).toEqual([true, false]);
    expect(actions).toHaveLength(1);
    expect(await submit({ name: 'B' })).toBe(true);
    expect(actions).toHaveLength(2);
  });
});

describe('AgulForm list rows', () => {
  const schema = {
    type: 'object',
    properties: {
      rows: { type: 'array', title: 'Rows', items: { type: 'object', properties: { a: { type: 'string', title: 'Cell A' }, b: { type: 'string' } } } },
    },
  };
  const listForm = form({ schema, value: { '@path': '/order' }, action: { event: { name: 'x' } } });

  it('draws a few stored rows', () => {
    const { html } = setup(listForm, { rows: [{ a: 'one' }, { a: 'two' }] });
    expect(html).toContain('value="two"');
  });

  it('shows an alert and tells the agent instead of drawing thousands of stored rows', () => {
    const { html, errors } = setup(listForm, { rows: Array.from({ length: 5000 }, () => ({ a: 'x' })) });
    expect(html).toContain('data-state="error"');
    expect(html).toContain('too many list rows');
    expect(html).not.toContain('Cell A');
    expect(errors).toEqual([]);
  });
});
