import React from 'react';
import { Form, Input, InputNumber, Select, Switch, type FormItemProps } from 'antd';
import type { SchemaObject } from '@aikitstudio/agul-core';
import { resolveFieldPlugin } from '../../plugins/registry.js';
import type { AgulFieldPlugin } from '../../plugins/types.js';

type NamePath = (string | number)[];

const SYSTEM_FIELDS = new Set(['id', '_id', 'createdAt', 'updatedAt', 'created_at', 'updated_at']);
const FIELDSET_STYLE: React.CSSProperties = {
  border: '1px solid #f0f0f0',
  borderRadius: 8,
  padding: '8px 16px',
  marginBottom: 24,
};
const LEGEND_STYLE: React.CSSProperties = { width: 'auto', fontSize: 14, padding: '0 8px', margin: 0, border: 0 };
const FULL_WIDTH_STYLE: React.CSSProperties = { width: '100%' };

function formatLabel(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^./, (char) => char.toUpperCase())
    .trim();
}

export function chatSchemaDefaults(schema: SchemaObject): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  if (!schema.properties) return defaults;
  for (const [key, prop] of Object.entries(schema.properties)) {
    if (prop.readOnly || SYSTEM_FIELDS.has(key)) continue;
    if (prop.default !== undefined) {
      defaults[key] = prop.default;
    } else if ((prop.type === 'object' || prop.properties) && prop.properties) {
      const nested = chatSchemaDefaults(prop);
      if (Object.keys(nested).length > 0) defaults[key] = nested;
    }
  }
  return defaults;
}

interface RenderOptions {
  schemas: Record<string, SchemaObject>;
  plugins: AgulFieldPlugin[];
  topLevel: boolean;
}

function constraintRules(schema: SchemaObject, label: string): NonNullable<FormItemProps['rules']> {
  const rules: NonNullable<FormItemProps['rules']> = [];
  const { type: t, minLength, maxLength, minimum, maximum, minItems, maxItems, format } = schema;
  if (t === 'string' || (!t && (minLength !== undefined || maxLength !== undefined))) {
    if (minLength !== undefined) rules.push({ min: minLength, message: `${label} needs at least ${minLength} characters` });
    if (maxLength !== undefined) rules.push({ max: maxLength, message: `${label} can have at most ${maxLength} characters` });
  }
  if (t === 'integer' || t === 'number') {
    if (minimum !== undefined) rules.push({ type: 'number', min: minimum, message: `${label} must be at least ${minimum}` });
    if (maximum !== undefined) rules.push({ type: 'number', max: maximum, message: `${label} must be at most ${maximum}` });
  }
  if (t === 'array') {
    if (minItems !== undefined) rules.push({ type: 'array', min: minItems, message: `Pick at least ${minItems}` });
    if (maxItems !== undefined) rules.push({ type: 'array', max: maxItems, message: `Pick at most ${maxItems}` });
  }
  if (format === 'email') rules.push({ type: 'email', message: 'Please enter a valid email' });
  if (format === 'uri' || format === 'url') rules.push({ type: 'url', message: 'Please enter a valid URL' });
  return rules;
}

function renderControl(schema: SchemaObject, name: string, label: string): React.ReactNode {
  const enumOptions = (values: unknown[]) => values.map((value) => ({ label: String(value), value }));
  const enter = `Enter ${label}`;
  const select = `Select ${label}`;
  switch (schema.type) {
    case 'integer':
    case 'number':
      return (
        <InputNumber
          style={FULL_WIDTH_STYLE}
          placeholder={enter}
          precision={schema.type === 'integer' ? 0 : undefined}
          min={schema.minimum}
          max={schema.maximum}
        />
      );
    case 'boolean':
      return <Switch aria-label={label} />;
    case 'array':
      return schema.items?.enum ? (
        <Select mode="multiple" placeholder={select} options={enumOptions(schema.items.enum)} />
      ) : (
        <Select mode="tags" placeholder={enter} open={false} />
      );
  }
  if (schema.enum) return <Select placeholder={select} options={enumOptions(schema.enum)} />;
  if (/description|comment|notes?|bio|body|content/i.test(name)) {
    return <Input.TextArea rows={4} placeholder={enter} />;
  }
  if (schema.format === 'password' || schema.writeOnly) return <Input.Password placeholder={enter} autoComplete="new-password" />;
  return <Input placeholder={enter} maxLength={schema.maxLength} showCount={!!schema.maxLength && schema.maxLength <= 500} />;
}

function renderField(namePath: NamePath, schema: SchemaObject, required: boolean, options: RenderOptions): React.ReactNode {
  const name = String(namePath[namePath.length - 1]);
  const label = schema.title?.trim() || formatLabel(name);
  const key = namePath.join('.');
  const parent = namePath[namePath.length - 2];

  if (options.topLevel) {
    const context = { name, schema, label, required, schemas: options.schemas };
    const plugin = resolveFieldPlugin(options.plugins, context);
    if (plugin) return <React.Fragment key={key}>{plugin.render(context)}</React.Fragment>;
  }

  if (schema.type === 'object' || schema.properties) {
    if (!schema.properties) return null;
    return (
      <fieldset key={key} style={FIELDSET_STYLE}>
        <legend style={LEGEND_STYLE}>{label}</legend>
        {renderObjectFields(schema, namePath, { ...options, topLevel: false })}
      </fieldset>
    );
  }

  const requiredRule = required && schema.type !== 'boolean' ? [{ required: true, message: `Please input ${label}` }] : [];
  return (
    <Form.Item
      key={key}
      name={namePath}
      label={typeof parent === 'string' ? `${formatLabel(parent)} ${label.toLowerCase()}` : label}
      tooltip={schema.description}
      rules={[...requiredRule, ...constraintRules(schema, label)]}
      valuePropName={schema.type === 'boolean' ? 'checked' : undefined}
    >
      {renderControl(schema, name, label)}
    </Form.Item>
  );
}

function renderObjectFields(schema: SchemaObject, prefix: NamePath, options: RenderOptions): React.ReactNode[] {
  if (!schema.properties) return [];
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties)
    .filter(([key, prop]) => !prop.readOnly && !SYSTEM_FIELDS.has(key))
    .map(([key, prop]) => renderField([...prefix, key], prop, required.has(key), options));
}

/**
 * Lightweight settings-field renderer dedicated to `ChatView` so standalone chat bundles
 * do not pull `FormView` (`react-router-dom`, `swr`, `axios`, `dayjs`, `@aikitstudio/agul-core`).
 */
export function renderChatSettingsFields(
  schema: SchemaObject,
  options: { schemas: Record<string, SchemaObject>; plugins: AgulFieldPlugin[] },
): React.ReactNode[] {
  return renderObjectFields(schema, [], { ...options, topLevel: true });
}
