# Spec extensions

AGUL reads a small set of `x-agul-*` vendor extensions from the OpenAPI document. They are optional: every one
has a fallback, and an invalid value is ignored instead of breaking the page.

Most extensions live on an **operation**, a **schema** (object, property or array `items`) or the **document
root**. The table gives the short form; each section below has a YAML example.

| Extension | Where | Accepted values | What it changes | When absent | Source |
|---|---|---|---|---|---|
| `x-agul-view` | operation | `crud`, `action`, `chat`, `hidden`; `flow` for the flow planner | The kind of page the operation gets | Built-in rules: chat detection for a streaming or chat-named operation, then CRUD wiring, then an action page | [`decisions.ts`](../packages/core/src/decisions.ts) |
| `x-agul-chat` | operation | object: `messageField` (required), `historyField`, `sessionField`, `replyPath` | Which body fields carry the message, the history, the conversation id, and where the reply text is | Chat is detected from the operation; no field mapping is assumed | [`decisions.ts`](../packages/core/src/decisions.ts) |
| `x-agul-stream` | operation | `sse`, `ndjson`, `text`, `none`, `ag-ui`, `ai-sdk` | How a streaming reply is read | AI SDK header, then the response content type | [`stream-format.ts`](../packages/core/src/stream-format.ts) |
| `x-agul-display` | schema, property | `text`, `number`, `currency`, `percent`, `date`, `datetime`, `status`, `boolean`, `email`, `url`, `image`, `tags`, `json`; or `{ kind, currency, scale }` | How a value is formatted | `format`, then the field name, then the value | [`display.ts`](../packages/core/src/display.ts) |
| `x-agul-present` | row schema, record schema | row: `cards`, `timeline`, `table`; record: `stats`, `record` | The presentation of a list or a record | The planner picks from the shape of the data | [`present.ts`](../packages/core/src/present.ts) |
| `x-agul-widget` | schema, property | `choice-cards`, `score-meter`, `progress-xp`; a host plugin can match any other string | Which field widget draws the value. The three built-ins need `gameWidgetPlugins` in the renderer's `plugins` prop | The control for the schema `type`/`format` | [`registry.ts`](../packages/react/src/plugins/registry.ts), [`game-widgets.tsx`](../packages/react/src/plugins/game-widgets.tsx) |
| `x-agul-choices` | property (enum), or `items` of an array | array of `{ value, label, description?, icon? }` | Labels, descriptions and icons for the options | The enum values, each labelled with its own text | [`widgets.ts`](../packages/core/src/widgets.ts) |
| `x-agul-submit` | action operation | string | Text of the submit button | `Run` | [`decisions.ts`](../packages/core/src/decisions.ts) |
| `x-agul-flow` | operation, with `x-agul-view: flow` | object: `id`, `role` (`start` or `answer`), `stepPath` | Pairs the start and answer operations of a server-driven flow | The operation is not part of a flow | [`flow.ts`](../packages/core/src/flow.ts) |
| `x-agul-layout` | object schema | `wizard` | Draws the object as a wizard instead of a flat form | A flat form | [`schema-extensions.ts`](../packages/react/src/plugins/schema-extensions.ts) |
| `x-agul-steps` | object schema, with `x-agul-layout: wizard` | array of `{ title, fields: [name], description? }` | The steps of the wizard and the fields in each step | No wizard; the layout value alone does nothing | [`schema-extensions.ts`](../packages/react/src/plugins/schema-extensions.ts) |
| `x-agul-levels` | numeric schema, with `x-agul-widget: progress-xp` | array of `{ at: number, label: string }` | The level reached and the next level for an XP bar | No level labels, only the percentage | [`widgets.ts`](../packages/core/src/widgets.ts) |
| `x-agul-bands` | numeric schema, with `x-agul-widget: score-meter` | array of `{ min: number, label: string, tone?: positive\|neutral\|attention }` | The band label and tone for a score | No band label | [`widgets.ts`](../packages/core/src/widgets.ts) |
| `x-agul-roles` | operation | string or array of strings | Roles that may use the operation (any one is enough) | No role requirement | [`security.ts`](../packages/core/src/security.ts) |
| `x-agul-authorities` | operation | string or array of strings | Alias of `x-agul-roles`; roles win when both are set | No role requirement | [`security.ts`](../packages/core/src/security.ts) |
| `x-agul-app` | schema, demo only | object: `{ name, icon }` | The app tile in the demo scenario | Demo tile named `App` with a `•` icon | [`apps/demo/src/genui/AppStep.tsx`](../apps/demo/src/genui/AppStep.tsx) |

`x-agul-app` is the one name that is not read by the library: only the demo reads it. It is listed here so a
spec author does not have to guess.

## Pages and chat

