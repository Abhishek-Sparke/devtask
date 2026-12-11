import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Validation schemas (shared by the web client and the worker API)   */
/* ------------------------------------------------------------------ */

export const usernameSchema = z
  .string()
  .min(3, "Username must be at least 3 characters")
  .max(39, "Username must be at most 39 characters")
  .regex(
    /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){2,38}$/,
    "Use letters, numbers and single hyphens only"
  );

export const passwordSchema = z
  .string()
  .min(10, "Password must be at least 10 characters")
  .max(200, "Password must be at most 200 characters")
  .regex(/[a-zA-Z]/, "Password must contain a letter")
  .regex(/[0-9]/, "Password must contain a number");

export const emailSchema = z
  .string()
  .min(3, "Email is required")
  .max(254, "Email is too long")
  .email("Enter a valid email address")
  .transform((value) => value.trim().toLowerCase());

export const registerSchema = z.object({
  email: emailSchema,
  username: usernameSchema,
  name: z.string().trim().min(1, "Name is required").max(80, "Name is too long"),
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Password is required"),
});

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20, "Reset token is required").max(200),
  password: passwordSchema,
});

/** An empty string clears the field, so it must pass validation. */
export const httpUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => {
    if (value === "") return true;
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "Use an http or https URL")
  .nullable()
  .optional();

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80).optional(),
  bio: z.string().trim().max(280, "Bio must be at most 280 characters").nullable().optional(),
  location: z.string().trim().max(80).nullable().optional(),
  website: httpUrlSchema,
  company: z.string().trim().max(80).nullable().optional(),
  avatarUrl: httpUrlSchema,
});

export const updatePreferencesSchema = z.object({
  theme: z.enum(["dark", "light", "system"]).optional(),
  emailNotifications: z.boolean().optional(),
  notificationDigest: z.enum(["off", "daily", "weekly"]).optional(),
});

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional(),
});

/* Repository schemas */

export const repositoryNameSchema = z
  .string()
  .trim()
  .min(1, "A repository name is required")
  .max(100, "Use at most 100 characters")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "Use letters, numbers, dot, dash or underscore");

export const visibilitySchema = z.enum(["public", "private"]);

export const createRepositorySchema = z.object({
  name: repositoryNameSchema,
  description: z.string().trim().max(280, "Use at most 280 characters").nullable().optional(),
  visibility: visibilitySchema.default("private"),
  /** Native repositories start with a README and an initial commit. */
  initReadme: z.boolean().default(true),
  /** Slug of an organization to own the repository. The viewer must manage it. */
  organization: z.string().trim().max(60).optional(),
});

export const updateRepositorySchema = z
  .object({
    name: repositoryNameSchema.optional(),
    description: z.string().trim().max(280, "Use at most 280 characters").nullable().optional(),
    visibility: visibilitySchema.optional(),
    archived: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Send at least one field to update.");

export const importRepositorySchema = z.object({
  githubFullName: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "Use the form owner/name"),
  name: repositoryNameSchema.optional(),
  description: z.string().trim().max(280).nullable().optional(),
  visibility: visibilitySchema.default("private"),
});

export const repositoryQuerySchema = z.object({
  owner: z.string().min(1),
  name: z.string().min(1),
});

export const commitQuerySchema = paginationSchema.extend({
  branch: z.string().min(1).max(200).optional(),
});

export const treeQuerySchema = z.object({
  ref: z.string().min(1).max(200).optional(),
  path: z.string().max(500).optional(),
});

export const blobQuerySchema = z.object({
  ref: z.string().min(1).max(200).optional(),
  path: z.string().min(1, "A file path is required").max(500),
});

/* Issue, label and milestone schemas */

export const labelColorSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{6}$/, "Use a six-digit hex colour, for example 8b5cf6")
  .transform((value) => value.toLowerCase());

export const createLabelSchema = z.object({
  name: z.string().trim().min(1, "A label name is required").max(50, "Use at most 50 characters"),
  color: labelColorSchema.default("8b5cf6"),
  description: z.string().trim().max(200, "Use at most 200 characters").nullable().optional(),
});

