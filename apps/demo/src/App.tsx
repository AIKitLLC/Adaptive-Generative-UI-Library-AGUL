/**
 * AGUL Demo App - showcases @aikitstudio/agul-react library
 */

import { useEffect, useMemo, useState } from 'react';
import { App as AntdApp, Upload, Button, Input, Switch, Tooltip } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import type { UploadFile } from 'antd';
import { AGULRenderer, createHttpDecisionProvider, parseSpecText } from '@aikitstudio/agul-react';
import { demoFieldPlugins } from './plugins/index.js';
import {
  chromePromptStatus,
  createChromePromptDecisionProvider,
  type ChromePromptStatus,
} from './chrome-prompt.js';
import './App.css';

const PROXY_PREFIX = import.meta.env.VITE_AGUL_PROXY;
const DECIDE_URL = readQueryParam('decide') ?? import.meta.env.VITE_AGUL_DECIDE;
/** Where the demo is served from: `/` on the Worker, `/<repo>/demo/` on GitHub Pages. */
const BASE = import.meta.env.BASE_URL;
const example = (name: string) => `${BASE}examples/${name}`;
const DEFAULT_SPEC = example('petstore.json');

function readQueryParam(name: string): string | undefined {
  if (typeof window === 'undefined') return undefined;
  return new URLSearchParams(window.location.search).get(name) ?? undefined;
}

