/**
 * One place that decides what a client is told when the service layer throws.
 *
 * ## What was wrong
 *
 * Seven route modules each carried their own copy of this:
 *
 *   const fail = (res, error) => res.status(409).json({
 *     code: error?.message, message: error?.message });
 *
 * That is two defects at once.
 *
 * 1. **Every** failure was reported as `409 Conflict`. A corrupt ledger, a filesystem
 *    error and a programming TypeError were all announced as a client-side conflict.
 *    A client obeying HTTP semantics would retry a request that had actually failed on
 *    the server, and an operator reading the status code would conclude the request was
 *    the problem when the service was.
 * 2. `error.message` was returned verbatim. For a domain error that string is a code,
 *    which is fine. For anything else it is whatever the runtime or the filesystem said,
 *    and those routinely embed absolute paths, internal identifiers and occasionally
 *    credential echoes. That is an information disclosure to every caller.
 *
 * The global handler had the same leak: it forwarded `err.message` for anything that
 * escaped the routes, and labelled every one of them a malformed context error.
 *
 * ## The rule
 *
 * A message is publishable only if this codebase wrote it. Anything not in the table
 * below is treated as an internal fault: it is logged in full, and the client receives a
 * stable code plus a correlation id it can quote. The correlation id is what makes the
 * log findable without telling the caller anything about the internals.
 */

import { randomUUID } from 'node:crypto';
import { OperationalError } from './operationalError';

export interface ClassifiedError {
  status: number;
  code: string;
  message: string;
  retryAfterSeconds?: number;
  details?: Record<string, unknown>;
  /** Present only on 500s. Quote this to an operator; it reveals nothing itself. */
  incidentId?: string;
  /** True when the failure was not a recognised domain condition. */
  internal: boolean;
  /**
   * The raw message, for the log only. It is never serialised into a response; this is
   * how an operator gets the real cause while the client gets only the incident id.
   */
  originalMessage?: string;
}

interface DomainRule {
  status: number;
  message: string;
  retryAfterSeconds?: number;
}

/**
 * Built from the codes the service layer actually throws, not from a naming convention.
 * Each message is written here, so each is safe to publish.
 */