export const updateLabelSchema = z
  .object({
    name: z.string().trim().min(1).max(50).optional(),
    color: labelColorSchema.optional(),
    description: z.string().trim().max(200).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Send at least one field to update.");

export const dueDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date format YYYY-MM-DD")
  .nullable()
  .optional();

export const createMilestoneSchema = z.object({
  title: z.string().trim().min(1, "A milestone title is required").max(120, "Use at most 120 characters"),
  description: z.string().trim().max(1000).nullable().optional(),
  dueDate: dueDateSchema,
});

export const updateMilestoneSchema = z
  .object({
    title: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    dueDate: dueDateSchema,
    state: z.enum(["open", "closed"]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Send at least one field to update.");

export const issueStateSchema = z.enum(["open", "closed"]);

export const createIssueSchema = z.object({
  title: z.string().trim().min(1, "A title is required").max(200, "Use at most 200 characters"),
  body: z.string().max(20000, "Use at most 20000 characters").nullable().optional(),
  labelIds: z.array(z.string().max(100)).max(20).optional(),
  milestoneId: z.string().max(100).nullable().optional(),
  assigneeIds: z.array(z.string().max(100)).max(10).optional(),
});

export const updateIssueSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    body: z.string().max(20000).nullable().optional(),
    state: issueStateSchema.optional(),
    labelIds: z.array(z.string().max(100)).max(20).optional(),
    milestoneId: z.string().max(100).nullable().optional(),
    assigneeIds: z.array(z.string().max(100)).max(10).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Send at least one field to update.");

export const issueQuerySchema = paginationSchema.extend({
  state: z.enum(["open", "closed", "all"]).default("open"),
  label: z.string().max(100).optional(),
  milestone: z.string().max(100).optional(),
  assignee: z.string().max(100).optional(),
  q: z.string().max(200).optional(),
});

export const commentBodySchema = z.object({
  body: z.string().trim().min(1, "Write a comment first").max(10000, "Use at most 10000 characters"),
});

/* Pull request schemas */

export const pullRequestStateSchema = z.enum(["open", "closed"]);

export const createPullRequestSchema = z
  .object({
    title: z.string().trim().min(1, "A title is required").max(200, "Use at most 200 characters"),
    body: z.string().max(20000).nullable().optional(),
    baseBranch: z.string().trim().min(1, "Choose a base branch").max(200),
    headBranch: z.string().trim().min(1, "Choose a head branch").max(200),
    isDraft: z.boolean().default(false),
  })
  .refine((value) => value.baseBranch !== value.headBranch, {
    message: "Choose two different branches",
    path: ["headBranch"],
  });

export const updatePullRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    body: z.string().max(20000).nullable().optional(),
    state: pullRequestStateSchema.optional(),
    isDraft: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Send at least one field to update.");

export const reviewSchema = z.object({
  state: z.enum(["approved", "changes_requested", "commented"]),
  body: z.string().max(10000).nullable().optional(),
});

export const requestReviewSchema = z.object({
  userId: z.string().min(1).max(100),
});

export const reviewCommentSchema = z.object({
  path: z.string().trim().max(500).optional(),
  line: z.coerce.number().int().min(1).max(1000000).optional(),
  body: z.string().trim().min(1, "Write a comment first").max(10000),
});

export const mergePullRequestSchema = z.object({
  method: z.enum(["merge", "squash"]).default("merge"),
});

export const notificationsQuerySchema = paginationSchema;

/* Organization, team and project schemas */

export const organizationRoleSchema = z.enum([
  "owner",
  "administrator",
  "maintainer",
  "developer",
  "viewer",
]);

export const organizationNameSchema = z
  .string()
  .trim()
  .min(2, "Use at least 2 characters")
  .max(60, "Use at most 60 characters");

export const createOrganizationSchema = z.object({
  name: organizationNameSchema,
  description: z.string().trim().max(280, "Use at most 280 characters").nullable().optional(),
});

export const updateOrganizationSchema = z
  .object({
    name: organizationNameSchema.optional(),
    description: z.string().trim().max(280).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Send at least one field to update.");

export const addOrganizationMemberSchema = z.object({
  username: usernameSchema,
  role: organizationRoleSchema.default("developer"),
});

export const updateOrganizationMemberSchema = z.object({
  role: organizationRoleSchema,
});

export const createTeamSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters").max(60, "Use at most 60 characters"),
  description: z.string().trim().max(280).nullable().optional(),
});

export const updateTeamSchema = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    description: z.string().trim().max(280).nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Send at least one field to update.");

export const teamMemberSchema = z.object({ username: usernameSchema });

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, "A board name is required").max(60, "Use at most 60 characters"),
  description: z.string().trim().max(280).nullable().optional(),
});

export const createProjectColumnSchema = z.object({
  name: z.string().trim().min(1, "A column name is required").max(40, "Use at most 40 characters"),
});

export const createProjectCardSchema = z
  .object({
    columnId: z.string().min(1).max(100),
    issueId: z.string().min(1).max(100).nullable().optional(),
    note: z.string().trim().max(500, "Use at most 500 characters").nullable().optional(),
  })
  .refine((value) => Boolean(value.issueId) !== Boolean(value.note), {
    message: "Choose an issue or write a note, not both",
    path: ["note"],
  });

export const updateProjectCardSchema = z.object({
  columnId: z.string().min(1).max(100),
});

/* Search and analytics schemas */

export const searchTypeSchema = z.enum([
  "all",
  "repositories",
  "issues",
  "pull-requests",
  "users",
  "organizations",
]);

export const searchQuerySchema = z.object({
  q: z.string().trim().min(2, "Type at least 2 characters").max(100, "Use at most 100 characters"),
  type: searchTypeSchema.default("all"),
});

/* ------------------------------------------------------------------ */
/* API types                                                          */
/* ------------------------------------------------------------------ */

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;
export type CreateRepositoryInput = z.infer<typeof createRepositorySchema>;
export type CreateLabelInput = z.infer<typeof createLabelSchema>;
export type UpdateLabelInput = z.infer<typeof updateLabelSchema>;
export type CreateMilestoneInput = z.infer<typeof createMilestoneSchema>;
export type UpdateMilestoneInput = z.infer<typeof updateMilestoneSchema>;
export type CreateIssueInput = z.infer<typeof createIssueSchema>;
export type UpdateIssueInput = z.infer<typeof updateIssueSchema>;
export type CreatePullRequestInput = z.infer<typeof createPullRequestSchema>;
export type UpdatePullRequestInput = z.infer<typeof updatePullRequestSchema>;
export type ReviewInput = z.infer<typeof reviewSchema>;
export type ReviewCommentInput = z.infer<typeof reviewCommentSchema>;
export type UpdateRepositoryInput = z.infer<typeof updateRepositorySchema>;
export type ImportRepositoryInput = z.infer<typeof importRepositorySchema>;
export type CreateOrganizationInput = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationInput = z.infer<typeof updateOrganizationSchema>;
export type AddOrganizationMemberInput = z.infer<typeof addOrganizationMemberSchema>;
export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type TeamMemberInput = z.infer<typeof teamMemberSchema>;
export type CreateProjectInput = z.infer<typeof createProjectSchema>;
export type CreateProjectCardInput = z.infer<typeof createProjectCardSchema>;
export type SearchInput = z.infer<typeof searchQuerySchema>;
export type SearchType = z.infer<typeof searchTypeSchema>;

export interface PublicUser {
  id: string;
  username: string;
  name: string;
  bio: string | null;
  location: string | null;
  website: string | null;
  company: string | null;
  avatarUrl: string | null;
  createdAt: string;
}

export interface SessionUser extends PublicUser {
  email: string;
  emailVerified: boolean;
  preferences: UserPreferences;
}

export interface UserPreferences {
  theme: "dark" | "light" | "system";
  emailNotifications: boolean;
  notificationDigest: "off" | "daily" | "weekly";
}

export type OrganizationRole = "owner" | "administrator" | "maintainer" | "developer" | "viewer";

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  avatarUrl: string | null;
  /** The viewer's role, or null for a visitor who is not a member. */
  role: OrganizationRole | null;
  memberCount: number;
  repositoryCount: number;
}

export interface OrganizationMember extends UserRef {
  role: OrganizationRole;
  joinedAt: string;
}

export interface TeamMember extends UserRef {
  role: "maintainer" | "member";
}

export interface TeamSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  memberCount: number;
  members: TeamMember[];
}

