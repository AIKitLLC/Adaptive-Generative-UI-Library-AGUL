import type { ReactNode } from 'react';
import { Card, Tag, Typography } from 'antd';
import { A2uiCard } from './A2uiCard.js';
import { AiSdkCard } from './AiSdkCard.js';
import { AssistantUiCard } from './AssistantUiCard.js';
import { CardBoundary } from './CardBoundary.js';
import { CopilotKitCard } from './CopilotKitCard.js';

interface Entry {
  id: string;
  name: string;
  entry: string;
  how: string;
  view: () => ReactNode;
}

const entries: Entry[] = [
  { id: 'ai-sdk', name: 'Vercel AI SDK', entry: '@aikitstudio/agul-react/ai-sdk', how: '<AgulToolPart part={part} addToolOutput={addToolOutput} />', view: () => <AiSdkCard /> },
  { id: 'copilotkit', name: 'CopilotKit', entry: '@aikitstudio/agul-react/copilotkit', how: 'useHumanInTheLoop(agulFormTool())', view: () => <CopilotKitCard /> },
  { id: 'assistant-ui', name: 'assistant-ui', entry: '@aikitstudio/agul-react/assistant-ui', how: 'Tools({ toolkit: agulFormToolkit() })', view: () => <AssistantUiCard /> },
  { id: 'a2ui', name: 'A2UI 1.0', entry: '@aikitstudio/agul-react/a2ui', how: "createAgulCatalog() + { component: 'AgulForm' }", view: () => <A2uiCard /> },
];

/**
 * One page with every AGUL integration drawing the same `agul_form` call.
 *
 * Why: each adapter had only unit tests, so nobody could see what a user gets, and PRs that touch an
 * adapter had nothing to screenshot. Each card holds the framework's tool-call state itself (no model,
 * no network), so the page is the same on every load and works as a fixed screenshot target.
 */
export function Gallery() {
  return (
    <main className="gallery">
      <header className="gallery__header">
        <Typography.Title level={2}>AGUL integrations</Typography.Title>
        <Typography.Paragraph type="secondary">
          The same <code>agul_form</code> tool call, drawn by each adapter. The tool calls are simulated here: no model and no network.
        </Typography.Paragraph>
      </header>
      <div className="gallery__grid">
        {entries.map(({ id, name, entry, how, view }) => (
          <Card key={id} className="gallery__card" data-testid={`gallery-${id}`} title={name} extra={<Tag>{entry}</Tag>}>
            <Typography.Paragraph className="gallery__how">
              <code>{how}</code>
            </Typography.Paragraph>
            <CardBoundary name={name}>{view()}</CardBoundary>
          </Card>
        ))}
      </div>
    </main>
  );
}