const DOMAIN_ERRORS: Readonly<Record<string, DomainRule>> = Object.freeze({
  // ── Missing resources ──────────────────────────────────────────────────────
  AGENT_RUN_NOT_FOUND: { status: 404, message: 'No such agent run.' },
  APPROVAL_NOT_FOUND: { status: 404, message: 'No such approval.' },
  AUTONOMY_SESSION_NOT_FOUND: { status: 404, message: 'No such autonomy session.' },
  BACKUP_FILE_NOT_FOUND: { status: 404, message: 'No such backup file.' },
  BACKUP_NOT_FOUND: { status: 404, message: 'No such backup.' },
  BUILD_OUTPUT_NOT_FOUND: { status: 404, message: 'No build output for this project.' },
  CLIENT_WORKSPACE_NOT_FOUND: { status: 404, message: 'No such client workspace.' },
  COMPLETION_TASK_NOT_FOUND: { status: 404, message: 'No such completion task.' },
  EXECUTION_MANIFEST_NOT_FOUND: { status: 404, message: 'No execution manifest for this project.' },
  FACTORY_JOB_NOT_FOUND: { status: 404, message: 'No such factory job.' },
  FAILURE_NOT_FOUND: { status: 404, message: 'No such failure record.' },
  HANDOVER_NOT_FOUND: { status: 404, message: 'No such handover.' },
  HOSTED_DEPLOYMENT_NOT_FOUND: { status: 404, message: 'No such hosted deployment.' },
  HOSTED_ROLLBACK_TARGET_NOT_FOUND: { status: 404, message: 'No such rollback target.' },
  HOSTED_SOURCE_ARTIFACT_NOT_FOUND: { status: 404, message: 'No source artifact for this deployment.' },
  HOSTED_TARGET_NOT_FOUND: { status: 404, message: 'No such deployment target.' },
  MODEL_PROVIDER_NOT_FOUND: { status: 404, message: 'No such model provider.' },
  OBSERVATION_NOT_FOUND: { status: 404, message: 'No such observation.' },
  PROJECT_NOT_FOUND: { status: 404, message: 'No such project.' },
  QUEUE_JOB_NOT_FOUND: { status: 404, message: 'No such queue job.' },
  REPOSITORY_CONTEXT_NOT_FOUND: { status: 404, message: 'No repository context for this project.' },
  SANDBOX_POLICY_NOT_FOUND: { status: 404, message: 'No such sandbox policy.' },
  TASK_DOCUMENT_NOT_FOUND: { status: 404, message: 'No such task document.' },
  LOOP_RUN_NOT_FOUND: { status: 404, message: 'No such loop run.' },
  WORKTREE_NOT_FOUND: { status: 404, message: 'No such worktree.' },
  LOOP_TARGET_NOT_BRANCH: { status: 409, message: 'The worktree-parallel driver can only merge onto a checked-out branch.' },
  WORKTREE_CREATION_FAILED: { status: 409, message: 'A worktree could not be created for a unit.' },
  PR_NOT_FOUND: { status: 404, message: 'No pull request record for this run.' },
  PR_HEAD_REF_CREATION_FAILED: { status: 409, message: 'The reviewable branch could not be created or refreshed.' },
  PR_GITHUB_TOKEN_REQUIRED: { status: 403, message: 'Opening a GitHub pull request requires an allowlisted token secret reference.' },
  PR_GITHUB_AUTH_FAILED: { status: 403, message: 'The GitHub API refused the pull request credential.' },
  PR_GITHUB_HEAD_REQUIRED: { status: 422, message: 'A pushed head branch must be named before a GitHub pull request can be opened.' },
  PR_GITHUB_REPO_REQUIRED: { status: 422, message: 'A repository in owner/name form must be named for a GitHub pull request.' },
  PR_GITHUB_REPO_MALFORMED: { status: 422, message: 'The repository must look like owner/name.' },
  PR_GITHUB_UNPROCESSABLE: { status: 422, message: 'GitHub refused the pull request payload.' },
  PR_GITHUB_OPEN_FAILED: { status: 502, message: 'GitHub did not open the pull request.' },
  PR_MODE_UNSUPPORTED: { status: 422, message: 'The pull request mode must be local or github.' },

  // ── Policy and state preconditions raised by the orchestration services ────
  APPROVAL_REQUIRED: { status: 403, message: 'This action requires an approval decision first.' },
  AUTONOMY_ACTION_NOT_ALLOWED: { status: 403, message: 'This action is not permitted under the autonomy policy.' },
  COMPLETION_TASKS_PENDING: { status: 409, message: 'Completion tasks are still pending.' },
  INVALID_FACTORY_TRANSITION: { status: 409, message: 'That status transition is not allowed for a factory job.' },
  EXECUTION_MODE_UNSUPPORTED: { status: 409, message: 'The doctrine asks for an execution mode this driver does not implement.' },
  GATE_REFUSED: { status: 409, message: 'A stage gate refused to continue; the recorded run names the gate and the reason.' },
  REPO_NOT_CLEAN: { status: 409, message: 'The repository has uncommitted changes. The loop starts only from a clean tree.' },
  ATTEMPT_CAP_REACHED: { status: 409, message: 'This unit has used every attempt doctrine allows.' },
  LOOP_RUN_INCOMPATIBLE: { status: 409, message: 'That run cannot be resumed: the task document, the doctrine or the repository changed after it started.' },
  HARD_STOP: { status: 409, message: 'The run reached one of its hard stops and ended rather than continuing.' },
  AGENT_DEPENDENCY_NOT_FOUND: { status: 404, message: 'No such agent dependency.' },
  MODEL_PROVIDER_DISCOVERY_FAILED: { status: 502, message: 'The provider model list could not be retrieved.' },
  MODEL_PROVIDER_REDIRECT_NOT_ALLOWED: { status: 502, message: 'The provider redirected the request, which is not permitted.' },
  MODEL_PROVIDER_REQUEST_FAILED: { status: 502, message: 'The provider request did not succeed.' },

  // ── Ledger structural faults. The service cannot interpret its own data. ───
  GATE_NOT_IMPLEMENTED: { status: 500, message: 'A stage gate named by the doctrine has no implementation.' },
  LEDGER_COLLECTION_INVALID: { status: 500, message: 'The ledger could not be interpreted.', retryAfterSeconds: 5 },
  LEDGER_COLLECTION_UNKNOWN: { status: 500, message: 'The ledger contains an unknown collection.', retryAfterSeconds: 5 },
  LEDGER_VERSION_UNSUPPORTED: { status: 500, message: 'The ledger version is not supported by this build.', retryAfterSeconds: 5 },
  LEDGER_VERSION_FUTURE: { status: 500, message: 'The ledger was written by a newer build and cannot be safely read.', retryAfterSeconds: 5 },
  LEDGER_VERSION_INVALID: { status: 500, message: 'The ledger version is not a valid version number.', retryAfterSeconds: 5 },

  // ── Caller supplied something invalid ──────────────────────────────────────
  AGENT_TASK_IDS_MUST_BE_UNIQUE: { status: 400, message: 'Task ids must be unique within an agent run.' },
  AGENT_TASKS_REQUIRED: { status: 400, message: 'At least one task is required.' },
  FILE_PATH_REQUIRED: { status: 400, message: 'A file path is required.' },
  PATH_MISSING: { status: 400, message: 'A path is required.' },
  MODEL_PROVIDER_BASE_URL_REQUIRED: { status: 400, message: 'A base URL is required for this provider kind.' },
  MODEL_PROVIDER_ID_REQUIRED: { status: 400, message: 'A provider id is required.' },
  MODEL_PROVIDER_MALFORMED_URL: { status: 400, message: 'The provider URL is not a valid URL.' },
  MODEL_PROVIDER_MODEL_REQUIRED: { status: 400, message: 'A model name is required.' },
  MODEL_PROVIDER_SYSTEM_PROMPT_REQUIRED: { status: 400, message: 'A system prompt is required.' },
  MODEL_PROVIDER_TASK_REQUIRED: { status: 400, message: 'A task is required.' },
  MODEL_PROVIDER_KIND_NOT_RECOGNIZED: { status: 400, message: 'That model provider kind is not supported.' },
  MODEL_PROVIDER_URL_MALFORMED_URL: { status: 400, message: 'The provider URL is not a valid URL.' },
  MODEL_PROVIDER_URL_INVALID: { status: 400, message: 'The provider URL is not permitted.' },
  MODEL_PROVIDER_HOST_NOT_ALLOWED: { status: 403, message: 'That provider host is not on the allowlist.' },
  MODEL_PROVIDER_ADDRESS_NOT_ALLOWED: { status: 403, message: 'That provider address is not permitted for outbound calls.' },

  // A niche the platform recognises but cannot serve. 403 rather than 404: the niche exists
  // and is a legitimate part of the taxonomy, the service is declining to act on it. It is
  // NOT a 400, because the caller's payload is correct -- reporting a bad request here would
  // send an integrator to fix a document that was never the problem. It is NOT a 501 either,
  // because this is a product boundary rather than an absent implementation detail, and 501
  // invites a retry that will never succeed.
  //
  // The message is fixed and public: it must not echo the caller's payload, and it must not
  // enumerate which niches ARE served, because that is an invitation to probe the boundary.
  // The detailed reason travels in the `details` field of the thrown response, which the
  // handler classifies rather than forwards.
  NICHE_NOT_SERVED: { status: 403, message: 'This platform does not serve that industry niche.' },
  OUTCOME_NOTE_REQUIRED: { status: 400, message: 'An outcome note is required.' },
  PROJECT_ID_REQUIRED: { status: 400, message: 'A project id is required.' },
  READINESS_CRITERION_NOT_RECOGNIZED: { status: 400, message: 'That readiness criterion is not recognized.' },
  SANDBOX_SECRET_REFERENCE_INVALID: { status: 400, message: 'That secret reference is not valid.' },
  TENANT_CONTEXT_REQUIRED: { status: 400, message: 'A tenant context is required.' },
  USAGE_SOURCE_REQUIRED: { status: 400, message: 'A usage event must name its source.' },
  USAGE_TOKENS_INVALID: { status: 400, message: 'A usage figure must be a whole, non-negative number of tokens.' },

  // ── Refused by policy. The request was understood and denied on purpose. ────
  EXECUTION_SOURCE_OUTSIDE_APPROVED_WORKSPACE: { status: 403, message: 'The source path is outside the approved workspace.' },
  MODEL_PROVIDER_SECRET_REF_NOT_ALLOWED: { status: 403, message: 'That secret reference is not permitted for outbound calls.' },
  MODEL_PROVIDER_URL_SCHEME_NOT_ALLOWED: { status: 403, message: 'That URL scheme is not permitted for outbound calls.' },
  PATH_DOES_NOT_EXIST: { status: 404, message: 'That path does not exist.' },
  PATH_NOT_A_DIRECTORY: { status: 400, message: 'That path is not a directory.' },
  REPOSITORY_OUTSIDE_APPROVED_WORKSPACE: { status: 403, message: 'The repository is outside the approved workspace.' },
  REPOSITORY_SOURCE_OUTSIDE_APPROVED_WORKSPACE: { status: 403, message: 'The repository source is outside the approved workspace.' },
  SANDBOX_ALLOWLIST_REQUIRED: { status: 403, message: 'A sandbox allowlist is required for this execution.' },
  SANDBOX_SOURCE_OUTSIDE_APPROVED_WORKSPACE: { status: 403, message: 'The sandbox source is outside the approved workspace.' },
  AUTONOMY_APPROVAL_REQUIRED: { status: 403, message: 'This step requires an autonomy approval decision first.' },

  // The path guard takes its code as a parameter, so these never appear as a literal in a
  // `throw new Error('...')` and are easy to miss when auditing which codes are covered.
  // Each names a distinct call site's boundary; all of them are the same decision.
  PATH_OUTSIDE_APPROVED_WORKSPACE: { status: 403, message: 'That path is outside the approved workspace.' },
  FILE_OUTSIDE_REPOSITORY: { status: 403, message: 'That file is outside the repository.' },
  PROJECT_OUTSIDE_APPROVED_WORKSPACE: { status: 403, message: 'The project repository is outside the approved workspace.' },
  QUALITY_REPOSITORY_OUTSIDE_APPROVED_WORKSPACE: { status: 403, message: 'The repository is outside the approved workspace.' },
  PATH_UNRESOLVABLE: { status: 400, message: 'That path could not be resolved.' },

  // ── Caller sent a payload that failed validation ───────────────────────────
  INVALID_EVIDENCE: { status: 400, message: 'The evidence payload is not valid.' },
  INVALID_FACTORY_JOB: { status: 400, message: 'A factory job requires a title, a problem, and a desired outcome.' },
  INVALID_PRODUCT_BRIEF: { status: 400, message: 'The product brief is not valid.' },
  INVALID_REPAIR_LOOP: { status: 400, message: 'The repair loop payload is not valid.' },
  INVALID_QUALITY_SNAPSHOT: { status: 400, message: 'A quality snapshot requires a product name, a numeric score, dimensions, and evidence kinds.' },
  INVALID_CONTEXT_REFRESH: { status: 400, message: 'A context refresh requires a repository and a source path.' },
  INVALID_PATTERN_PROMOTION: { status: 400, message: 'A pattern promotion requires a repository, a pattern, and an adapter.' },
  MALFORMED_CONTEXT: { status: 400, message: 'The request context is malformed.' },

  // ── State preconditions. The request is valid; the resource is not ready. ──
  APPROVAL_ALREADY_DECIDED: { status: 409, message: 'That approval has already been decided.' },
  AUTONOMY_COST_BUDGET_EXCEEDED: { status: 409, message: 'The autonomy cost budget is exhausted.' },
  AUTONOMY_SESSION_NOT_ACTIVE: { status: 409, message: 'The autonomy session is not active.' },
  AUTONOMY_STEP_BUDGET_EXCEEDED: { status: 409, message: 'The autonomy step budget is exhausted.' },
  // Sprint 27 (WP-6, as renumbered): the daily AI-token allowance is enforced before the model
  // is called. 429 is honest: the request is fine, the tenant is momentarily out of allowance,
  // and the day boundary decides when to retry. The companion AI_BUDGET_UNKNOWN is an internal
  // configuration fault (no measurable allowance), so it is 500, never a retryable 4xx.
  AI_BUDGET_EXCEEDED: { status: 429, message: 'The tenant has spent its daily AI-token allowance; enrichment is refused until the UTC day resets.' },
  AI_BUDGET_UNKNOWN: { status: 500, message: 'The tenant has no measurable daily AI-token allowance; enrichment is refused rather than run unbudgeted.' },
  DELIVERY_EVIDENCE_REQUIRED: { status: 409, message: 'Delivery evidence is required before this step.' },
  HOSTED_DEPLOYMENT_APPROVAL_REQUIRED: { status: 409, message: 'This deployment requires an approval decision first.' },
  HOSTED_TARGET_SECRET_REFERENCE_REQUIRED: { status: 409, message: 'This target requires a secret reference.' },
  PASSED_PROOF_REQUIRES_OBSERVATION: { status: 409, message: 'A passed proof requires an observation.' },
  PASSED_VERIFICATION_REQUIRED: { status: 409, message: 'Verification must pass before this step.' },
  PREVIEW_REQUIRED: { status: 409, message: 'A preview is required before this step.' },
  RELEASE_ENTRYPOINT_NOT_FOUND: { status: 409, message: 'No release entrypoint is configured for this project.' },
  ROLLBACK_TARGET_UNHEALTHY: { status: 409, message: 'The rollback target is not healthy.' },

  // ── Upstream or local infrastructure. The caller may retry. ────────────────
  LEDGER_ANOTHER_WRITER_ACTIVE: { status: 503, message: 'The ledger is held by another writer. Retry shortly.', retryAfterSeconds: 5 },
  MODEL_PROVIDER_NOT_AVAILABLE: { status: 503, message: 'The model provider is unavailable. Retry shortly.', retryAfterSeconds: 30 },
  MODEL_PROVIDER_REQUEST_TIMEOUT: { status: 503, message: 'The model provider timed out. Retry shortly.', retryAfterSeconds: 30 },
  MODEL_PROVIDER_TIMEOUT_OUT_OF_RANGE: { status: 400, message: 'The model request timeout must be between 15000 and 600000 milliseconds.' },
  MODEL_PROVIDER_REQUEST_UNSUPPORTED: { status: 503, message: 'The model provider rejected the request shape.', retryAfterSeconds: 30 },
  RESOURCE_EXHAUSTED: { status: 503, message: 'The host is out of memory or load. Retry shortly.', retryAfterSeconds: 30 },
  ROLLBACK_TARGET_NOT_FOUND: { status: 409, message: 'No rollback target is available.' },

  // ── Repository is not usable as a repository ───────────────────────────────
  AGENT_REPOSITORY_NOT_GIT: { status: 400, message: 'That path is not a git repository.' },
  EXECUTION_SOURCE_NOT_GIT: { status: 400, message: 'The execution source is not a git repository.' },
  PROJECT_REPOSITORY_NOT_GIT: { status: 400, message: 'The project repository is not a git repository.' },
  REPOSITORY_SOURCE_NOT_GIT: { status: 400, message: 'The repository source is not a git repository.' },
  SANDBOX_SOURCE_NOT_FOUND: { status: 404, message: 'No such sandbox source.' },

  // ── Doctrine configuration. The factory's own rulebook is unusable. ────────
  //   These reach an operator through the unattended-loop CLI (DoctrineService.load
  //   runs before any work starts), so they must publish by name. Their messages are
  //   fixed and free of the file/path detail the call sites carry, which stays in the
  //   log. Status is 500: the caller's request was fine; the configured rulebook was
  //   not, and that is an internal fault, not a refusal of the request.
  DOCTRINE_FILE_INVALID: { status: 500, message: 'A doctrine file could not be interpreted.' },
  DOCTRINE_FILE_MISSING: { status: 500, message: 'A doctrine file the manifest requires is missing.' },
  DOCTRINE_FILE_UNPARSEABLE: { status: 500, message: 'A doctrine file could not be parsed.' },
  DOCTRINE_GATE_UNKNOWN: { status: 500, message: 'The doctrine names a gate that does not exist.' },
  DOCTRINE_INVALID_VALUE: { status: 500, message: 'The doctrine contains a value that is not permitted.' },
  DOCTRINE_MANIFEST_INVALID: { status: 500, message: 'The doctrine manifest is not valid.' },
  DOCTRINE_MANIFEST_MISMATCH: { status: 500, message: 'The doctrine does not match its manifest; the run refuses to start.' },
  DOCTRINE_MANIFEST_MISSING: { status: 500, message: 'The doctrine manifest is missing.' },
  DOCTRINE_MISSING_KEY: { status: 500, message: 'The doctrine is missing a required key.' },
  DOCTRINE_ROOT_INSIDE_TARGET_REPOSITORY: { status: 403, message: 'The doctrine root is inside the target repository; a repository cannot supply the rules it is judged by.' },
  DOCTRINE_ROOT_MISSING: { status: 500, message: 'No doctrine root was found at the configured location.' },
  DOCTRINE_STAGE_UNKNOWN: { status: 500, message: 'The doctrine declares a stage that does not exist.' },
  DOCTRINE_UNKNOWN_KEY: { status: 500, message: 'The doctrine contains a key that is not recognised.' },
  MODEL_ASSIGNMENT_INVALID: { status: 400, message: 'A model assignment in the doctrine is not in the required form.' },
  MODEL_ROLE_UNKNOWN: { status: 500, message: 'The doctrine assigns a model to a role that does not exist.' },

  // Sprint 31 (WP-1): the sandbox preflight. A run whose doctrine enables the sandbox refuses
  // to start unless bubblewrap is present and can actually unshare. These describe the host and
  // its configuration, not the caller's request, so they are 500 by the same reasoning as the
  // DOCTRINE_* codes above: publishing them by name lets an operator fix the host, while the
  // path-bearing detail stays in the log.
  SANDBOX_BACKEND_UNSUPPORTED: { status: 500, message: 'The doctrine asks for a sandbox backend this build does not implement.' },
  SANDBOX_BINARY_MISSING: { status: 500, message: 'The sandbox executable the doctrine names is not installed on this host.' },
  SANDBOX_BINARY_UNUSABLE: { status: 500, message: 'The sandbox executable is installed but cannot create a container on this host.' },

  // ── Unattended loop: refusals raised at the run boundary. ──────────────────
  //   A cron job scraping the CLI's exit-1 line must see the reason. Every one of
  //   these was invisible to the source scan's first two regexes (they are raised by
  //   a helper or with a single-quoted `new Error`), so each degraded to
  //   `INTERNAL_ERROR` plus an incident id the CLI never logged. They publish by name.
  GIT_COMMAND_FAILED: { status: 409, message: 'A git command failed during the unit commit.' },
  GROUND_TRUTH_REQUIRED: { status: 409, message: 'Ground truth did not pass, so this unit cannot be committed.' },
  IMPLEMENTER_OUTPUT_EMPTY: { status: 409, message: 'The implementer returned no output for this attempt.' },
  IMPLEMENTER_OUTPUT_MALFORMED: { status: 409, message: 'The implementer output does not match the required format.' },
  IMPLEMENTER_OUTPUT_TOO_LARGE: { status: 413, message: 'The implementer output exceeded the permitted size.' },
  IMPLEMENTER_PATH_INVALID: { status: 400, message: 'The implementer returned a file path that is refused.' },
  MODEL_NOT_REGISTERED_FOR_PROVIDER: { status: 409, message: 'The model the doctrine assigns is not registered on its provider.' },
  MODEL_PROVIDER_DISABLED: { status: 409, message: 'The model provider assigned to this run is disabled.' },
  MODEL_PROVIDER_NOT_REGISTERED: { status: 404, message: 'No model provider with that id is registered for this tenant.' },
  NOTHING_STAGED: { status: 409, message: 'This unit produced no changes to commit.' },
  RESOURCE_SAMPLE_UNAVAILABLE: { status: 503, message: 'The host could not be sampled; the run stops rather than proceeding unmeasured.', retryAfterSeconds: 5 },
  REVIEW_OUTPUT_EMPTY: { status: 409, message: 'The reviewer returned no output for this attempt.' },
  REVIEW_OUTPUT_MALFORMED: { status: 409, message: 'The reviewer output does not match the required format.' },
  REVIEW_OUTPUT_TOO_LARGE: { status: 413, message: 'The reviewer returned more findings than the cap allows.' },
  REVIEW_REJECTED_WITHOUT_FINDINGS: { status: 409, message: 'A reviewer rejection must record what to fix.' },
  SECRET_CONTENT_REFUSED: { status: 403, message: 'The staged content matches a refused secret pattern.' },
  SECRET_PATH_REFUSED: { status: 403, message: 'A changed path is refused because it is reserved for secrets.' },
  TARGET_DOCTRINE_LEAKED_INTO_RUN: { status: 403, message: 'A quarantined instruction file appeared in a run payload; the run refuses to continue.' },
  TARGET_REPOSITORY_NOT_GIT: { status: 400, message: 'That path is not a git repository.' },
  TASK_DOCUMENT_INVALID: { status: 400, message: 'The task document is not valid.' },

  // ── Remote control plane (sprint 24): submitting and drafting runs over HTTP. ──
  LOOP_REPO_REQUIRED: { status: 400, message: 'A target repository path is required.' },
  LOOP_REPO_OUTSIDE_WORKSPACE: { status: 403, message: 'The target repository is outside the approved workspace.' },
  LOOP_REPO_NOT_GIT: { status: 400, message: 'The target repository is not a git repository.' },
  LOOP_TASK_DOCUMENT_REQUIRED: { status: 400, message: 'A task document path is required.' },
  LOOP_TASK_DOCUMENT_OUTSIDE_WORKSPACE: { status: 403, message: 'The task document is outside the approved workspace.' },
  LOOP_RUN_ALREADY_ACTIVE: { status: 409, message: 'A run is already active for this repository; the loop is the only writer of the target tree.' },
  LOOP_GOAL_REQUIRED: { status: 400, message: 'A goal describing the intended outcome is required.' },
  LOOP_GOAL_MODEL_REQUIRED: { status: 400, message: 'A registered providerId and model are required to draft a goal.' },
  LOOP_GOAL_DRAFT_INVALID: { status: 422, message: 'The drafted task document was not accepted by the loop parser; the goal is too ambiguous to plan.' },
  LOOP_RUN_NOT_CANCELABLE: { status: 409, message: 'Only a running loop run can be cancelled.' },
  LOOP_CONFIRMATION_INVALID: { status: 400, message: 'The confirmation token is missing, expired or already used.' },
  // Sprint 34 (WP-8): tool applier — structured edits applied through an isolated worktree,
  // verified sandboxed, and gated behind human approval. These errors publish by name so a
  // caller scraping the CLI or HTTP response can see exactly what was refused and why.
  EXECUTION_OUTPUT_EMPTY: { status: 400, message: 'The model returned no output for this execution.' },
  EXECUTION_OUTPUT_MALFORMED: { status: 400, message: 'The model output does not match the required structured-edits format.' },
  EXECUTION_OUTPUT_NO_EDITS: { status: 400, message: 'The model output did not name any files to edit.' },
  EXECUTION_OUTPUT_TOO_MANY_EDITS: { status: 400, message: 'The model output names more files than the per-apply cap allows.' },
  TOOL_APPLY_APPROVAL_NOT_FOUND: { status: 404, message: 'No such tool-apply approval request.' },
  TOOL_APPLY_APPROVAL_NOT_PENDING: { status: 409, message: 'The tool-apply approval has already been decided.' },
  TOOL_APPLY_CONTENT_REQUIRED: { status: 400, message: 'A create or modify edit must include file content.' },
  TOOL_APPLY_FILE_TOO_LARGE: { status: 413, message: 'An edited file exceeds the per-file size cap.' },
  TOOL_APPLY_INVALID: { status: 400, message: 'The tool-apply request is not well-formed.' },
  TOOL_APPLY_NO_EDITS: { status: 400, message: 'No edits were supplied to apply.' },
  TOOL_APPLY_PATH_ABSOLUTE: { status: 400, message: 'An edit path is absolute; only repository-relative paths are permitted.' },
  TOOL_APPLY_PATH_ESCAPES_REPO: { status: 403, message: 'An edit path escapes the repository boundary.' },
  TOOL_APPLY_PATH_GITDIR: { status: 403, message: 'An edit path touches .git, which is not writable.' },
  TOOL_APPLY_PATH_OUTSIDE_REPO: { status: 403, message: 'An edit path resolves outside the repository.' },
  TOOL_APPLY_PATH_REQUIRED: { status: 400, message: 'An edit path is required.' },
  TOOL_APPLY_PATH_TRAVERSAL: { status: 400, message: 'An edit path uses traversal (..) and is refused.' },
  TOOL_APPLY_RECORD_INCOMPLETE: { status: 500, message: 'The tool-apply record is missing fields required for merge.' },
  TOOL_APPLY_RECORD_NOT_FOUND: { status: 404, message: 'No tool-apply record exists for this approval.' },
  TOOL_APPLY_TOO_MANY_EDITS: { status: 400, message: 'Too many edits in a single apply; the cap is 40.' },
  TOOL_APPLY_WRONG_ACTION: { status: 400, message: 'The approval is not a tool-apply merge action.' },
  // Sprint 28 (WP-2): the tracker bridge. An issue from a tracker is the raw material for a task
  // document. A local issue that cannot be read, and a GitHub issue that cannot be fetched, are
  // refusals -- never an empty issue the architect would then invent requirements around.
  ISSUE_SOURCE_REQUIRED: { status: 400, message: 'An issue source is required: a local issue path or a GitHub issue reference.' },
  ISSUE_SOURCE_KIND_UNKNOWN: { status: 400, message: 'The issue source kind must be local or github.' },
  ISSUE_LOCAL_PATH_REQUIRED: { status: 400, message: 'A local issue source needs a path to the issue file.' },
  ISSUE_LOCAL_PATH_OUTSIDE_WORKSPACE: { status: 403, message: 'The local issue file is outside the approved workspace.' },
  ISSUE_LOCAL_FILE_INVALID: { status: 422, message: 'The local issue file could not be read as an issue with a title and a body.' },
  ISSUE_GITHUB_REPO_REQUIRED: { status: 400, message: 'A GitHub issue source needs a repository in owner/name form.' },
  ISSUE_GITHUB_REPO_MALFORMED: { status: 400, message: 'A GitHub repository must be written as owner/name.' },
  ISSUE_GITHUB_NUMBER_REQUIRED: { status: 400, message: 'A GitHub issue source needs a positive issue number.' },
  ISSUE_GITHUB_TOKEN_REQUIRED: { status: 403, message: 'Fetching a GitHub issue requires an allowlisted token secret reference.' },
  ISSUE_GITHUB_NOT_FOUND: { status: 404, message: 'No such issue in that repository.' },
  ISSUE_GITHUB_AUTH_FAILED: { status: 403, message: 'The GitHub token was refused for that issue.' },
  ISSUE_GITHUB_IS_PULL_REQUEST: { status: 422, message: 'That GitHub number is a pull request, not an issue.' },
  ISSUE_GITHUB_FETCH_FAILED: { status: 503, message: 'GitHub could not be reached to read the issue.' },
  ISSUE_GITHUB_RESPONSE_INVALID: { status: 502, message: 'GitHub returned a response that was not an issue.' },
  LOOP_ISSUE_DRAFT_INVALID: { status: 422, message: 'The issue-drafted task document was not accepted by the loop parser.' },
  LOOP_ISSUE_MODEL_REQUIRED: { status: 400, message: 'A registered providerId and model are required to draft an issue.' },
  // Sprint 33 (WP-2): the interactive intake (grill session). A session is tenant-scoped, so a
  // foreign or unknown id is a miss, not a forbidden resource; an answer to a session that is not
  // asking is a state precondition (409), for the same reason LOOP_RUN_NOT_CANCELABLE is.
  LOOP_GRILL_NOT_FOUND: { status: 404, message: 'No such grill session for this tenant.' },
  LOOP_GRILL_GOAL_REQUIRED: { status: 400, message: 'A goal for the grill session is required.' },
  LOOP_GRILL_MODEL_REQUIRED: { status: 400, message: 'A registered providerId and model are required to run a grill session.' },
  LOOP_GRILL_ANSWER_REQUIRED: { status: 400, message: 'An answer to the outstanding question is required.' },
  LOOP_GRILL_NOT_ASKING: { status: 409, message: 'The grill session is not awaiting an answer.' },
  LOOP_GRILL_ALREADY_DRAFTED: { status: 409, message: 'The grill session has already drafted its task document.' },
  LOOP_GRILL_DRAFT_INVALID: { status: 422, message: 'The grill-drafted task document was not accepted by the loop parser.' },
  // Sprint 42 (Phase 4): guided intake. A brief is caller-shaped data, so a missing or
  // misshapen field is a 400 naming the field; only a brief that passes every field check
  // yet still fails the loop's own parser is a 422 — the same split the goal/grill drafts use.
  LOOP_INTAKE_BRIEF_REQUIRED: { status: 400, message: 'A guided-intake brief describing the intended outcome is required.' },
  LOOP_INTAKE_GOAL_REQUIRED: { status: 400, message: 'A goal describing the intended outcome is required.' },
  LOOP_INTAKE_CHECKS_REQUIRED: { status: 400, message: 'At least one acceptance check is required; an outcome no command can prove cannot be gated.' },
  LOOP_INTAKE_CHECK_MALFORMED: { status: 400, message: 'An intake field must be a non-empty single line and must not reshape the document.' },
  LOOP_INTAKE_MODEL_REQUIRED: { status: 400, message: 'A registered providerId and model are required; the compiler records them verbatim and never chooses.' },
  LOOP_INTAKE_TYPE_UNKNOWN: { status: 400, message: 'An intake milestone type must be one of feat, fix, docs, refactor, test, chore.' },
  LOOP_INTAKE_DRAFT_INVALID: { status: 422, message: 'The compiled task document was not accepted by the loop parser.' },
  // Sprint 44 (Phase 5): ops-chamber contract adapter. These are caller-shaped records, so a
  // bad field is a 400; a contract naming a foreign origin or target is a 403; a document the
  // loop's own parser would refuse is a 422. Detail stays in the operator log, never in a response.
  CHAMBER_CONTRACT_REQUIRED: { status: 400, message: 'An ops-chamber contract object is required.' },
  CHAMBER_CONTRACT_MALFORMED: { status: 400, message: 'The ops-chamber contract contains an invalid or out-of-bounds field.' },
  CHAMBER_CONTRACT_PLACEHOLDER: { status: 400, message: 'The contract still contains a placeholder, so no work can be inferred from it.' },
  CHAMBER_CONTRACT_SECRET_VALUE: { status: 400, message: 'The contract carries an inline credential value; only names may cross this boundary.' },
  CHAMBER_CONTRACT_CHECK_MALFORMED: { status: 400, message: 'A contract check or evidence field is not a safe single-line command.' },
  CHAMBER_CONTRACT_CHECKS_REQUIRED: { status: 400, message: 'At least one acceptance check is required before work can be gated.' },
  CHAMBER_CONTRACT_UNKNOWN_FIELD: { status: 400, message: 'The contract contains a field this adapter does not recognise.' },
  CHAMBER_CONTRACT_REQUIRED_FIELD: { status: 400, message: 'The contract is missing a field required by the v1 shape.' },
  CHAMBER_CONTRACT_SCHEMA_UNSUPPORTED: { status: 400, message: 'Only the ops-chamber contract v1 schema is supported here.' },
  CHAMBER_CONTRACT_KIND_NOT_EXECUTABLE: { status: 400, message: 'Only job contracts compile; offer contracts are commercial records.' },
  CHAMBER_CONTRACT_SOURCE_REFUSED: { status: 403, message: 'The contract origin is not the chamber master this adapter trusts.' },
  CHAMBER_CONTRACT_TARGET_REFUSED: { status: 403, message: 'The contract target is not an approved Software Factory integration branch.' },
  CHAMBER_CONTRACT_MONEY_NOT_INTEGER: { status: 400, message: 'Contract money must be an integer number of minor units.' },
  CHAMBER_CONTRACT_MONEY_UNVERIFIED: { status: 400, message: 'A job contract cannot carry a price or a charge state.' },
  CHAMBER_CONTRACT_DRAFT_INVALID: { status: 422, message: 'The compiled contract document was not accepted by the loop parser.' },
  // Sprint 27: per-tenant queue isolation. A tenant at its concurrent-run limit is a state
  // precondition, not a broken request: it may retry once a run settles. The status is 409
  // for the same reason LOOP_RUN_ALREADY_ACTIVE is -- the request is valid and the resource
  // is momentarily unavailable to this tenant.
  TENANT_CONCURRENCY_LIMIT: { status: 409, message: 'This tenant already holds its share of concurrent runs; retry once one settles.' },
  // Internal programming faults: the queue's lease protocol was violated. A caller should
  // never see these; if one escapes, it is a bug in this process, so they are 500 and never
  // describe the tenant or the lease.
  TENANT_QUEUE_LEASE_REQUIRED: { status: 500, message: 'The run queue was asked to reserve a slot without a lease.' },
  TENANT_QUEUE_LEASE_REUSED: { status: 500, message: 'The run queue was asked to reserve a slot with a lease already in use.' },
  // Sprint 27: operator cap & audit controls. Only a platform operator may change a tenant's
  // overrides; every cap is tighten-only, so the effective bound is always min(base, override).
  OPERATOR_ROLE_REQUIRED: { status: 403, message: 'Only a platform operator may change a tenant\'s operational caps.' },
  OPERATOR_CAP_INVALID: { status: 400, message: 'An operator cap must be a whole non-negative number (concurrency at least 1).' },
  OPERATOR_CAP_NOT_TIGHTENING: { status: 409, message: 'An operator cap may only tighten, never raise, the tenant\'s base allowance.' },
  TENANT_NOT_FOUND: { status: 404, message: 'The requested tenant is not registered.' },
  OPERATOR_ACTOR_REQUIRED: { status: 500, message: 'A cap change must record who ordered it.' },
  // Sprint 25 phase 3: scoped, expiring tenant credentials.
  SCOPED_CREDENTIAL_EXPIRED: { status: 401, message: 'The presented credential has expired.' },
  UNAUTHORIZED: { status: 401, message: 'Valid API credentials are required.' },
  SCOPED_CREDENTIAL_REVOKED: { status: 401, message: 'The presented credential has been revoked.' },
  CREDENTIAL_SCOPE_INSUFFICIENT: { status: 403, message: 'The presented credential does not hold the scope this route requires.' },
  // Sprint 25 phase 4: graduated enforcement. `off` is refused in every environment.
  ENFORCEMENT_OFF_REFUSED: { status: 400, message: 'Enforcement cannot be disabled. Use \'log-only\' to observe without enforcing.' },
  // Sprint 25 phase 5: audit event schema. Advisory, so graduated like phase 4.
  AUDIT_EVENT_TENANT_REQUIRED: { status: 400, message: 'An audit event must name the tenant it belongs to.' },
  AUDIT_EVENT_KIND_REQUIRED: { status: 400, message: 'An audit event must name its kind.' },
  AUDIT_EVENT_KIND_MALFORMED: { status: 400, message: 'An audit event kind must be lowercase and colon-namespaced.' },
  AUDIT_EVENT_ACTOR_REQUIRED: { status: 400, message: 'An audit event must name who did it.' },
  AUDIT_EVENT_ACTION_REQUIRED: { status: 400, message: 'An audit event must name what was done.' },
  AUDIT_EVENT_TARGET_REQUIRED: { status: 400, message: 'An audit event must name which subject it was done to.' },
  AUDIT_EVENT_OUTCOME_NOT_RECOGNISED: { status: 400, message: 'An audit event outcome must be allowed, refused, observed or failed.' },
  AUDIT_EVENT_TIMESTAMP_INVALID: { status: 400, message: 'An audit event needs a parseable ISO-8601 timestamp.' },
  // Sprint 25 phase 6: outbound webhooks.
  WEBHOOK_URL_NOT_HTTPS: { status: 400, message: 'A webhook destination must use https.' },
  WEBHOOK_URL_HOST_NOT_PUBLIC: { status: 400, message: 'A webhook destination must resolve to a public host.' },
  WEBHOOK_URL_MALFORMED: { status: 400, message: 'A webhook destination must be a valid URL.' },
  // Sprint 25 phase 7: resource-scoped RBAC.
  RBAC_NO_ROLE_BINDING: { status: 403, message: 'The presented principal holds no role binding.' },
  RBAC_ROLE_UNKNOWN: { status: 403, message: 'The requested role is not one this system recognises.' },
  RBAC_PERMISSION_DENIED: { status: 403, message: 'The principal\'s role does not hold this permission.' },
  RBAC_RESOURCE_OUT_OF_SCOPE: { status: 403, message: 'The resource is outside this binding\'s scope.' },
  // Sprint 30 (WP-1): the capability manifest. A live capability must name a proof and a blocked
  // one must name an owner; a duplicate id or an unknown status is a defect in the shipped
  // manifest, which is ours, so these are server faults rather than refusals of a caller.
  CAPABILITY_WITHOUT_PROOF: { status: 500, message: 'A live capability in the manifest names no proof; the shipped manifest is invalid.' },
  CAPABILITY_WITHOUT_OWNER: { status: 500, message: 'A blocked capability in the manifest names no owner; the shipped manifest is invalid.' },
  CAPABILITY_DUPLICATE_ID: { status: 500, message: 'The manifest declares the same capability id twice; the shipped manifest is invalid.' },
  CAPABILITY_INVALID: { status: 500, message: 'A capability entry in the manifest is malformed; the shipped manifest is invalid.' },
  CAPABILITY_UNKNOWN_STATUS: { status: 500, message: 'A capability declares a status other than live or blocked; the shipped manifest is invalid.' },
  // Sprint 30 (WP-2): the declarative skills registry. A skill is operator content, so a file the
  // registry cannot fully understand is a refusal of that file, reported with its code.
  SKILL_MISSING_FRONTMATTER: { status: 422, message: 'A skill file must begin with a frontmatter block.' },
  SKILL_UNKNOWN_FIELD: { status: 422, message: 'A skill file declares a field the registry does not recognise.' },
  SKILL_DUPLICATE_FIELD: { status: 422, message: 'A skill file declares the same field more than once.' },
  SKILL_INVALID_FIELD: { status: 422, message: 'A skill file has a field line the registry cannot parse.' },
  SKILL_MISSING_FIELD: { status: 422, message: 'A skill file is missing a field the registry requires.' },
  SKILL_INVALID_NAME: { status: 422, message: 'A skill name must be lowercase letters, digits and hyphens.' },
  SKILL_INVALID_VERSION: { status: 422, message: 'A skill version must be semver, x.y.z.' },
  SKILL_EMPTY_BODY: { status: 422, message: 'A skill file must have a non-empty body.' },
  // Sprint 31 (WP-6, ADR-013): the vendored, pinned skills bridge. A skill whose bytes are not the
  // reviewed bytes, or which names an egress endpoint, may not influence a run — a refusal, not a note.
  SKILL_UNPINNED: { status: 422, message: 'A skill has no pin in the skills lock, so its bytes were never reviewed; it may not influence a run.' },
  SKILL_PIN_MISMATCH: { status: 422, message: 'A skill\'s bytes do not match its pin; the reviewed file is not the file on disk.' },
  SKILL_LOCK_INVALID: { status: 422, message: 'The skills lock is malformed, or a pin records no licence.' },
  SKILL_NAMES_EGRESS: { status: 422, message: 'A skill body names a network endpoint; a skill may not introduce egress.' },
  // Sprint 33 (WP-4): the skills benchmark. These are operator-facing tool refusals, not API
  // responses, but every code the source can raise is registered here so the L3 contract stays
  // total: an unregistered code degrades to INTERNAL_ERROR, which is exactly the drift this table
  // exists to catch.
  BENCH_REPETITIONS_TOO_FEW: { status: 422, message: 'The benchmark needs at least three repetitions per task to satisfy the pre-registered rule.' },
  BENCH_ARMS_INCOMPLETE: { status: 422, message: 'The benchmark is a paired comparison; both the on and off arms are required.' },
  BENCH_STUB_NOT_EVIDENCE: { status: 422, message: 'A stub dry pass proves the harness, not a model, so it cannot evidence a skills-adoption claim.' },
  BENCH_NO_PAIRED_ARMS: { status: 422, message: 'A skills-adoption claim needs both arms; this report is missing one.' },
  // Phase 1/2 (Sprints 39/40): the eval and deploy-adapter CLIs. Like the benchmark codes above,
  // these are tool refusals rather than HTTP responses, but the L3 contract is total: an
  // unregistered code degrades to INTERNAL_ERROR, which would hide the exact boundary that
  // refused. The suffixes carry file paths, ids and hook names, so the published messages stay
  // fixed here; the detail remains in the operator's log and audit receipt.
  EVAL_SUITE_INVALID_JSON: { status: 400, message: 'The eval suite is not valid JSON.' },
  EVAL_SUITE_INVALID: { status: 400, message: 'The eval suite is malformed.' },
  EVAL_SUITE_MISSING: { status: 400, message: 'The eval suite is missing a required field.' },
  EVAL_SUITE_INVALID_DEFAULT: { status: 400, message: 'An eval suite default has an invalid value.' },
  EVAL_SUITE_EMPTY: { status: 400, message: 'The eval suite declares no tasks.' },
  EVAL_TASK_INVALID: { status: 400, message: 'An eval task entry is malformed.' },
  EVAL_TASK_MISSING: { status: 400, message: 'An eval task is missing a required field.' },
  EVAL_TASK_INVALID_ID: { status: 400, message: 'An eval task has an invalid id.' },
  EVAL_TASK_DUPLICATE: { status: 400, message: 'The eval suite declares the same task id twice.' },
  EVAL_TASK_INVALID_OUTCOME: { status: 400, message: 'An eval task declares an unknown expected outcome.' },
  EVAL_LIVE_MODE_NOT_WIRED: { status: 409, message: 'Live eval mode is not wired; use the offline deterministic suite.' },
  ADAPTER_NAME_REFUSED: { status: 400, message: 'The deploy adapter name is not permitted.' },
  ADAPTER_PATH_REFUSED: { status: 403, message: 'The deploy adapter path resolves outside adapters/.' },
  ADAPTER_HOOK_REFUSED: { status: 400, message: 'The deploy hook name is not recognised.' },
  ADAPTER_HOOK_MISSING: { status: 404, message: 'That deploy adapter does not implement this hook.' },
  ADAPTER_ENV_NAME_REFUSED: { status: 400, message: 'A forwarded environment variable name is not permitted.' },
  ADAPTER_LIVE_REFUSED: { status: 403, message: 'A live deploy requires the operator gate SF_ADAPTER_LIVE=1.' },
  ADAPTER_CREDENTIAL_REFUSED: { status: 403, message: 'A live deploy requires the target credential by name.' },
  ADAPTER_HOOK_FAILED: { status: 500, message: 'A deploy adapter hook failed; the audit receipt names the hook and exit code.' },
  // Layer 5 Diagnostic: bug detective. Advisory only — never writes. These codes describe
  // diagnostic boundaries, never the product of a diagnosis.
  BUG_DIAGNOSIS_NOT_FOUND: { status: 404, message: 'No diagnosis exists for this unit or run.' },
  BUG_DIAGNOSIS_READ_ONLY: { status: 403, message: 'The bug detective is advisory only; it does not accept fixes or writes.' },
  // Sprint 35 (WP-4): the security audit. Advisory like the rest of Layer 5 — it reports.
  SECURITY_AUDIT_REPO_REQUIRED: { status: 400, message: 'A repository path is required to audit.' },
  SECURITY_AUDIT_REPO_OUTSIDE_WORKSPACE: { status: 403, message: 'That repository is outside the approved workspace.' },
  // Sprint 35 (WP-3): the cross-run memory route.
  MEMORY_KIND_NOT_RECOGNIZED: { status: 400, message: 'kind must be one of outcome, pattern, warning, fix.' },
  MEMORY_LIMIT_OUT_OF_RANGE: { status: 400, message: 'limit must be an integer between 1 and 200.' },
  // Sprint 35 (WP-4): these codes were raised by the Layer 5 and Layer 2 routes but were never
  // registered here, so every one of them degraded to INTERNAL_ERROR and a 500 with an incident
  // id. A boundary that names itself must publish its name; the L3 error-contract gate says so.
  BUG_DIAGNOSIS_CLASS_REQUIRED: { status: 400, message: 'failureClass is required to diagnose a failure.' },
  PREVIEW_MISSING_REPO: { status: 400, message: 'repo is required to open a preview session.' },
  PREVIEW_MISSING_COMMIT: { status: 400, message: 'commit is required to open a preview session.' },
  PREVIEW_SESSION_NOT_FOUND: { status: 404, message: 'No such preview session.' },
  PREVIEW_TENANT_MISMATCH: { status: 403, message: 'That preview session belongs to another tenant.' },
  // Sprint 35 (WP-5): a declared model price. A price that is not a price, or a price declared
  // for one direction only, is refused at registration rather than turned into a wrong cost.
  MODEL_PROVIDER_INPUT_COST_OUT_OF_RANGE: { status: 422, message: 'The declared input price must be a number between 0 and 100000 dollars per million tokens.' },
  MODEL_PROVIDER_OUTPUT_COST_OUT_OF_RANGE: { status: 422, message: 'The declared output price must be a number between 0 and 100000 dollars per million tokens.' },
  MODEL_PROVIDER_COST_DECLARATION_INCOMPLETE: { status: 422, message: 'A declared price must cover both input and output tokens, or neither.' },
});