export interface OrganizationDetail extends OrganizationSummary {
  createdAt: string;
  canManage: boolean;
  members: OrganizationMember[];
  teams: TeamSummary[];
  repositories: RepositorySummary[];
}

export interface ProjectCard {
  id: string;
  columnId: string;
  issueId: string | null;
  issueNumber: number | null;
  issueTitle: string | null;
  issueState: "open" | "closed" | null;
  note: string | null;
  position: number;
  createdAt: string;
}

export interface ProjectColumn {
  id: string;
  name: string;
  position: number;
  cards: ProjectCard[];
}

export interface ProjectSummary {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  columns: ProjectColumn[];
}

export interface SearchIssueHit {
  id: string;
  number: number;
  title: string;
  state: "open" | "closed";
  updatedAt: string;
  repository: RepositoryRef;
}

export interface SearchPullRequestHit {
  id: string;
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  updatedAt: string;
  repository: RepositoryRef;
}

export interface SearchOrganizationHit {
  id: string;
  name: string;
  slug: string;
  description: string | null;
}

export interface SearchResults {
  query: string;
  type: SearchType;
  repositories: RepositorySummary[];
  issues: SearchIssueHit[];
  pullRequests: SearchPullRequestHit[];
  users: PublicUser[];
  organizations: SearchOrganizationHit[];
}

