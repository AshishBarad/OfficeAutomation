import { NextRequest, NextResponse } from 'next/server';
import { testCopilotConnection } from '@/lib/copilot-ai';
import { humanizeError } from '@/lib/api-error';
import { isSameOriginRequest } from '@/lib/request-origin';
import { isValidCopilotModel } from '@/lib/copilot-models';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  if (!isSameOriginRequest(req)) {
    return NextResponse.json({ success: false, error: 'Invalid request origin' }, { status: 403 });
  }
  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return NextResponse.json({ success: false, error: 'Expected JSON' }, { status: 415 });
  }
  try {
    const body = await req.json();
    if (!isValidCopilotModel(body?.model)) {
      return NextResponse.json({ success: false, error: 'Invalid Copilot model' }, { status: 400 });
    }
    await testCopilotConnection(body.model);
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ success: false, error: humanizeError(error, 'Copilot') }, { status: 502 });
  }
}
