# Build your first admin app in a few minutes

This tutorial starts from an empty folder and ends with an admin UI for the public Swagger
Petstore API. You do not write a form or a table: AGUL reads the OpenAPI document and builds
the pages.

The steps were followed in a fresh folder on 2026-12-09 with Node.js 24.22.1, npm 11.19.1,
Vite 8.4.2, React 19.3.1 and `@aikitstudio/agul-react` 0.1.0.

## 1. Create a Vite + React + TypeScript app

```bash
npm create vite@latest agul-admin -- --template react-ts
cd agul-admin
npm install
```

## 2. Install AGUL and its peer dependencies

```bash
npm install @aikitstudio/agul-react@0.1.0 react-router-dom antd @ant-design/icons axios dayjs swr
```

`react` and `react-dom` are already in the Vite template. The other packages are the peer
dependencies listed in the [Install section](../README.md#install).

## 3. Mount the renderer under `/admin/*`

Replace `src/App.tsx` with this file:

```tsx
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom'
import { AGULRenderer } from '@aikitstudio/agul-react'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Link to="/admin">Open admin</Link>} />
        <Route
          path="/admin/*"
          element={
            <AGULRenderer
              specUrl="https://petstore.swagger.io/v2/swagger.json"
              baseUrl="https://petstore.swagger.io/v2"
            />
          }
        />
      </Routes>
    </BrowserRouter>
  )
}
```

The splat route is important: AGUL keeps its links under `/admin`, so it must render inside a
router that owns that prefix. The same layout is used by
[`apps/validate-consumer/src/main.tsx`](../apps/validate-consumer/src/main.tsx).

Remove the Vite welcome styles so they do not sit on top of the admin UI:

```bash
rm src/App.css
```

Then delete the `import './index.css'` line from `src/main.tsx`.

You can also pass a spec object instead of a URL: `spec={petstore}` after
`import petstore from './petstore.json'`.

## 4. Run it

```bash
npm run dev
```

Open <http://localhost:5173/admin>. The Petstore document has three tags, and the sidebar shows
one group for each: **Pet**, **Store** and **User**.

The hosted Petstore is a shared public demo: pets you create or delete are visible to everyone,
and its data can be reset at any time. Do not enter real data.

- **pet** opens a table of pets from `GET /pet/findByStatus`. **Create New** opens a form built
  from the `Pet` schema. A row opens the detail page, with **Edit** and **Delete** actions. A few Petstore operations use
  `formData`/multipart bodies (`POST /pet/{petId}` and `POST /pet/{petId}/uploadImage`). AGUL sends
  JSON today, so those action forms fail; that is a known gap, not a broken setup.
- **store** shows `GET /store/inventory` as a key/value page, plus the order operations as
  action forms.
- **user** has the login, logout and user operations as action forms.

Every page is generated from the spec. To use your own API, change `specUrl` and `baseUrl`.
The spec can be JSON or YAML.

The Petstore API allows browser requests. If your API does not send CORS headers, set
`baseUrl` to a same-origin proxy, or give the renderer a `proxyUrl` (for example
`proxyUrl="/proxy/"`). See [`real-world-coverage.md`](./real-world-coverage.md).

## 5. Next steps

- **Sign-in:** [`auth.md`](./auth.md) shows how `securitySchemes` become a sign-in dialog, and
  how operations the user may not call are hidden.
- **Page kinds:** [`ui-decisions.md`](./ui-decisions.md) explains `x-agul-view` and the optional
  decision provider that chooses between list, detail, action and chat pages.
- **Every extension:** [`extensions.md`](./extensions.md) lists all `x-agul-*` keys with
  examples.
- **Limits and coverage:** [`real-world-coverage.md`](./real-world-coverage.md) reports results
  on 19 public APIs and the known gaps.

## Check the build

```bash
npm run build
```

Vite reports a large chunk because antd and AGUL are bundled together. That is expected for a
first app; use a dynamic import or a manual chunk if the bundle size matters to you.
