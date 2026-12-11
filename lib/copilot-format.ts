import { z } from 'zod';

const epicDeepDiveSchema = z.object({
  epicKey: z.string(),
  epicName: z.string(),
  intro: z.string(),
  sprintProgress: z.array(z.object({ sprintName: z.string(), activities: z.string() })),
  challenges: z.array(z.string()),
});

export const steeringSchema = z.object({
  sprintRange: z.string(),
  summaryIntro: z.string(),
  executiveSummary: z.array(z.object({
    epicKey: z.string().optional(),
    feature: z.string(),
    description: z.string(),
    status: z.enum(['on-track', 'managed-risk', 'escalation', 'planned', 'live']),
  })),
  epicDeepDives: z.array(epicDeepDiveSchema),
  otherWorkstreams: z.array(z.object({ title: z.string(), bullets: z.array(z.string()) })),
  collaborationBullets: z.array(z.string()),
});

export { epicDeepDiveSchema };

export function parseCopilotJson<T>(raw: string, schema: z.ZodType<T>): T {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('Copilot returned invalid JSON. Please try again.');
  }
  const result = schema.safeParse(value);
  if (!result.success) throw new Error('Copilot returned an incomplete or invalid response. Please try again.');
  return result.data;
}

export function parseEpicBriefing(raw: string, epicKey: string) {
  const result = parseCopilotJson(raw, epicDeepDiveSchema);
  if (result.epicKey !== epicKey) {
    throw new Error('Copilot returned a briefing for the wrong epic. Please try again.');
  }
  return result;
}
