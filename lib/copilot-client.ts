import { CopilotClient, RuntimeConnection } from '@microsoft/copilot-sdk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { copilotHomeDirectory, copilotWorkspaceDirectory } from './copilot-session';

const selectionSchema = z.object({
  accountId: z.string().min(1).optional(),
  signedOut: z.boolean(),
});
const selectionDirectory = path.join(os.homedir(), '.jira-automation');
const selectionPath = path.join(selectionDirectory, 'copilot-account.json');

export function readCopilotSelection(): z.infer<typeof selectionSchema> {
  try {
    return selectionSchema.parse(JSON.parse(fs.readFileSync(selectionPath, 'utf8')));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return { signedOut: false };
    throw error;
  }
}

export function writeCopilotSelection(selection: z.infer<typeof selectionSchema>): void {
  const validated = selectionSchema.parse(selection);
  fs.mkdirSync(selectionDirectory, { recursive: true, mode: 0o700 });
  fs.writeFileSync(selectionPath, JSON.stringify(validated), { mode: 0o600 });
}

export function createCopilotClient(): CopilotClient {
  // The runtime only uses the system keychain in coding-agent mode; empty mode never saves sign-ins there.
  return new CopilotClient({
    mode: 'coding-agent',
    runtime: RuntimeConnection.forSpawnedStdio({
      baseDirectory: copilotHomeDirectory(),
      workingDirectory: copilotWorkspaceDirectory(),
    }),
  });
}

export async function closeCopilotClient(client: CopilotClient, sessionId?: string): Promise<void> {
  if (sessionId) {
    try {
      await client.deleteSession(sessionId);
    } catch (error) {
      console.error('Could not delete the Copilot session:', error);
    }
  }
  try {
    const errors = await client.stop();
    if (errors.length) console.error('Could not fully stop the Copilot client:', errors);
  } catch (error) {
    console.error('Could not stop the Copilot client:', error);
  }
}
