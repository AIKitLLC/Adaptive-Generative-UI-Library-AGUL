// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from 'vite-plus/test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { App } from 'antd';
import type { Resource, SchemaObject } from '@aikitstudio/agul-core';
import { AgulRuntimeProvider, type AgulRuntime } from '../runtime.js';
import { FormView, schemaDefaults } from './FormView.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const swrState: { data: unknown; isLoading: boolean } = {
  data: undefined,
  isLoading: false,
};

vi.mock('swr', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    default: () => ({
      data: swrState.data,
      isLoading: swrState.isLoading,
      error: undefined,
      mutate: async () => undefined,
    }),
    useSWRConfig: () => ({
      mutate: async () => undefined,
    }),
  };
});

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = undefined;
  host = undefined;
});

const stubRuntime = {
  baseUrl: 'https://api.example.test',
  schemas: {},
  http: {
    request: async () => ({ data: { id: 99 } }),
  } as unknown as AgulRuntime['http'],
  fetch: globalThis.fetch,
  routeBase: '',
  resources: [],
} satisfies AgulRuntime;

const petFormSchema: SchemaObject = {
  type: 'object',
  required: ['name', 'code', 'age'],
  properties: {
    id: { type: 'integer' },
    createdAt: { type: 'string' },
    serverToken: { type: 'string', readOnly: true },
    name: { type: 'string', minLength: 3, maxLength: 20, default: 'Milo' },
    code: { type: 'string', pattern: '^[A-Z]{2}-[0-9]{3}$' },
    age: { type: 'integer', minimum: 1, maximum: 30, default: 2 },
    vaccinated: { type: 'boolean' },
    owner: {
      type: 'object',
      properties: {
        email: { type: 'string', format: 'email', default: 'owner@example.test' },
        city: { type: 'string' },
      },
    },
    vaccines: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', default: 'Rabies' },
          dose: { type: 'integer', default: 1 },
        },
      },
    },
  },
};

function makeResource(schema: SchemaObject | null = petFormSchema): Resource {
  const resolvedSchema = schema ?? undefined;
  return {
    key: 'pets',
    tag: 'pets',
    label: 'Pet',
    idParam: 'id',
    detail: { method: 'get', apiEndpoint: '/pets/{id}', operationId: 'getPet' },
    create: { method: 'post', apiEndpoint: '/pets', operationId: 'createPet', schema: resolvedSchema },
    update: { method: 'put', apiEndpoint: '/pets/{id}', operationId: 'updatePet', schema: resolvedSchema },
    paths: {
      list: '/pets',
      detail: '/pets/:id',
      create: '/pets/new',
      edit: '/pets/:id/edit',
    },
  };
}

function renderFormMarkup(
  resource: Resource,
  mode: 'create' | 'edit',
  swr: { data?: unknown; isLoading?: boolean } = {},
): string {
  swrState.data = swr.data;
  swrState.isLoading = swr.isLoading ?? false;
  const entry = mode === 'edit' ? '/pets/7/edit' : '/pets/new';
  const path = mode === 'edit' ? '/pets/:id/edit' : '/pets/new';
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[entry]}>
      <App>
        <AgulRuntimeProvider value={stubRuntime}>
          <Routes>
            <Route path={path} element={<FormView resource={resource} mode={mode} />} />
          </Routes>
        </AgulRuntimeProvider>
      </App>
    </MemoryRouter>,
  );
}

function mountForm(
  resource: Resource,
  mode: 'create' | 'edit',
  options: { data?: unknown; isLoading?: boolean; locationState?: unknown } = {},
) {
  swrState.data = options.data;
  swrState.isLoading = options.isLoading ?? false;
  const pathname = mode === 'edit' ? '/pets/7/edit' : '/pets/new';
  const path = mode === 'edit' ? '/pets/:id/edit' : '/pets/new';
  const initialEntry = options.locationState ? { pathname, state: options.locationState } : pathname;

  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root!.render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <App>
          <AgulRuntimeProvider value={stubRuntime}>
            <Routes>
              <Route path={path} element={<FormView resource={resource} mode={mode} />} />
            </Routes>
          </AgulRuntimeProvider>
        </App>
      </MemoryRouter>,
    );
  });
}

function setInputValue(el: HTMLInputElement, value: string) {
  const proto = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  proto?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

function submitForm(form: HTMLFormElement, submitButton: HTMLButtonElement) {
  if (typeof form.requestSubmit === 'function') {
    form.requestSubmit(submitButton);
  } else {
    submitButton.click();
  }
}

async function waitForText(container: HTMLElement, needle: string, timeoutMs = 1500): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (container.textContent?.includes(needle)) return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
  }
}

async function flushValidation() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60));
  });
}

