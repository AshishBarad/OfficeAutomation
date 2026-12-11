// Shared type definitions for AI-based steering content generation.
// Shared by the steering AI providers.

export type StatusType = 'on-track' | 'managed-risk' | 'escalation' | 'planned' | 'live';

export interface SummaryRow {
  epicKey?: string;
  feature: string;
  description: string;
  status: StatusType;
}

export interface SprintActivity {
  sprintName: string;
  activities: string;
}

export interface EpicDeepDive {
  epicKey: string;
  epicName: string;
  intro: string;
  sprintProgress: SprintActivity[];
  challenges: string[];
}

export interface Workstream {
  title: string;
  bullets: string[];
}

export interface SteeringContent {
  sprintRange: string;
  summaryIntro: string;
  executiveSummary: SummaryRow[];
  epicDeepDives: EpicDeepDive[];
  otherWorkstreams: Workstream[];
  collaborationBullets: string[];
  hideOtherWorkstreams?: boolean;
  hideCollaboration?: boolean;
}

// SprintBundle = data from getSprintReviewData for one sprint
export interface SprintBundle {
  sprintId: string;
  sprint: { id: number; name: string; startDate: string; endDate: string; goal?: string };
  epics: Array<{
    key: string;
    summary: string;
    status: string;
    description?: unknown;
    stories: Array<{
      issue: { key: string; fields: { summary: string; status: { name: string }; issuetype: { name: string }; description?: unknown } };
      subIssues: Array<{ key: string; fields: { summary: string; status: { name: string }; description?: unknown } }>;
    }>;
    orphanIssues: Array<{ key: string; fields: { summary: string; status: { name: string }; description?: unknown } }>;
  }>;
  noEpic: Array<{ key: string; fields: { summary: string } }>;
}