export interface InsightWeek {
  weekStart: string;
  issues: number;
  pullRequests: number;
  commits: number;
}

export interface InsightContributor {
  user: UserRef;
  commits: number;
  issues: number;
  pullRequests: number;
}

export interface RepositoryInsights {
  totals: {
    openIssues: number;
    closedIssues: number;
    openPullRequests: number;
    mergedPullRequests: number;
    closedPullRequests: number;
    commits: number;
    contributors: number;
  };
  weeks: InsightWeek[];
  labels: Array<{ id: string; name: string; color: string; count: number }>;
  contributors: InsightContributor[];
}

export interface RepositorySummary {
  id: string;
  name: string;
  description: string | null;
  visibility: "public" | "private";
  defaultBranch: string;
  updatedAt: string;
  ownerUsername: string;
  source: "native" | "github";
}

export interface RepositoryDetail extends RepositorySummary {
  archived: boolean;
  createdAt: string;
  githubFullName: string | null;
  htmlUrl: string | null;
  role: RepositoryRole;
  canManage: boolean;
  canWrite: boolean;
}

export type RepositoryRole = "owner" | "administrator" | "maintainer" | "developer" | "viewer";

export interface BranchSummary {
  name: string;
  isDefault: boolean;
  headSha: string | null;
  updatedAt: string;
}

export interface CommitSummary {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  authorLogin: string | null;
  committedAt: string;
  additions: number;
  deletions: number;
  filesChanged: number;
  htmlUrl: string | null;
}

export interface RepositoryFileEntry {
  name: string;
  path: string;
  type: "file" | "dir";
  size: number;
  sha: string | null;
}

export interface TreeData {
  ref: string;
  path: string;
  entries: RepositoryFileEntry[];
  truncated: boolean;
}

export interface BlobData {
  path: string;
  name: string;
  ref: string;
  size: number;
  text: string | null;
  binary: boolean;
  truncated: boolean;
  htmlUrl: string | null;
}

export interface ReadmeData {
  path: string;
  ref: string;
  text: string | null;
  truncated: boolean;
}

/* ---------------------------------------------------------------- */
/* Issues, labels, milestones and pull requests                     */
/* ---------------------------------------------------------------- */

export interface UserRef {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
}

export interface RepositoryMember extends UserRef {
  role: RepositoryRole;
}

export interface LabelSummary {
  id: string;
  name: string;
  color: string;
  description: string | null;
  issueCount: number;
}

export interface MilestoneSummary {
  id: string;
  title: string;
  description: string | null;
  dueDate: string | null;
  state: "open" | "closed";
  openIssues: number;
  closedIssues: number;
}

export interface RepositoryRef {
  ownerUsername: string;
  name: string;
}

export interface IssueSummary {
  id: string;
  number: number;
  title: string;
  state: "open" | "closed";
  author: UserRef | null;
  labels: LabelSummary[];
  assignees: UserRef[];
  milestone: { id: string; title: string } | null;
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  repository: RepositoryRef;
}

export interface IssueComment {
  id: string;
  body: string;
  author: UserRef | null;
  createdAt: string;
  updatedAt: string;
}

