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
  if (schema.type === 'string' || (!schema.type && (schema.minLength !== undefined || schema.maxLength !== undefined))) {
    if (schema.minLength !== undefined) rules.push({ min: schema.minLength, message: `${label} needs at least ${schema.minLength} characters` });
    if (schema.maxLength !== undefined) rules.push({ max: schema.maxLength, message: `${label} can have at most ${schema.maxLength} characters` });
  }
  if (schema.type === 'integer' || schema.type === 'number') {
    if (schema.minimum !== undefined) rules.push({ type: 'number', min: schema.minimum, message: `${label} must be at least ${schema.minimum}` });
    if (schema.maximum !== undefined) rules.push({ type: 'number', max: schema.maximum, message: `${label} must be at most ${schema.maximum}` });
  }
  if (schema.type === 'array') {
    if (schema.minItems !== undefined) rules.push({ type: 'array', min: schema.minItems, message: `Pick at least ${schema.minItems}` });
    if (schema.maxItems !== undefined) rules.push({ type: 'array', max: schema.maxItems, message: `Pick at most ${schema.maxItems}` });
  }
  if (schema.format === 'email') rules.push({ type: 'email', message: 'Please enter a valid email' });
  if (schema.format === 'uri' || schema.format === 'url') rules.push({ type: 'url', message: 'Please enter a valid URL' });
  return rules;
}

function renderControl(schema: SchemaObject, name: string, label: string): React.ReactNode {
  const enumOptions = (values: unknown[]) => values.map((value) => ({ label: String(value), value }));
  switch (schema.type) {
    case 'integer':
    case 'number':
      return (
        <InputNumber
          style={FULL_WIDTH_STYLE}
          placeholder={`Enter ${label}`}
          precision={schema.type === 'integer' ? 0 : undefined}
          min={schema.minimum}
          max={schema.maximum}
        />
      );
    case 'boolean':
      return <Switch aria-label={label} />;
    case 'array':
      return schema.items?.enum ? (
        <Select mode="multiple" placeholder={`Select ${label}`} options={enumOptions(schema.items.enum)} />
      ) : (
        <Select mode="tags" placeholder={`Enter ${label}`} open={false} />
      );
  }
  if (schema.enum) return <Select placeholder={`Select ${label}`} options={enumOptions(schema.enum)} />;
  if (/description|comment|notes?|bio|body|content/i.test(name)) {
    return <Input.TextArea rows={4} placeholder={`Enter ${label}`} />;
  }
  if (schema.format === 'password' || schema.writeOnly) return <Input.Password placeholder={`Enter ${label}`} autoComplete="new-password" />;
  return <Input placeholder={`Enter ${label}`} maxLength={schema.maxLength} showCount={!!schema.maxLength && schema.maxLength <= 500} />;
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