describe('FormView (Issue #62)', () => {
  it('computes nested schemaDefaults accurately', () => {
    expect(schemaDefaults(petFormSchema)).toEqual({
      name: 'Milo',
      age: 2,
      owner: { email: 'owner@example.test' },
    });
    expect(schemaDefaults(undefined)).toEqual({});
  });

  it('omits readOnly and system fields, renders nested object fieldset, Form.List, and accessible Back button', () => {
    const html = renderFormMarkup(makeResource(), 'create');

    expect(html).toContain('data-testid="agul-form-view"');
    expect(html).toContain('aria-label="Back"');
    expect(html).toContain('aria-label="Vaccinated"');
    expect(html).toContain('data-testid="agul-form-submit"');

    // System & readOnly fields omitted
    expect(html).not.toContain('Server token');
    expect(html).not.toContain('Created at');
    expect(html).not.toContain('id="id"');

    // Nested object fieldset + legend + parent-prefixed labels
    expect(html).toContain('<fieldset');
    expect(html).toContain('<legend');
    expect(html).toContain('Owner');
    expect(html).toContain('Owner email');
    expect(html).toContain('Owner city');

    // Array-of-objects Form.List fieldset
    expect(html).toContain('data-testid="agul-form-list-vaccines"');
    expect(html).toContain('Vaccines');
    expect(html).toContain('Add vaccine');
  });

  it('renders a warning alert when the operation has no schema', () => {
    const html = renderFormMarkup(makeResource(null), 'create');
    expect(html).toContain('No Schema Available');
    expect(html).not.toContain('data-testid="agul-form-submit"');
  });

  it('enforces required, minLength, pattern, and minimum validation rules on submit', async () => {
    const validationSchema: SchemaObject = {
      type: 'object',
      required: ['name', 'code', 'age'],
      properties: {
        name: { type: 'string', minLength: 3 },
        code: { type: 'string', pattern: '^[A-Z]{2}-[0-9]{3}$' },
        age: { type: 'integer', minimum: 2 },
      },
    };
    mountForm(makeResource(validationSchema), 'create');

    const form = host!.querySelector('form') as HTMLFormElement;
    expect(form).not.toBeNull();

    // Submit empty form -> required validation errors
    const submit = host!.querySelector('[data-testid="agul-form-submit"]') as HTMLButtonElement;
    expect(submit).not.toBeNull();
    act(() => {
      submitForm(form, submit);
    });
    await waitForText(host!, 'Please input Name');
    expect(host!.textContent).toContain('Please input Name');
    expect(host!.textContent).toContain('Please input Code');
    expect(host!.textContent).toContain('Please input Age');

    // Fill invalid string values -> minLength & pattern errors
    const nameInput = host!.querySelector('input#name') as HTMLInputElement;
    const codeInput = host!.querySelector('input#code') as HTMLInputElement;
    expect(nameInput).not.toBeNull();
    expect(codeInput).not.toBeNull();

    act(() => {
      setInputValue(nameInput, 'Al');
      setInputValue(codeInput, 'bad-format');
    });
    act(() => {
      submitForm(form, submit);
    });
    await waitForText(host!, 'Name needs at least 3 characters');
    expect(host!.textContent).toContain('Name needs at least 3 characters');
    expect(host!.textContent).toContain('Code has the wrong format');

    // Remount with an out-of-range numeric initial default -> minimum & maximum constraint rules
    act(() => root?.unmount());
    host?.remove();
    const numericSchema: SchemaObject = {
      type: 'object',
      properties: {
        age: { type: 'integer', minimum: 2, default: 1 },
        score: { type: 'number', maximum: 10, default: 25 },
      },
    };
    mountForm(makeResource(numericSchema), 'create');
    const numericForm = host!.querySelector('form') as HTMLFormElement;
    const numericSubmit = host!.querySelector('[data-testid="agul-form-submit"]') as HTMLButtonElement;
    act(() => {
      submitForm(numericForm, numericSubmit);
    });
    await waitForText(host!, 'Age must be at least 2');
    expect(host!.textContent).toContain('Age must be at least 2');
    expect(host!.textContent).toContain('Score must be at most 10');
  });

  it('adds and removes array-of-objects rows inside Form.List', async () => {
    mountForm(makeResource(), 'create');

    const listFieldset = host!.querySelector('[data-testid="agul-form-list-vaccines"]') as HTMLElement;
    expect(listFieldset).not.toBeNull();
    const addBtn = Array.from(listFieldset.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add vaccine'),
    );
    expect(addBtn).toBeDefined();

    act(() => addBtn!.click());
    await flushValidation();
    expect(listFieldset.textContent).toContain('Vaccine #1');
    expect(listFieldset.textContent).toContain('(1)');

    const removeBtn = Array.from(listFieldset.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Remove'),
    );
    expect(removeBtn).toBeDefined();
    act(() => removeBtn!.click());
    await flushValidation();
    expect(listFieldset.textContent).not.toContain('Vaccine #1');
  });

  it('prefills existing record values in edit mode and shows loading skeleton while fetching', async () => {
    const skeletonHtml = renderFormMarkup(makeResource(), 'edit', { isLoading: true });
    expect(skeletonHtml).toContain('ant-skeleton');

    mountForm(makeResource(), 'edit', {
      data: {
        id: 7,
        name: 'Fluffy',
        code: 'PT-007',
        age: 5,
        owner: { email: 'ada@example.test', city: 'Boston' },
      },
    });
    await flushValidation();

    const nameInput = host!.querySelector('input#name') as HTMLInputElement;
    const codeInput = host!.querySelector('input#code') as HTMLInputElement;
    const submitBtn = host!.querySelector('[data-testid="agul-form-submit"]') as HTMLButtonElement;
    expect(nameInput.value).toBe('Fluffy');
    expect(codeInput.value).toBe('PT-007');
    expect(submitBtn.textContent).toContain('Update');
  });
});