```yaml
paths:
  /pets:
    get:
      operationId: listPets
      x-agul-view: crud          # crud | action | chat | hidden
  /pets/search:
    post:
      operationId: searchPets
      x-agul-view: action
      x-agul-submit: Find pets   # button text on action pages, default "Run"
  /chat:
    post:
      operationId: sendMessage
      x-agul-view: chat
      x-agul-stream: sse         # sse | ndjson | text | none | ag-ui | ai-sdk
      x-agul-chat:
        messageField: message
        historyField: history
        sessionField: conversationId
        replyPath: reply.text
```

`x-agul-chat` is merged over the binding detected from the operation (`{ ...detected, ...x-agul-chat }`), so
`historyField`, `sessionField` and `replyPath` apply even when `messageField` is omitted. A missing key keeps the
detected `messageField`; an empty string replaces it. The result is used when `messageField` is truthy; otherwise
an operation pinned to `chat` becomes an action page. The override is not validated, so a non-string value such
as `messageField: 3` is kept. `x-agul-stream` accepts only the listed values; an unknown value is ignored, then the AI SDK response
header and the response content type decide.

## Display and presentation

```yaml
components:
  schemas:
    Invoice:
      type: object
      x-agul-present: record     # stats | cards | timeline | table | record
      properties:
        total:
          type: number
          x-agul-display: currency
        taxRate:
          type: number
          x-agul-display:
            kind: percent
            scale: fraction      # 0.19 shows as 19%
        issued:
          type: string
          format: date
```

`x-agul-display` on a property wins over `format` and over the field name. `currency` is uppercased; `scale` is
`fraction` or `percent`, and any other value is ignored.

The planner keeps `stats` and `record` apart, but the React `DetailView` only reads the metrics, so the two pins
draw the same detail page today. Headless hosts still receive the distinction.

## Field widgets

```yaml
components:
  schemas:
    Dinner:
      type: object
      properties:
        main:
          type: string
          enum: [pasta, curry, soup]
          x-agul-widget: choice-cards
          x-agul-choices:
            - { value: pasta, label: Pasta, description: Ten minutes, icon: pasta }
            - { value: curry, label: Curry }
            - { value: soup, label: Soup }
        energy:
          type: number
          minimum: 0
          maximum: 100
          x-agul-widget: progress-xp
          x-agul-levels:
            - { at: 0, label: Rookie }
            - { at: 50, label: Regular }
            - { at: 90, label: Legend }
        score:
          type: number
          minimum: 0
          maximum: 100
          x-agul-widget: score-meter
          x-agul-bands:
            - { min: 0, label: Low, tone: attention }
            - { min: 60, label: Good, tone: neutral }
            - { min: 85, label: Great, tone: positive }
```

A valid declared list **replaces** the enum options: add every value the user may pick. A declared choice outside
the property's `enum` is dropped, because the server would reject it; if no choice is valid, the enum values are
used. `x-agul-levels` is sorted by `at`, and `x-agul-bands` uses the highest `min` the score reaches.

The three built-in widgets are not registered by default: pass `gameWidgetPlugins` to the renderer, or the field
falls back to the control for its `type`/`format`.

```tsx
import { AGULRenderer, gameWidgetPlugins } from '@aikitstudio/agul-react';

<AGULRenderer specUrl="/openapi.json" plugins={gameWidgetPlugins} />
```

## Wizards

```yaml
components:
  schemas:
    Signup:
      type: object
      x-agul-layout: wizard
      x-agul-steps:
        - title: Account
          fields: [email, password]
        - title: Profile
          description: Shown to other people
          fields: [name, avatar]
      properties:
        email: { type: string, format: email }
        password: { type: string }
        name: { type: string }
        avatar: { type: string }
```

`x-agul-layout: wizard` is used when at least one step survives: each step needs a string `title` and at least
one field name in `fields`. A step with `fields: [email]` but no title is dropped; if no step survives, the form
stays flat. The field names are not checked against the schema, so check them yourself: a step that lists
only unknown names is kept and draws an empty wizard, which hides the real fields.

## Flows

```yaml
paths:
  /survey:
    post:
      operationId: startSurvey
      x-agul-view: flow
      x-agul-flow: { id: survey, role: start }
  /survey/answer:
    post:
      operationId: answerSurvey
      x-agul-view: flow
      x-agul-flow: { id: survey, role: answer, stepPath: step }
```

A flow needs one `start` and one `answer` operation with the same `id`; an unpaired operation is skipped. The
planner and the headless bindings live in `@aikitstudio/agul-core` and `@aikitstudio/agul-react/headless`; the
current React renderer does not draw flows yet.

## Access

```yaml
paths:
  /admin/users:
    get:
      operationId: listUsers
      x-agul-roles: [admin, owner]      # any one is enough
      # x-agul-authorities is an alias; x-agul-roles wins when both are set
```

Roles are checked against the grants the host passes to the renderer. When the host knows nothing about the
user, every operation is allowed and the API stays the real gatekeeper.
