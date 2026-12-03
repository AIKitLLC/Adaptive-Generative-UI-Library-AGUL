import { Button, Input } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import { SUGGESTIONS } from './agent.js';

interface ComposerProps {
  draft: string;
  busy: boolean;
  showSuggestions: boolean;
  onDraft: (text: string) => void;
  onSend: (text: string) => void;
}

/** Where the user types. Enter sends, Shift+Enter adds a line; an empty thread offers ready-made prompts. */
export function Composer({ draft, busy, showSuggestions, onDraft, onSend }: ComposerProps) {
  const send = () => {
    if (!busy && draft.trim()) onSend(draft);
  };
  return (
    <div className="chat-composer">
      {showSuggestions && (
        <div className="chat-suggestions" data-testid="chat-suggestions">
          {SUGGESTIONS.map((text) => (
            <Button key={text} size="small" shape="round" onClick={() => onSend(text)} disabled={busy}>
              {text}
            </Button>
          ))}
        </div>
      )}
      <div className="chat-composer__row">
        <Input.TextArea
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onPressEnter={(event) => {
            if (event.shiftKey) return;
            event.preventDefault();
            send();
          }}
          autoSize={{ minRows: 1, maxRows: 4 }}
          placeholder="Ask for something, e.g. “I’m sick today”"
          aria-label="Message"
          data-testid="chat-input"
        />
        <Button type="primary" icon={<SendOutlined />} onClick={send} disabled={busy || !draft.trim()} data-testid="chat-send">
          Send
        </Button>
      </div>
    </div>
  );
}
