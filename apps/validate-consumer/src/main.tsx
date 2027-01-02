import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { AGULRenderer } from '@aikitstudio/agul-react';
import {
  Callout,
  createAgulThemeVars,
  InfoCard,
  MarkdownContent,
  MessageActions,
  PromptChips,
  readInfoCard,
  ThoughtChain,
} from '@aikitstudio/agul-react/primitives';
import petstore from './petstore.json';

const welcomeCard = readInfoCard({
  title: 'Petstore Admin',
  items: [{ title: 'Ready', body: 'Open /admin to inspect generated views.' }],
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={
            <div style={createAgulThemeVars('light')}>
              <Link to="/admin">Open admin</Link>
              <InfoCard card={welcomeCard} />
              <Callout tone="info" title="Zero-antd Primitives">
                <MarkdownContent text="Streaming **SWAR WASM** markdown." done />
              </Callout>
              <ThoughtChain steps={[{ id: '1', title: 'Loaded spec', status: 'done' }]} />
              <PromptChips suggestions={[{ label: 'List pets' }]} onSelect={() => {}} />
              <MessageActions copyText="Petstore Admin" onFeedback={() => {}} />
            </div>
          }
        />
        <Route
          path="/admin/*"
          element={<AGULRenderer spec={petstore} baseUrl="https://petstore.swagger.io/v2" />}
        />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
);