function rememberSpecUrl(url: string | undefined): void {
  const params = new URLSearchParams(window.location.search);
  if (url && url !== DEFAULT_SPEC) params.set('spec', url);
  else params.delete('spec');
  const query = params.toString();
  // A page of the previous spec rarely exists in the next one: restart at the root and let the router know.
  window.history.replaceState(null, '', `${BASE}${query ? `?${query}` : ''}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function redirectUri(): string {
  const params = new URLSearchParams(window.location.search);
  for (const name of ['code', 'state', 'session_state', 'iss', 'error', 'error_description']) params.delete(name);
  const query = params.toString();
  return `${window.location.origin}${BASE}${query ? `?${query}` : ''}`;
}

function App() {
  const { message } = AntdApp.useApp();
  const [spec, setSpec] = useState<Record<string, unknown> | undefined>(undefined);
  const [specUrl, setSpecUrlState] = useState<string | undefined>(
    () => readQueryParam('spec') ?? DEFAULT_SPEC,
  );
  const [token, setToken] = useState(() => readQueryParam('token') ?? '');
  const [useProxy, setUseProxy] = useState(() => !!PROXY_PREFIX && readQueryParam('proxy') !== '0');
  const [aiLayout, setAiLayout] = useState(() => !!DECIDE_URL && readQueryParam('ai') !== '0');
  const [promptStatus, setPromptStatus] = useState<ChromePromptStatus>('unavailable');
  useEffect(() => {
    let live = true;
    void chromePromptStatus().then((status) => {
      if (!live) return;
      setPromptStatus(status);
      // No decision API configured: Chrome's built-in model becomes the layout
      // brain, so offer it by default (unless the URL explicitly disabled it).
      if (!DECIDE_URL && status !== 'unavailable' && readQueryParam('ai') !== '0') setAiLayout(true);
    });
    return () => {
      live = false;
    };
  }, []);
  const promptUsable = promptStatus !== 'unavailable';
  const decisionProvider = useMemo(() => {
    if (!aiLayout) return undefined;
    if (DECIDE_URL) return createHttpDecisionProvider({ url: DECIDE_URL });
    return promptUsable ? createChromePromptDecisionProvider() : undefined;
  }, [aiLayout, promptUsable]);

  const setSpecUrl = (url: string | undefined) => {
    rememberSpecUrl(url);
    setSpecUrlState(url);
  };

  const handleUpload = async (file: UploadFile) => {
    try {
      const text = await file.originFileObj?.text();
      if (!text) throw new Error('Failed to read file');

      setSpec(await parseSpecText(text));
      setSpecUrl(undefined);
      message.success('OpenAPI spec loaded');
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'Upload failed');
    }
    return false;
  };

  return (
    <div>
      <div className="demo-toolbar" data-testid="demo-toolbar" role="toolbar" aria-label="Demo controls">
        <Input.Search
          placeholder="Paste OpenAPI spec URL (JSON or YAML)"
          aria-label="OpenAPI spec URL"
          enterButton="Load"
          allowClear
          data-testid="demo-spec-url"
          style={{ width: 380 }}
          onSearch={(value) => {
            const url = value.trim();
            if (!url) return;
            setSpec(undefined);
            setSpecUrl(url);
          }}
        />
        <Upload beforeUpload={handleUpload} accept=".json,.yaml,.yml" showUploadList={false}>
          <Button icon={<UploadOutlined />}>Upload OpenAPI Spec</Button>
        </Upload>
        <Button
          onClick={() => {
            setSpec(undefined);
            setSpecUrl(example('petstore.json'));
          }}
        >
          Reset to Petstore
        </Button>
        <Button
          data-testid="demo-load-plugins-spec"
          onClick={() => {
            setSpec(undefined);
            setSpecUrl(example('petstore-plugins.json'));
          }}
        >
          Plugins + Wizard
        </Button>
        <Button
          onClick={() => {
            setSpec(undefined);
            setSpecUrl(example('jsonplaceholder.json'));
          }}
        >
          JSONPlaceholder
        </Button>
        <Button data-testid="demo-load-tarot" onClick={() => {
          setSpec(undefined);
          setSpecUrl(example('tarot-chat.json'));
        }}>
          Tarot Chat
        </Button>
        <Button data-testid="demo-load-agents" onClick={() => {
          setSpec(undefined);
          setSpecUrl(example('agent-chat.json'));
        }}>
          Agent Chat
        </Button>
        <Button data-testid="demo-load-helpdesk" onClick={() => {
          setSpec(undefined);
          setSpecUrl(example('helpdesk-secured.json'));
        }}>
          Helpdesk (secured)
        </Button>
        <Input.Password
          placeholder="Bearer token (mock)"
          aria-label="Bearer token"
          value={token}
          data-testid="demo-auth-token"
          onChange={(event) => setToken(event.target.value)}
          style={{ width: 220 }}
        />
        {(DECIDE_URL || promptUsable) && (
          <Tooltip title={DECIDE_URL
            ? "Let the decision API (an LLM behind the Worker's /decide route) choose how each endpoint is shown: CRUD, action, chat or hidden."
            : "Let Chrome's built-in AI (Gemini Nano, on-device through the Prompt API) choose how each endpoint is shown: CRUD, action, chat or hidden. Nothing leaves this browser."}>
            <span>
              <Switch
                checked={aiLayout}
                onChange={setAiLayout}
                aria-label="Toggle AI layout"
                data-testid="demo-ai-layout"
                checkedChildren="AI layout"
                unCheckedChildren="Rules"
              />
            </span>
          </Tooltip>
        )}
        {PROXY_PREFIX && (
          <Tooltip title="Send API calls through this site's /proxy/ route (for APIs without CORS). Only hosts allowed in the Worker's PROXY_ALLOWED_HOSTS are forwarded.">
            <span>
              <Switch
                checked={useProxy}
                onChange={setUseProxy}
                aria-label="Use API proxy"
                data-testid="demo-use-proxy"
                checkedChildren="Proxy"
                unCheckedChildren="Direct"
              />
            </span>
          </Tooltip>
        )}
      </div>

      <AGULRenderer
        basename={BASE.replace(/\/+$/, '') || undefined}
        spec={spec}
        specUrl={specUrl}
        token={token || undefined}
        proxyUrl={useProxy ? PROXY_PREFIX : undefined}
        decisionProvider={decisionProvider}
        plugins={demoFieldPlugins}
        auth={{
          // The demo's identity provider (worker/helpdesk-mock.ts) accepts any client id; a real one registers
          // this UI as a public client. The redirect keeps ?spec= so the callback reopens the same API.
          oauth: { clientId: 'agul-demo', redirectUri: typeof window === 'undefined' ? undefined : redirectUri() },
        }}
      />
    </div>
  );
}

export default App;
