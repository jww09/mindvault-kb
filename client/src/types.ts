export type NoteStatus = 'seed' | 'growing' | 'evergreen' | 'archived';
export type NoteType = 'note' | 'fleeting' | 'permanent' | 'project' | 'issue' | 'skill' | 'area' | 'resource' | 'daily' | 'moc';
export type PriorityLevel = 'P0' | 'P1' | 'P2' | 'P3';
export type IssueStatus = 'open' | 'investigating' | 'verifying' | 'resolved' | 'archived';
export type SkillLevel = 'kenbun' | 'buso' | 'haoshoku';
export type ThemeMode = 'light' | 'dark' | 'system';
export type ViewMode = 'dashboard' | 'note' | 'file' | 'graph' | 'ai' | 'codex';
export type EditorLayout = 'live' | 'split' | 'read';

export interface TaskStats {
  total: number;
  done: number;
}

export interface NoteSummary {
  id: string;
  fileName: string;
  baseName: string;
  folder: string;
  topCategory: string;
  title: string;
  tags: string[];
  type: string;
  effectiveType?: string;
  typeSource?: 'frontmatter' | 'folder' | 'default';
  archived?: boolean;
  status: NoteStatus | string;
  pinned: boolean;
  created: string | null;
  updated: string | null;
  mtimeMs: number;
  mtimeIso: string;
  excerpt: string;
  hasPlaceholder?: boolean;
  charCount: number;
  taskStats: TaskStats;
  backlinkCount: number;
  outgoingCount: number;
  priority?: PriorityLevel | null;
  severity?: 'S0' | 'S1' | 'S2' | 'S3' | null;
  project?: string | null;
  issueStatus?: IssueStatus | null;
  skillLevel?: SkillLevel | null;
  due?: string | null;
  outcome?: string | null;
  device?: string | null;
  env?: string | null;
  nextAction?: string | null;
  blocked?: boolean;
  blockedReason?: string | null;
  verifiedStatus?: 'unverified' | 'offline' | 'hardware' | 'outdated' | 'invalid' | null;
  verifiedAt?: string | null;
  sourceIssue?: string | null;
  rawHash?: string;
  docToken?: string;
  rawFields?: {
    type: unknown;
    status: unknown;
    issueStatus: unknown;
    pinned: unknown;
  };
}

export interface ClassificationConflict {
  id: string;
  title: string;
  folder: string;
  currentType: string;
  rawType?: unknown;
  docToken?: string;
  folderType: string;
  reason: string;
}

export interface NoteHistoryItem {
  versionId: string;
  fileName: string;
  noteId: string;
  hash: string;
  size: number;
  savedAt: string;
}

export interface LinkedIssueItem {
  id: string;
  title: string;
  priority: PriorityLevel | string;
  issueStatus: IssueStatus | string;
  updated: string;
}

export interface WorkStats {
  activeProjects: number;
  completedProjects: number;
  openIssues: number;
  investigatingIssues: number;
  resolvedIssues: number;
  skillsCount: number;
  skillLevelCounts: { kenbun: number; buso: number; haoshoku: number };
  projectsList: string[];
}

export interface BountyInfo {
  amount: number;
  rankTitle: string;
  rankColor: string;
  currentMin: number;
  nextAt: number;
  breakdown?: {
    projects: number;
    issues: number;
    skills: number;
    tasks: number;
  };
}

export interface WeeklyReportResult {
  title: string;
  startDate: string;
  endDate: string;
  days: number;
  counts: {
    projects: number;
    resolvedIssues: number;
    activeIssues: number;
    skills: number;
    logs: number;
  };
  markdown: string;
  aiPolished?: boolean;
  aiError?: string;
}

export interface HeadingItem {
  level: number;
  text: string;
  line: number;
  slug: string;
}

export interface OutgoingLink {
  raw: string;
  target: string;
  alias: string | null;
  line: number;
  snippet: string;
  targetId: string | null;
  resolved: boolean;
}

export interface BacklinkItem {
  sourceId: string;
  sourceTitle: string;
  sourceFolder: string;
  line: number;
  snippet: string;
}

export interface UnlinkedMention {
  sourceId: string;
  sourceTitle: string;
  snippet: string;
}

export interface RelatedNote {
  id: string;
  title: string;
  folder: string;
  sharedTags: string[];
}

