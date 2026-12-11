import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// A dedicated home and an empty workspace keep the user's Copilot CLI settings, MCP servers,
// plugins and this repository's instruction files out of the app's prompts.
const copilotRoot = path.join(os.homedir(), '.jira-automation', 'copilot');

export function copilotHomeDirectory(): string {
  const directory = path.join(copilotRoot, 'home');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  return directory;
}

export function copilotWorkspaceDirectory(): string {
  const directory = path.join(copilotRoot, 'workspace');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  return directory;
}

export function copilotSessionOptions() {
  return {
    model: 'auto',
    tools: { availableTools: [] as string[] },
    workingDirectory: copilotWorkspaceDirectory(),
    instructions: { skipCustomInstructions: true },
    skills: { enabled: false },
    state: { enableCrossSessionStore: false, memory: { enabled: false } },
  };
}
