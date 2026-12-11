import type { CopilotClient, CopilotSession } from '@microsoft/copilot-sdk';
import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { closeCopilotClient, createCopilotClient, readCopilotSelection, writeCopilotSelection } from '@/lib/copilot-client';
import { copilotSessionOptions } from '@/lib/copilot-session';
import { humanizeError } from '@/lib/api-error';
import { isSameOriginRequest } from '@/lib/request-origin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface LoginFlow {
  id: string;
  sdkFlowId: string;
  client: CopilotClient;
  session: CopilotSession;
  timer: ReturnType<typeof setTimeout>;
  waiting: boolean;
  cancelled: boolean;
  closing?: Promise<void>;
  cancelling?: Promise<void>;
}

const ENTERPRISE_HOST = /^[a-z0-9][a-z0-9-]*\.ghe\.com$/;

type SignInTarget = { kind: 'gitHub' | 'gitHubEnterpriseCloud'; method: 'web' | 'device-code'; host?: string };

function parseSignInTarget(body: object): SignInTarget | string {
  const provider = 'provider' in body ? body.provider : 'github';
  const method = 'method' in body ? body.method : 'web';
  if (method !== 'web' && method !== 'device-code') return 'Invalid sign-in method.';
  if (provider === 'github') return { kind: 'gitHub', method };
  if (provider !== 'enterprise') return 'Invalid sign-in provider.';
  const raw = 'host' in body && typeof body.host === 'string' ? body.host.trim().toLowerCase() : '';
  const host = raw.replace(/^https:\/\//, '').replace(/\/+$/, '');
  if (!ENTERPRISE_HOST.test(host)) return 'Enter your GitHub Enterprise Cloud host, for example company.ghe.com.';
  return { kind: 'gitHubEnterpriseCloud', method: 'web', host };
}

function isTrustedGitHubUrl(value: string, enterpriseHost?: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    return url.hostname === 'github.com' || (enterpriseHost !== undefined && url.hostname === enterpriseHost);
  } catch {
    return false;
  }
}

let activeFlow: LoginFlow | undefined;
let starting = false;

async function closeFlow(flow: LoginFlow): Promise<void> {
  if (!flow.closing) {
    clearTimeout(flow.timer);
    if (activeFlow === flow) activeFlow = undefined;
    flow.closing = closeCopilotClient(flow.client, flow.session.sessionId);
  }
  await flow.closing;
}

async function cancelFlow(flow: LoginFlow): Promise<void> {
  if (!flow.cancelling) {
    flow.cancelled = true;
    flow.cancelling = (async () => {
      try {
        await flow.session.rpc.accounts.login.cancel({ flowId: flow.sdkFlowId });
      } finally {
        await closeFlow(flow);
      }
    })();
  }
  await flow.cancelling;
}

