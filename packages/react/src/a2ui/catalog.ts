/**
 * Builds an A2UI catalog that holds `AgulForm`, alone or next to other components.
 *
 * Why a helper: a surface renders only components of the catalog its `createSurface` names. A host
 * that wants `AgulForm` beside the basic catalog's `Text` and `Button` must put them in one catalog
 * under its own id, and keep the basic catalog's theme and definitions; `base` does that with
 * `Catalog.derive`.
 */
import { Catalog, type FunctionImplementation } from '@a2ui/web_core/v1_0';
import type { ReactCatalogComponent } from '@a2ui/react';
import { AGUL_CATALOG_ID, AGUL_FORM_COMPONENT } from './api.js';
import { AgulForm } from './AgulForm.js';

export interface AgulCatalogOptions {
  /** Catalog id an agent puts in `createSurface.catalogId`. Default `AGUL_CATALOG_ID`; give your own when you add components. */
  id?: string;
  /** A catalog to extend, such as `basicCatalog` from `@a2ui/web_core/catalogs/basic/v1`. Its components, functions and theme are kept. */
  base?: Catalog<ReactCatalogComponent>;
  /** More component implementations to add. */
  components?: readonly ReactCatalogComponent[];
  /** More function implementations to add. */
  functions?: readonly FunctionImplementation[];
}

/** A2UI 1.0 catalog with `AgulForm`, for `new MessageProcessor([catalog])`. */
export function createAgulCatalog(options: AgulCatalogOptions = {}): Catalog<ReactCatalogComponent> {
  const { id = AGUL_CATALOG_ID, base, components = [], functions = [] } = options;
  if (base) {
    return base.derive({
      catalogId: id,
      components: [...base.components.keys(), AgulForm, ...components],
      functions: [...base.functions.keys(), ...functions],
    }) as Catalog<ReactCatalogComponent>;
  }
  return new Catalog<ReactCatalogComponent>(id, '1.0', [AgulForm, ...components], [...functions]);
}

/**
 * The JSON Schema definition of `AgulForm`, as a catalog document lists it under `components`.
 * Put it in the agent's prompt or catalog so it knows the props.
 */
export function agulFormDefinition(): Record<string, unknown> {
  const document = createAgulCatalog().toJson() as { components?: Record<string, Record<string, unknown>> };
  return document.components?.[AGUL_FORM_COMPONENT] ?? {};
}
