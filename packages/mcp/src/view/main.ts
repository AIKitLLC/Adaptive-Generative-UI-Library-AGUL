/// <reference lib="dom" />
/**
 * Browser entry of the MCP Apps view (ui://agul/view.html).
 * Bundled into one HTML file by scripts/build-view.mjs; never imported by the server.
 */
import { App, applyDocumentTheme, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { renderViewDom } from './render.js';

const root = document.getElementById('root');
const app = new App({ name: 'agul-view', version: '0.2.0' });

function setMutedStatus(message: string): void {
  if (!root) return;
  const p = document.createElement('p');
  p.className = 'muted';
  p.textContent = message;
  root.replaceChildren(p);
}

function applyHostContext(): void {
  const context = app.getHostContext();
  if (context?.theme) applyDocumentTheme(context.theme);
  if (context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
}

app.ontoolinput = () => {
  setMutedStatus('Generating UI…');
};

app.ontoolresult = (result) => {
  if (!root) return;
  if (result.isError) {
    setMutedStatus('AGUL could not generate a UI for this spec.');
    return;
  }
  root.replaceChildren(renderViewDom(document, result.structuredContent));
};

app.onhostcontextchanged = applyHostContext;

void app.connect().then(applyHostContext);
