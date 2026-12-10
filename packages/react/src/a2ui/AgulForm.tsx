/**
 * `AgulForm` for A2UI: a whole form from one JSON Schema, drawn with AGUL's form renderer.
 *
 * Why: the A2UI basic catalog has single inputs (`TextField`, `CheckBox`...), so an agent that needs
 * a CRUD form must lay out every field, bind each one and add a button. With `AgulForm` it sends one
 * component with a schema, a `value` binding and an `action`, and gets the submitted object back.
 * It is binderless so the JSON Schema is read as plain data, never as A2UI bindings.
 */
import { createBinderlessComponentImplementation } from '@a2ui/react';
import { AgulFormApi } from './api.js';
import { AgulFormRender } from './AgulFormView.js';

/** The React implementation of `AgulForm`, to put in a catalog (see `createAgulCatalog`). */
export const AgulForm = createBinderlessComponentImplementation(AgulFormApi, AgulFormRender);