/** Upstream answers we deliberately refuse to relay. Only a summary reaches the client. */
const UPSTREAM_SIZE_CODES: Readonly<Record<string, DomainRule>> = Object.freeze({
  MODEL_PROVIDER_RESPONSE_TOO_LARGE: { status: 502, message: 'The provider response exceeded the permitted size.' },
  MODEL_PROVIDER_MODEL_LIST_TOO_LARGE: { status: 502, message: 'The provider model list exceeded the permitted size.' },
  MODEL_PROVIDER_INVALID_RESPONSE: { status: 502, message: 'The provider returned a response that could not be parsed.' },
  BACKUP_CHECKSUM_MISMATCH: { status: 409, message: 'The backup checksum does not match the ledger.' },
});

const ALL_DOMAIN: Readonly<Record<string, DomainRule>> = Object.freeze({ ...DOMAIN_ERRORS, ...UPSTREAM_SIZE_CODES });

/** Codes the ledger raises when it is unusable. The service cannot honestly serve traffic. */
const LEDGER_UNAVAILABLE: ReadonlySet<string> = new Set([
  'FACTORY_LEDGER_NOT_FOUND',
  'LEDGER_ROOT_NOT_AN_OBJECT',
  'LEDGER_RECORD_ID_REQUIRED',
  // A registry record that cannot be decoded means the service does not know who its
  // tenants are. That is the same class of fault as an unreadable ledger -- the process
  // cannot honestly serve -- so it belongs with the codes that refuse traffic rather than
  // degrading to a generic 500 with no operator signal.
  'TENANT_RECORD_ID_INVALID',
]);