export async function GET() {
  let client: CopilotClient | undefined;
  let sessionId: string | undefined;
  try {
    const selection = readCopilotSelection();
    if (selection.signedOut) return NextResponse.json({ success: true, account: null });
    client = createCopilotClient();
    await client.start();
    const session = await client.createSession(copilotSessionOptions());
    sessionId = session.sessionId;
    if (selection.accountId) await session.rpc.accounts.setActive({ accountId: selection.accountId });
    const account = await session.rpc.accounts.getActive();
    return NextResponse.json({
      success: true,
      account: account ? { login: account.login, host: account.host } : null,
    });
  } catch (error) {
    return NextResponse.json({ success: false, error: humanizeError(error, 'Copilot sign-in') }, { status: 500 });
  } finally {
    if (client) await closeCopilotClient(client, sessionId);
  }
}

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ success: false, error: 'Invalid request origin' }, { status: 403 });
  }
  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return NextResponse.json({ success: false, error: 'Expected JSON' }, { status: 415 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
  }
  if (!body || typeof body !== 'object' || !('action' in body) || typeof body.action !== 'string') {
    return NextResponse.json({ success: false, error: 'Missing action' }, { status: 400 });
  }

  try {
    if (body.action === 'start') {
      if (starting || activeFlow) {
        return NextResponse.json({ success: false, error: 'A Copilot sign-in is already in progress.' }, { status: 409 });
      }
      const target = parseSignInTarget(body);
      if (typeof target === 'string') return NextResponse.json({ success: false, error: target }, { status: 400 });
      starting = true;
      let client: CopilotClient | undefined;
      let sessionId: string | undefined;
      try {
        client = createCopilotClient();
        await client.start();
        const session = await client.createSession(copilotSessionOptions());
        sessionId = session.sessionId;
        const begun = await session.rpc.accounts.login.begin({ kind: target.kind, method: target.method });
        let step = begun.step;
        if (step.kind === 'input-required') {
          if (!target.host) throw new Error('Copilot asked for a host that was not provided.');
          step = await session.rpc.accounts.login.advance({ flowId: begun.flowId, input: target.host });
        }
        let response: { kind: 'device-code'; userCode: string; verificationUri: string } | { kind: 'open-url'; url: string };
        let expiresIn = 600;
        if (step.kind === 'device-code') {
          const url = new URL(step.verificationUri);
          if (url.protocol !== 'https:' || url.hostname !== 'github.com' || url.pathname !== '/login/device') {
            throw new Error('Copilot returned an unexpected GitHub verification address.');
          }
          expiresIn = Math.min(step.expiresIn, 900);
          response = { kind: 'device-code', userCode: step.userCode, verificationUri: 'https://github.com/login/device' };
        } else if (step.kind === 'open-url') {
          if (!isTrustedGitHubUrl(step.url, target.host)) {
            throw new Error('Copilot returned an unexpected GitHub sign-in address.');
          }
          response = { kind: 'open-url', url: step.url };
        } else if (step.kind === 'error') {
          throw new Error(step.message);
        } else {
          throw new Error('Copilot did not provide a GitHub sign-in step.');
        }
        const flow: LoginFlow = {
          id: randomUUID(), sdkFlowId: begun.flowId, client, session,
          timer: setTimeout(() => {
            void cancelFlow(flow).catch((error) => console.error('Could not expire Copilot sign-in:', error));
          }, expiresIn * 1000),
          waiting: false, cancelled: false,
        };
        activeFlow = flow;
        return NextResponse.json({ success: true, flowId: flow.id, expiresIn, ...response });
      } catch (error) {
        if (client) await closeCopilotClient(client, sessionId);
        throw error;
      } finally {
        starting = false;
      }
    }

    if (body.action === 'disconnect') {
      if (starting) return NextResponse.json({ success: false, error: 'Sign-in is starting. Try again.' }, { status: 409 });
      if (activeFlow) await cancelFlow(activeFlow);
      writeCopilotSelection({ signedOut: true });
      return NextResponse.json({ success: true });
    }

    if (body.action !== 'wait' && body.action !== 'cancel') {
      return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
    }
    const id = 'flowId' in body ? body.flowId : undefined;
    const flow = activeFlow;
    if (!flow || typeof id !== 'string' || id !== flow.id) {
      return NextResponse.json({ success: false, error: 'Sign-in expired. Start again.' }, { status: 404 });
    }
    if (body.action === 'cancel') {
      await cancelFlow(flow);
      return NextResponse.json({ success: true });
    }
    if (flow.waiting) return NextResponse.json({ success: false, error: 'Sign-in is already waiting.' }, { status: 409 });

    flow.waiting = true;
    try {
      const step = await flow.session.rpc.accounts.login.advance({ flowId: flow.sdkFlowId });
      if (flow.cancelled) throw new Error('Copilot sign-in was cancelled.');
      if (step.kind === 'error') throw new Error(step.message);
      if (step.kind !== 'completed' || step.result.status !== 'completed') {
        if (step.kind === 'completed' && step.result.status === 'needs-plaintext-consent') {
          throw new Error('The system keychain did not accept the sign-in. Unlock your login keychain and try again.');
        }
        throw new Error('Copilot sign-in could not be completed. Please try again.');
      }
      const account = await flow.session.rpc.accounts.getActive();
      if (!account || (step.result.login && account.login !== step.result.login)) {
        throw new Error('Copilot did not select the account that signed in. Please try again.');
      }
      if (flow.cancelled) throw new Error('Copilot sign-in was cancelled.');
      writeCopilotSelection({ accountId: account.accountId, signedOut: false });
      return NextResponse.json({ success: true, account: { login: account.login, host: account.host } });
    } finally {
      if (flow.cancelling) await flow.cancelling;
      else await closeFlow(flow);
    }
  } catch (error) {
    return NextResponse.json({ success: false, error: humanizeError(error, 'Copilot sign-in') }, { status: 500 });
  }
}
