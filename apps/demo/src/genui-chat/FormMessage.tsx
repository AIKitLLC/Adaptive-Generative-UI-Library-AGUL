import { useState } from 'react';
import { Button, Tag } from 'antd';
import { DownOutlined, UpOutlined } from '@ant-design/icons';
import type { ActionOutcome } from '@aikitstudio/agul-react';
import { AgentUi } from '../genui/AgentUi.js';
import { summarizeSteps, type Reply } from '../genui/reply.js';
import { formTitle, scenarioById } from './agent.js';

interface FormMessageProps {
  scenarioId: string;
  done: boolean;
  onConfirmed: (reply: Reply) => void;
}

const fallback: Reply = { lead: 'Done.', lines: [] };

/**
 * A form the agent sent, inside the conversation.
 * Why it folds: once confirmed, the form is only a record, and a long form would push the conversation off
 * screen. It folds to one line by itself and opens again on a tap. It stays mounted while folded, so
 * nothing typed is lost.
 */
export function FormMessage({ scenarioId, done, onConfirmed }: FormMessageProps) {
  const scenario = scenarioById(scenarioId);
  // open until confirmed, folded after; a tap overrides that until the state changes again
  const [manual, setManual] = useState<{ done: boolean; open: boolean } | null>(null);
  const open = manual && manual.done === done ? manual.open : !done;

  if (!scenario) return null;
  const title = formTitle(scenario);
  const onResult = (outcome: ActionOutcome) => onConfirmed(summarizeSteps(outcome.value) ?? fallback);

  return (
    <div className={`chat-form${open ? '' : ' chat-form--folded'}`} data-testid="chat-form" data-scenario={scenarioId}>
      <div className="chat-form__bar">
        <span className="chat-form__title">{title}</span>
        {done ? <Tag color="success">Done</Tag> : <Tag color="processing">Needs your OK</Tag>}
        <Button
          size="small"
          type="text"
          icon={open ? <UpOutlined /> : <DownOutlined />}
          onClick={() => setManual({ done, open: !open })}
          aria-expanded={open}
          data-testid="chat-form-toggle"
        >
          {open ? 'Hide' : 'Show'}
        </Button>
      </div>
      <div className="chat-form__body" hidden={!open}>
        <AgentUi scenario={scenario} onResult={onResult} />
      </div>
    </div>
  );
}