/**
 * Turns anything thrown into a response body that is safe to publish.
 *
 * `fallbackCode` names the operation, so an unrecognised internal fault still tells the
 * caller which call failed without describing the fault.
 */
export function classifyApiError(error: unknown, fallbackCode = 'OPERATION_FAILED'): ClassifiedError {
  // Typed operational failures already carry a vetted status and a written message.
  if (error instanceof OperationalError) {
    return {
      status: error.status,
      code: error.code,
      message: error.message,
      retryAfterSeconds: error.retryAfterSeconds,
      details: error.details,
      internal: error.status >= 500,
    };
  }

  const message = typeof error === 'object' && error !== null && 'message' in error
    ? String((error as { message: unknown }).message)
    : String(error);

  // Several call sites raise "CODE: human sentence". The code is the machine-readable
  // part and is looked up in the table; the sentence is discarded, because a sentence
  // invented at a call site is exactly the kind of text that leaks internals. If the
  // leading code is not in the table the whole thing is unrecognised and fails closed.
  const colon = message.indexOf(':');
  const candidate = colon > 0 ? message.slice(0, colon).trim() : message;
  const rule = ALL_DOMAIN[candidate];
  if (rule) {
    return { status: rule.status, code: candidate, message: rule.message, retryAfterSeconds: rule.retryAfterSeconds, internal: rule.status >= 500 };
  }

  if (LEDGER_UNAVAILABLE.has(candidate)) {
    return { status: 503, code: candidate, message: 'The ledger is unavailable. Retry shortly.', retryAfterSeconds: 5, internal: true };
  }

  // Not a domain condition. Do not describe it.
  return {
    status: 500,
    code: 'INTERNAL_ERROR',
    message: 'The service could not complete this request. Quote the incident id when reporting this.',
    incidentId: randomUUID(),
    internal: true,
    originalMessage: message,
  };
}

export interface ErrorResponseBody {
  status: 'error';
  code: string;
  message: string;
  incidentId?: string;
  retryAfterSeconds?: number;
  details?: Record<string, unknown>;
}

/** The body only. `originalMessage` is deliberately not part of it. */
export function toErrorBody(classified: ClassifiedError): ErrorResponseBody {
  const body: ErrorResponseBody = {
    status: 'error',
    code: classified.code,
    message: classified.message,
  };
  if (classified.incidentId) body.incidentId = classified.incidentId;
  if (classified.retryAfterSeconds) body.retryAfterSeconds = classified.retryAfterSeconds;
  if (classified.details) body.details = classified.details;
  return body;
}

/** Test and diagnostics helper: the codes this module will echo back verbatim. */
export function knownDomainErrorCodes(): string[] {
  return Object.keys(ALL_DOMAIN);
}
