import type { SprintBundle } from './ai-types';

const EPIC_DESCRIPTION_LIMIT = 600;
const STORY_DESCRIPTION_LIMIT = 350;
const SUBTASK_DESCRIPTION_LIMIT = 150;

/** Plain text from a Jira description: wiki-markup string, or Atlassian Document Format JSON. */
function descriptionText(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (Array.isArray(raw)) return raw.map(descriptionText).join(' ');
  if (raw && typeof raw === 'object') {
    const node = raw as { text?: unknown; content?: unknown };
    return `${typeof node.text === 'string' ? node.text : ''} ${descriptionText(node.content)}`;
  }
  return '';
}

/** A short, readable excerpt of a Jira description without markup, links, e-mail addresses or code blocks. */
export function cleanDescription(raw: unknown, limit: number): string {
  const text = descriptionText(raw)
    .replace(/\{(code|noformat)[^}]*\}[\s\S]*?\{\1\}/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\{[^}\n]{1,60}\}/g, ' ')
    .replace(/![^!\s|]+(?:\|[^!\n]*)?!/g, ' ')
    .replace(/\[~[^\]]*\]/g, ' ')
    .replace(/\[([^\]|\n]+)\|[^\]\n]*\]/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' ')
    .replace(/^\s*h[1-6]\.\s*/gm, '')
    .replace(/^\s*[*#-]+\s+/gm, '')
    .replace(/[*_+^~]{1,2}(\S(?:[^*_+^~\n]*\S)?)[*_+^~]{1,2}/g, '$1')
    .replace(/\|+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length <= limit) return text;
  const cut = text.slice(0, limit);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), limit * 0.6))}…`;
}

function withDescription<T extends object>(item: T, raw: unknown, limit: number): T & { description?: string } {
  const description = cleanDescription(raw, limit);
  return description ? { ...item, description } : item;
}

/**
 * The only ticket data sent to an AI provider: keys, titles, types, statuses and short description
 * excerpts. Assignees, reporters, e-mail addresses and every other Jira field are left out.
 */
export function toPromptBundles(bundles: SprintBundle[]) {
  return bundles.map((bundle) => ({
    sprintId: bundle.sprintId,
    sprint: {
      name: bundle.sprint.name,
      startDate: bundle.sprint.startDate,
      endDate: bundle.sprint.endDate,
      goal: bundle.sprint.goal,
    },
    epics: bundle.epics.map((epic) => withDescription({
      key: epic.key,
      summary: epic.summary,
      status: epic.status,
      stories: epic.stories.map(({ issue, subIssues }) => withDescription({
        key: issue.key,
        type: issue.fields.issuetype.name,
        summary: issue.fields.summary,
        status: issue.fields.status.name,
        subtasks: subIssues.map((sub) => withDescription(
          { key: sub.key, summary: sub.fields.summary, status: sub.fields.status.name },
          sub.fields.description,
          SUBTASK_DESCRIPTION_LIMIT
        )),
      }, issue.fields.description, STORY_DESCRIPTION_LIMIT)),
      orphanIssues: epic.orphanIssues.map((issue) => withDescription(
        { key: issue.key, summary: issue.fields.summary, status: issue.fields.status.name },
        issue.fields.description,
        STORY_DESCRIPTION_LIMIT
      )),
    }, epic.description, EPIC_DESCRIPTION_LIMIT)),
    noEpic: bundle.noEpic.map((issue) => ({ key: issue.key, summary: issue.fields.summary })),
  }));
}
