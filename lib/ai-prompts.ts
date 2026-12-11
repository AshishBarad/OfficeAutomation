import type { SprintBundle } from './ai-types';
import { toPromptBundles } from './ai-payload';

const WORK_DESCRIPTION_RULES = `- Describe WHAT WORK WAS DONE, in plain language a steering committee understands: what is being built, migrated, fixed, replaced or enabled, and why it matters. Take this from each ticket's "description" excerpt and "summary".
- Never use ticket statuses, status words (e.g. "In Progress", "Done", "Open"), ticket counts or ticket keys as the content of a description. Statuses are context only: use them to judge whether work is finished, and to pick the status value.
- If a ticket has no description, rely on its summary. Do NOT invent details that are not in the data.`;

export function buildSystemPrompt(): string {
  return `You are a senior technical program manager. You analyze Jira sprint data and produce structured steering committee meeting agendas.
Return ONLY valid JSON matching the exact schema provided. No markdown, no explanation, no code fences - just the raw JSON object.`;
}

export function buildUserMessage(bundles: SprintBundle[], selectedEpicKeys?: string[]): string {
  const sprintCount = bundles.length;
  const sprintNames = bundles.map((b) => b.sprint.name).join(', ');

  const hasSelectedKeys = Array.isArray(selectedEpicKeys) && selectedEpicKeys.length > 0;
  const selectedSet = new Set(selectedEpicKeys ?? []);

  // Optimize bundle payload to drastically reduce tokens:
  // For selected epics: keep stories, orphan issues and short description excerpts.
  // For unselected epics: keep only key and summary so they can be grouped in otherWorkstreams.
  const optimizedBundles = toPromptBundles(bundles).map((b) => ({
    ...b,
    epics: b.epics.map((e) => {
      if (!hasSelectedKeys || selectedSet.has(e.key)) {
        return e;
      }
      return {
        key: e.key,
        summary: e.summary,
        status: e.status,
        stories: [],
        orphanIssues: [],
      };
    }),
  }));

  const epicRule = hasSelectedKeys
    ? `- Generate epicDeepDives ONLY for the following selected epics, in exactly this order: ${Array.from(selectedSet).join(', ')}.\n- In executiveSummary, include a row for each of these selected epics, in the same order.\n- otherWorkstreams covers all other remaining epics/themes.`
    : `- Only include epics with meaningful activity in epicDeepDives (skip trivial/one-liner epics).\n- otherWorkstreams covers epics/themes not in deep dives.`;

  return `Analyze the following Jira sprint data from ${sprintCount} sprint(s) (${sprintNames}) and produce a steering meeting agenda JSON.

Sprint data (each ticket has a "summary" and, when available, a short "description" excerpt of the work):
${JSON.stringify(optimizedBundles, null, 2)}

Return a JSON object matching EXACTLY this TypeScript interface (use actual data from above - do NOT invent facts):
{
  "sprintRange": "string - e.g. 'Sprint 7' or 'Sprints 7-11'",
  "summaryIntro": "string - one sentence like 'Over the last N sprints, the team effort was distributed across X major workstreams'",
  "executiveSummary": [
    {
      "feature": "string - feature/epic name",
      "description": "string - 1-2 sentences on what this epic delivers and the work done, taken from the ticket descriptions (NOT its status)",
      "status": "one of: on-track | managed-risk | escalation | planned"
    }
  ],
  "epicDeepDives": [
    {
      "epicKey": "string - Jira epic key",
      "epicName": "string - human readable epic name",
      "intro": "string - 1-2 sentences on the purpose of this epic and the work done across the sprints (NOT its status)",
      "sprintProgress": [
        { "sprintName": "string", "activities": "string - 1-2 sentences on the concrete work done for this epic in that sprint (what was implemented, migrated, fixed or investigated), NOT ticket statuses or keys" }
      ],
      "challenges": ["string - one challenge per item"]
    }
  ],
  "otherWorkstreams": [
    {
      "title": "string - workstream name",
      "bullets": ["string - one bullet per item"]
    }
  ],
  "collaborationBullets": ["string - recurring governance activities"]
}

Rules:
${epicRule}
${WORK_DESCRIPTION_RULES}
- collaborationBullets describes recurring team ceremonies and stakeholder sync activities
- Base all content strictly on the provided data`;
}

/**
 * Prompt for briefing a single specific epic across multiple sprints.
 * Returns a focused EpicDeepDive object (not the full SteeringContent).
 */
export function buildEpicBriefingUserMessage(
  epicKey: string,
  epicName: string,
  bundles: SprintBundle[]
): string {
  const sprintNames = bundles.map((b) => b.sprint.name).join(', ');

  // Filter each bundle down to just the relevant epic's data to keep the context concise
  const focusedBundles = toPromptBundles(bundles).map((b) => ({
    sprintName: b.sprint.name,
    sprintGoal: b.sprint.goal ?? '',
    epicData: b.epics.find((e) => e.key === epicKey) ?? null,
  }));

  return `You are analyzing Jira data for a SINGLE epic to produce a deep-dive briefing for a steering committee.

Epic: ${epicKey} — ${epicName}
Sprints covered: ${sprintNames}

Sprint-by-sprint data for this epic (each ticket has a "summary" and, when available, a short "description" excerpt of the work):
${JSON.stringify(focusedBundles, null, 2)}

Return a JSON object matching EXACTLY this schema (base everything strictly on the data above — do NOT invent facts):
{
  "epicKey": "${epicKey}",
  "epicName": "${epicName}",
  "intro": "string - 1-2 sentences on the purpose of this epic and the work done across all sprints (NOT its status)",
  "sprintProgress": [
    { "sprintName": "string - exact sprint name", "activities": "string - 1-2 sentences on the concrete work done for this epic in that sprint (what was implemented, migrated, fixed or investigated); write 'No activity recorded' if epicData is null" }
  ],
  "challenges": ["string - one concrete challenge or risk per item; leave array empty if none found"]
}

Rules:
- Include one sprintProgress entry for EVERY sprint listed above (${sprintNames}), even if there was no activity
- Keep activities concise (1-2 sentences per sprint)
${WORK_DESCRIPTION_RULES}
- challenges should reflect real blockers or risks visible in the data`;
}
