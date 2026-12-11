import { NextResponse } from 'next/server';
import { closeCopilotClient, createCopilotClient, readCopilotSelection } from '@/lib/copilot-client';
import { copilotModelOptions } from '@/lib/copilot-models';
import { copilotSessionOptions } from '@/lib/copilot-session';
import { humanizeError } from '@/lib/api-error';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  let client: ReturnType<typeof createCopilotClient> | undefined;
  let sessionId: string | undefined;
  try {
    const selection = readCopilotSelection();
    if (selection.signedOut) throw new Error('Copilot is disconnected. Sign in on the Config page.');
    client = createCopilotClient();
    await client.start();
    const session = await client.createSession(copilotSessionOptions());
    sessionId = session.sessionId;
    if (selection.accountId) await session.rpc.accounts.setActive({ accountId: selection.accountId });
    const account = await session.rpc.accounts.getActive();
    if (!account) throw new Error('Copilot is not signed in. Sign in on the Config page.');
    const catalog = await session.rpc.model.list();
    return NextResponse.json({ success: true, models: copilotModelOptions(catalog) });
  } catch (error) {
    return NextResponse.json({ success: false, error: humanizeError(error, 'Copilot models') }, { status: 502 });
  } finally {
    if (client) await closeCopilotClient(client, sessionId);
  }
}
