import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import { createMessageTree, getActivePath } from '@aikitstudio/agul-chat/tree';
import { tokenizeCode } from '@aikitstudio/agul-highlight';
import { applyJsonPatch } from '@aikitstudio/agul-patch';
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
const patchedState = applyJsonPatch({ ready: false }, [{ op: 'replace', path: '/ready', value: true }]);
const sampleTokens = tokenizeCode('export const ok = true;', 'ts');
const sampleTree = getActivePath(createMessageTree([]));
void patchedState;
void sampleTokens;
void sampleTree;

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