export interface NoteDetail extends NoteSummary {
  frontmatter: Record<string, unknown>;
  body: string;
  rawContent: string;
  rawHash?: string;
  headings: HeadingItem[];
  outgoingLinks: OutgoingLink[];
  backlinks: BacklinkItem[];
  linkedIssues?: LinkedIssueItem[];
  unlinkedMentions: UnlinkedMention[];
  relatedNotes: RelatedNote[];
}

export interface TagInfo {
  name: string;
  count: number;
  noteIds: string[];
}

export interface TemplateItem {
  id: string;
  name: string;
  title: string;
  type: string;
}

export interface CategoryStat {
  key: string;
  label: string;
  short: string;
  color: string;
  count: number;
}

export type WorkFileKind =
  | 'pdf'
  | 'word'
  | 'sheet'
  | 'slide'
  | 'script'
  | 'text'
  | 'image'
  | 'archive'
  | 'other';

export interface WorkFileItem {
  id: string;
  fileName: string;
  ext: string;
  kind: WorkFileKind;
  editable: boolean;
  folder: string;
  topCategory: string;
  size: number;
  mtimeMs: number;
  mtimeIso: string;
}

export interface TodoItem {
  id: string;
  noteId: string;
  noteTitle: string;
  folder: string;
  project: string;
  line: number;
  done: boolean;
  text: string;
  updated: string;
  rawHash?: string;
}

export interface VaultOverview {
  folders: string[];
  notes: NoteSummary[];
  files?: WorkFileItem[];
  todos?: TodoItem[];
  tags: TagInfo[];
  templates: TemplateItem[];
  stats: {
    totalNotes: number;
    totalFiles?: number;
    pendingTodos?: number;
    totalTags: number;
    totalLinks: number;
    totalTasks: number;
    doneTasks: number;
    statusCounts: Record<string, number>;
    categories: CategoryStat[];
    trashCount?: number;
    conflicts?: ClassificationConflict[];
    workStats?: WorkStats;
    bounty?: BountyInfo;
  };
  randomReview: NoteSummary | null;
}

export interface TrashItem {
  trashId: string;
  trashFileName: string;
  originalId: string;
  itemType?: 'note' | 'file';
  fileKind?: WorkFileKind;
  title: string;
  folder: string;
  excerpt: string;
  deletedAt: string;
}

export interface SearchResult extends NoteSummary {
  score: number;
  matchSnippet: string;
  matchLine?: number | null;
  matchSource?: 'body' | 'code';
}

export interface SearchFileResult extends WorkFileItem {
  snippet: string;
}

export interface GraphNode {
  id: string;
  title: string;
  folder: string;
  topCategory: string;
  color: string;
  status: string;
  type: string;
  tags: string[];
  degree: number;
  isPhantom: boolean;
  x?: number;
  y?: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
}

export interface GraphLink {
  source: string | GraphNode;
  target: string | GraphNode;
  kind: 'wikilink' | 'unresolved';
}

export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

export interface AiSettings {
  enabled: boolean;
  providerName: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  hasApiKey?: boolean;
  apiKeyPreview?: string;
  temperature: number;
  systemPrompt: string;
}

export interface CustomSpace {
  id: string;
  name: string;
  icon: string;
  color: string;
  folders: string[];
}

export interface DismissedConflict {
  currentType: string;
  folder: string;
  dismissedAt: string;
}

export interface SearchJumpTarget {
  noteId: string;
  line?: number | null;
  query?: string;
  token: number;
}

export interface SavedSearchContext {
  query: string;
  scope: 'all' | 'space';
  typeFilter: string;
  includeArchived: boolean;
}

export interface AppSettings {
  kbName: string;
  kbSubtitle: string;
  captainName?: string;
  captainAvatar?: string;
  aiAvatar?: string;
  theme: ThemeMode;
  defaultFolder: string;
  dailyFolder: string;
  dailyTemplate: string;
  customSpaces?: CustomSpace[];
  dismissedConflicts?: Record<string, DismissedConflict>;
  ai: AiSettings;
}

export interface AiSourceRef {
  id: string;
  title: string;
  folder: string;
  tags: string[];
  excerpt: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources?: AiSourceRef[];
  mode?: string;
  model?: string;
  requestedModel?: string;
  fallbackUsed?: boolean;
  fallbackReason?: string;
  timestamp: number;
}
