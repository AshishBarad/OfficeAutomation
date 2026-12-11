import type { CopilotSession } from '@microsoft/copilot-sdk';
import { z } from 'zod';

type SessionModelList = Awaited<ReturnType<CopilotSession['rpc']['model']['list']>>;
const modelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  policy: z.object({ state: z.string() }).optional(),
  warningText: z.object({ dataRetention: z.string().optional() }).optional(),
  warningMessages: z.array(z.object({ message: z.string() })).optional(),
  infoMessages: z.array(z.object({ message: z.string() })).optional(),
});

export const DEFAULT_COPILOT_MODEL = 'fusion';

export type CopilotModelOption = { id: string; name: string; available: boolean; notices?: string[] };

export function copilotModelOptions(catalog: SessionModelList): CopilotModelOption[] {
  const options = z.array(modelSchema).parse(catalog.list).map((model) => {
      const notices = [
        model.warningText?.dataRetention,
        ...model.warningMessages?.map((message) => message.message) ?? [],
        ...model.infoMessages?.map((message) => message.message) ?? [],
      ].filter((message): message is string => Boolean(message));
      return {
        id: model.id,
        name: model.name,
        available: model.policy?.state !== 'disabled',
        ...(notices.length ? { notices } : {}),
      };
    });
  const fusion = options.find((model) => model.id === DEFAULT_COPILOT_MODEL);
  const models = options.filter((model) => model.id !== DEFAULT_COPILOT_MODEL);
  const standardTier = catalog.auto?.tiers.find((tier) => tier.fusionTier === 'standard');
  models.unshift({
    id: DEFAULT_COPILOT_MODEL,
    name: 'Copilot Fusion',
    available: fusion ? fusion.available :
      catalog.auto ? Boolean(standardTier?.status.enabled) : true,
    ...(fusion?.notices ? { notices: fusion.notices } : {}),
  });
  return models;
}

export function isValidCopilotModel(model: unknown): model is string {
  return typeof model === 'string' && model.trim() === model && model.length > 0 && model.length <= 200;
}