export interface IssueDetail extends IssueSummary {
  body: string | null;
  comments: IssueComment[];
}

export type ReviewState = "pending" | "approved" | "changes_requested" | "commented";

export interface PullRequestReview {
  id: string;
  reviewer: UserRef;
  state: ReviewState;
  body: string | null;
  requestedAt: string;
  submittedAt: string | null;
}

export interface PullRequestComment {
  id: string;
  body: string;
  path: string | null;
  line: number | null;
  author: UserRef | null;
  createdAt: string;
}

export interface PullRequestSummary {
  id: string;
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  isDraft: boolean;
  author: UserRef | null;
  baseBranch: string;
  headBranch: string;
  reviewers: PullRequestReview[];
  commentCount: number;
  createdAt: string;
  updatedAt: string;
  repository: RepositoryRef;
}

export interface DiffFile {
  path: string;
  previousPath: string | null;
  status: "added" | "removed" | "modified" | "renamed";
  additions: number;
  deletions: number;
  /** Unified patch text. Null when the host could not provide one. */
  patch: string | null;
}

export interface DiffData {
  base: string;
  head: string;
  aheadBy: number;
  behindBy: number;
  files: DiffFile[];
  additions: number;
  deletions: number;
  /** False when there is no real source for a diff, for example two empty branches. */
  available: boolean;
  message: string | null;
  truncated: boolean;
}

export interface MergeCheck {
  mergeable: boolean;
  reasons: string[];
  approvals: number;
  changesRequested: number;
  pendingReviews: number;
  diffAvailable: boolean;
}

export interface PullRequestDetail extends PullRequestSummary {
  body: string | null;
  mergeCommitSha: string | null;
  mergedAt: string | null;
  closedAt: string | null;
  diff: DiffData;
  mergeCheck: MergeCheck;
  comments: PullRequestComment[];
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  url: string;
  readAt: string | null;
  createdAt: string;
  repository: RepositoryRef | null;
  actorUsername: string | null;
}

export interface NotificationPageData {
  notifications: NotificationItem[];
  unreadCount: number;
  nextCursor: string | null;
}

export interface ActivityItem {
  id: string;
  type: string;
  message: string;
  createdAt: string;
  actorUsername: string | null;
}

export interface DashboardData {
  repositories: RepositorySummary[];
  assignedIssues: Array<{
    id: string;
    number: number;
    title: string;
    status: string;
    repositoryName: string;
    repositoryOwner: string;
    updatedAt: string;
  }>;
  openPullRequests: Array<{
    id: string;
    number: number;
    title: string;
    status: string;
    repositoryName: string;
    repositoryOwner: string;
    updatedAt: string;
  }>;
  activity: ActivityItem[];
  /** Modules that this deployment does not include yet. No placeholder data is shown. */
  pendingModules: string[];
  unreadNotificationCount: number;
  stats: {
    repositoryCount: number;
    openIssueCount: number;
    openPullRequestCount: number;
    organizationCount: number;
  };
}

export interface ProfileData {
  user: PublicUser;
  repositories: RepositorySummary[];
  organizations: Array<{ id: string; name: string; slug: string; role: string }>;
  contributions: Array<{ date: string; count: number }>;
  isSelf: boolean;
}

export interface GithubIntegrationStatus {
  /** The server has an OAuth client id and secret. */
  configured: boolean;
  connected: boolean;
  login: string | null;
  scopes: string | null;
  connectedAt: string | null;
  lastSyncedAt: string | null;
}

export interface GithubRepository {
  githubId: string;
  fullName: string;
  name: string;
  description: string | null;
  isPrivate: boolean;
  defaultBranch: string;
  language: string | null;
  stars: number;
  updatedAt: string;
  importedId: string | null;
}

export interface ApiError {
  error: { code: string; message: string; fields?: Record<string, string> };
}

export interface ApiSuccess<T> {
  data: T;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export const RESERVED_USERNAMES = [
  "admin",
  "api",
  "dashboard",
  "explore",
  "login",
  "logout",
  "new",
  "notifications",
  "organizations",
  "privacy",
  "repositories",
  "settings",
  "sign-in",
  "sign-up",
  "support",
  "terms",
  "u",
  "users",
];
