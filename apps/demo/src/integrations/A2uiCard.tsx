import { useMemo, useState } from 'react';
import { Typography } from 'antd';
import { A2uiSurface } from '@a2ui/react';
import { MessageProcessor } from '@a2ui/web_core/v1_0';
import { AGUL_CATALOG_ID, createAgulCatalog } from '@aikitstudio/agul-react/a2ui';
import { sampleAnswer, sampleFormCall, startAnswered } from './sample.js';

/**
 * A2UI 1.0: an agent sends `createSurface` and `updateComponents` with an `AgulForm`, and the form's
 * action goes back as an A2UI action. Here the messages are fixed; in an app they come from the agent.
 */
export function A2uiCard() {
  // A2UI has no answered state of its own: the agent replaces the surface. `?answered` shows the values and the action instead.
  const [sent, setSent] = useState<string | undefined>(() => (startAnswered() ? JSON.stringify({ values: sampleAnswer }) : undefined));
  const surface = useMemo(() => {
    const processor = new MessageProcessor([createAgulCatalog()], (action) => setSent(JSON.stringify(action.context ?? {})));
    processor.processMessages([
      { version: '1.0', createSurface: { surfaceId: 'gallery', catalogId: AGUL_CATALOG_ID } },
      {
        version: '1.0',
        updateComponents: {
          surfaceId: 'gallery',
          components: [
            {
              id: 'root',
              component: 'AgulForm',
              ...sampleFormCall,
              value: { '@path': '/booking' },
              action: { event: { name: 'book_table', context: { values: { '@path': '/booking' } } } },
            },
          ],
        },
      },
      ...(startAnswered() ? [{ version: '1.0' as const, updateDataModel: { surfaceId: 'gallery', path: '/booking', value: sampleAnswer } }] : []),
    ]);
    return processor.model.surfacesMap.get('gallery');
  }, []);
  if (!surface) return <Typography.Text type="danger">The A2UI surface did not start.</Typography.Text>;
  return (
    <>
      <A2uiSurface surface={surface} />
      {sent ? <Typography.Paragraph className="gallery__sent">Action sent to the agent: <code>{sent}</code></Typography.Paragraph> : null}
    </>
  );
}
