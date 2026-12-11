import { AppConfig } from './config';
import type { SteeringContent, SprintBundle, EpicDeepDive } from './ai-types';
import { analyzeSprintDataForSteeringAzure, analyzeEpicForSteeringAzure } from './azure-ai';
import { analyzeSprintDataForSteeringOpenAI, analyzeEpicForSteeringOpenAI } from './openai-ai';
import { analyzeSprintDataForSteeringCopilot, analyzeEpicForSteeringCopilot } from './copilot-ai';

export type { SteeringContent, SprintBundle, EpicDeepDive };

/**
 * Auto-selects the AI provider based on what's configured:
 * Copilot is opt-in. Otherwise OpenAI takes priority over Azure, as before.
 */
export async function analyzeSprintDataForSteering(
  config: AppConfig,
  bundles: SprintBundle[],
  selectedEpicKeys?: string[]
): Promise<SteeringContent> {
  const provider = getActiveAiProvider(config);
  if (provider === 'copilot') return analyzeSprintDataForSteeringCopilot(bundles, selectedEpicKeys, config.steering.copilotModel);
  if (provider === 'openai') return analyzeSprintDataForSteeringOpenAI(config, bundles, selectedEpicKeys);
  if (provider === 'azure') return analyzeSprintDataForSteeringAzure(config, bundles, selectedEpicKeys);

  throw new Error(
    'No AI provider is configured. ' +
      'Go to Config and select Copilot or configure OpenAI or Azure OpenAI.'
  );
}

/**
 * Runs a focused AI briefing for a single epic across the provided sprint bundles.
 * Returns an EpicDeepDive with one sprintProgress row per sprint.
 */
export async function analyzeEpicForSteering(
  config: AppConfig,
  epicKey: string,
  epicName: string,
  bundles: SprintBundle[]
): Promise<EpicDeepDive> {
  const provider = getActiveAiProvider(config);
  if (provider === 'copilot') return analyzeEpicForSteeringCopilot(epicKey, epicName, bundles, config.steering.copilotModel);
  if (provider === 'openai') return analyzeEpicForSteeringOpenAI(config, epicKey, epicName, bundles);
  if (provider === 'azure') return analyzeEpicForSteeringAzure(config, epicKey, epicName, bundles);

  throw new Error(
    'No AI provider is configured. ' +
      'Go to Config and select Copilot or configure OpenAI or Azure OpenAI.'
  );
}

/**
 * Returns which provider is active, or null if neither is configured.
 * Useful for pre-flight checks in API routes.
 */
export function getActiveAiProvider(
  config: AppConfig
): 'copilot' | 'openai' | 'azure' | null {
  if (config.steering?.aiProvider === 'copilot') return 'copilot';
  if (config.openAi?.apiKey) return 'openai';
  if (
    config.azureAi?.endpoint &&
    config.azureAi?.apiKey &&
    config.azureAi?.deploymentName
  )
    return 'azure';
  return null;
}
