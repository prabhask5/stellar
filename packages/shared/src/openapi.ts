/**
 * The OpenAPI description of `/api/v1`, built from the same zod schemas the
 * server validates with. The app serves it at `/api/v1/openapi.json`; a test checks
 * that it covers every route handler.
 */
import { z } from "zod";
import * as s from "./schemas.ts";

type Method = "get" | "post" | "put" | "patch" | "delete";

interface Param {
  name: string;
  description: string;
  required?: boolean;
  example?: string;
}

interface Operation {
  method: Method;
  /** Where the path begins, when it is not `/api/v1`. */
  base?: "/api";
  path: string;
  tag: string;
  summary: string;
  description?: string;
  public?: boolean;
  /** It answers for as long as the caller listens (`text/event-stream`), each event with this. */
  stream?: boolean;
  /** The answer is this and not JSON. */
  type?: string;
  /** Still answered for a version before this one. */
  deprecated?: boolean;
  /** Needs a session: an API token is refused, whatever comes with it. */
  session?: boolean;
  /** Needs a session, or an API token with the passcode beside it: a token alone is refused. */
  proof?: boolean;
  path_params?: Param[];
  query?: Param[];
  body?: string;
  response: string;
  status?: number;
  errors?: number[];
  /** Not done, and the answer is the same as when it is, but for its status. */
  refusal?: number;
}

const zOk = z.object({ ok: z.literal(true) });
const zReorderRequest = z.object({ items: z.array(s.zReorder).min(1).max(500) });
const zSites = z.object({
  list: s.zSiteList,
  sites: z.array(z.object({ id: s.zId, pattern: z.string() })),
});
const zQuoteList = s.zListEnvelope(s.zQuote);
const zMoved = z.object({
  count: z.number().int(),
  today: s.zDate,
  moved: z
    .array(z.object({ id: s.zId, due_date: s.zDate }))
    .describe("Each task that moved, with its previous due date"),
});
const zRoutineDays = z.object({
  data: z.array(s.zRoutineDay),
  streaks: z
    .record(z.string(), z.object({ streak: z.number().int(), broken: z.boolean() }))
    .describe("Keyed by routine id"),
});

const zFromEnv = z.record(z.string(), z.boolean()).describe("What the environment decides");
const zFieldCheck = z.object({
  ok: z.boolean().nullable().describe("Null when it can't be told yet"),
  message: z.string().describe("What is wrong with it, or nothing"),
});
const zConnectInput = z.object({
  url: z.string().max(2000).default(""),
  anonKey: z.string().max(4000).default(""),
  serviceRoleKey: z.string().max(4000).default(""),
  databaseUrl: z.string().max(4000).default(""),
  dryRun: z.boolean().default(false).describe("Look, and save nothing"),
});

/** Named schemas, emitted under `components.schemas`. */
export const SCHEMAS: Record<string, z.ZodType> = {
  Error: s.zErrorBody,
  Ok: zOk,
  Instance: s.zInstance,
  PasscodeRequest: s.zPasscodeRequest,
  PasscodeResponse: s.zPasscodeResponse,
  PasskeyRequest: s.zPasskeyRequest,
  PasskeyCreate: s.zPasskeyCreate,
  PasskeyList: z.object({ data: z.array(s.zPasskey) }),
  Passkey: s.zPasskey,
  PasskeyOptions: s.zPasskeyOptions,
  Proof: s.zProof,
  PasscodeChange: s.zChangePasscodeRequest.extend({
    current_passcode: s.zChangePasscodeRequest.shape.current_passcode
      .optional()
      .describe("Needed with a session. With an API token the `proof` says it"),
  }),
  PasscodeChanged: z.object({
    ok: z.literal(true),
    passcode_version: z.number().int().describe("What `GET /instance` says from now on"),
  }),
  OldPasscodeRequest: z.object({ pin: z.string().min(1).max(64), device: s.zDeviceInput }),
  OldUnlockRequest: z.object({ pin: z.string().min(1).max(64) }),
  WebSession: z.object({
    access_token: z.string(),
    expires_at: z.number().int().describe("Seconds since 1970"),
    user_id: s.zId,
    device_id: s.zId.nullable(),
    supabase_url: z.string(),
    supabase_anon_key: z.string(),
    vapid_public_key: z.string().nullable(),
    server_time: s.zTimestamp,
  }),
  OpenApi: z.looseObject({ openapi: z.string() }),
  Health: z.object({
    status: z.literal("ok"),
    version: z.string(),
    build: z.string().describe("Another one with every build, also of the same version"),
    configured: z.boolean(),
    stage: z.string(),
    scheduler: z.boolean(),
    time: s.zTimestamp,
  }),
  SetupState: z.object({
    stage: z.enum(["connect", "database", "passcode", "complete"]),
    configured: z.boolean(),
    firstRun: z.boolean(),
    passcodeReset: z.boolean(),
    resetPasscodeEnv: z.boolean(),
    version: z.string(),
    latestSchemaVersion: z.number().int(),
    appSecretSource: z.string(),
    fromEnv: zFromEnv,
    hasDatabaseUrl: z.boolean(),
    supabaseUrl: z.string().nullable(),
  }),
  SetupCheckRequest: zConnectInput
    .omit({ databaseUrl: true, dryRun: true })
    .extend({ field: z.enum(["url", "anonKey", "serviceRoleKey"]) }),
  SetupCheck: zFieldCheck,
  SetupConnectRequest: zConnectInput,
  SetupConnect: z.object({
    ok: z.boolean(),
    url: z.string().nullable(),
    saved: z.boolean(),
    checks: z.array(
      z.object({
        id: z.string(),
        label: z.string(),
        ok: z.boolean(),
        message: z.string(),
        hint: z.string().optional(),
      }),
    ),
  }),
  SetupPasscodeRequest: z.object({
    passcode: s.zPasscode,
    confirm: s.zPasscode,
    device: s.zDeviceInput,
  }),
  SetupPasscode: z.object({
    ok: z.literal(true),
    device_id: s.zId,
    reset: z.boolean(),
    resetPasscodeEnv: z.boolean(),
  }),
  SetupProgress: z.looseObject({ type: z.enum(["plan", "progress", "result"]) }),
  SetupSql: z.string(),
  SetupVerify: z.looseObject({ ok: z.boolean() }),
  Connection: z.object({
    supabaseUrl: z.string(),
    reachable: z.boolean(),
    schemaVersion: z.number().int().nullable(),
    latestSchemaVersion: z.number().int(),
    upToDate: z.boolean(),
    updates: z.enum(["itself", "manual"]).describe("Whether the server can update the tables"),
    hasDatabaseUrl: z.boolean(),
    fromEnv: zFromEnv,
    appSecretSource: z.string(),
    resetPasscodeEnv: z.boolean(),
    publicAppUrl: z.string().nullable(),
    version: z.string(),
  }),
  RefreshRequest: s.zRefreshRequest,
  Session: s.zSession,
  RefreshResponse: z.object({ session: s.zSession }),
  DeviceList: z.object({ data: z.array(s.zDevice) }),
  Device: s.zDevice,
  DeviceRegister: s.zDeviceRegister,
  LiveCursor: s.zLiveCursor,
  ApiTokenList: z.object({ data: z.array(s.zApiToken) }),
  ApiTokenCreate: s.zApiTokenCreate,
  ApiTokenCreated: s.zApiTokenCreated,
  Settings: s.zSettings,
  SettingsUpdate: s.zSettingsUpdate,
  TaskList: s.zTaskList,
  TaskListCreate: s.zTaskListCreate,
  TaskListUpdate: s.zTaskListUpdate,
  TaskListPage: s.zListEnvelope(s.zTaskList),
  Task: s.zTask,
  TaskCreate: s.zTaskCreate,
  TaskUpdate: s.zTaskUpdate,
  TaskPage: s.zListEnvelope(s.zTask),
  PostponeResult: zMoved,
  ReorderRequest: zReorderRequest,
  GoalList: s.zGoalList,
  GoalListPage: s.zListEnvelope(s.zGoalList),
  Goal: s.zGoal,
  GoalCreate: s.zGoalCreate,
  GoalUpdate: s.zGoalUpdate,
  GoalIncrement: s.zGoalIncrement,
  GoalPage: s.zListEnvelope(s.zGoal),
  Event: s.zEvent,
  EventCreate: s.zEventCreate,
  EventUpdate: s.zEventUpdate,
  EventPage: s.zListEnvelope(s.zEvent),
  Routine: s.zRoutine,
  RoutineCreate: s.zRoutineCreate,
  RoutineUpdate: s.zRoutineUpdate,
  RoutinePage: s.zListEnvelope(s.zRoutine),
  RoutineDays: zRoutineDays,
  RoutineLog: s.zRoutineLog,
  RoutineLogSet: s.zRoutineLogSet,
  FocusSettings: s.zFocusSettings,
  FocusSettingsUpdate: s.zFocusSettingsUpdate,
  FocusSnapshot: s.zFocusSnapshot,
  FocusActionRequest: s.zFocusActionRequest,
  FocusActionResponse: s.zFocusActionResponse,
  FocusSessionPage: s.zListEnvelope(s.zFocusSession),
  FocusStats: s.zFocusStats,
  BlockedSite: s.zBlockedSite,
  BlockedSitePage: s.zListEnvelope(s.zBlockedSite),
  BlockListSites: zSites,
  SitesChange: s.zSitesChange,
  Quote: s.zQuote,
  QuoteCreate: s.zQuoteCreate,
  QuotePage: zQuoteList,
  PushSubscribe: s.zPushSubscribe,
  PushSubscriptionPage: s.zListEnvelope(
    z.object({
      id: s.zId,
      endpoint: z.string(),
      device_id: s.zId.nullable(),
      created_at: s.zTimestamp,
    }),
  ),
  PushUnsubscribe: s.zPushUnsubscribe,
  ApplePushRegister: s.zApplePushRegister,
  ApplePushUnregister: s.zApplePushUnregister,
  ApplePushKey: s.zApplePushKey,
  ApplePushStatus: s.zApplePushStatus,
  PushTest: s.zPushTest,
  Sync: s.zSync,
  Export: s.zExport,
};

const ID: Param[] = [{ name: "id", description: "Row id (UUID)", required: true }];
const SINCE: Param = {
  name: "updated_since",
  description:
    "ISO 8601 instant. Returns only rows changed after it, plus `deleted_ids` removed after it. Pass the previous response's `server_time`. Older than 29 days, the answer is every live row with `reset: true`.",
  example: "2026-11-21T09:00:00.000Z",
};

function crud(
  tag: string,
  base: string,
  name: string,
  noun: string,
  extraQuery: Param[] = [],
): Operation[] {
  return [
    {
      method: "get",
      path: base,
      tag,
      summary: `List ${noun}s`,
      query: [SINCE, ...extraQuery],
      response: `${name}Page`,
    },
    {
      method: "post",
      path: base,
      tag,
      summary: `Create a ${noun}`,
      description: "Send your own `id` to make retries idempotent.",
      body: `${name}Create`,
      response: name,
      status: 201,
    },
    {
      method: "patch",
      path: `${base}/{id}`,
      tag,
      summary: `Update a ${noun}`,
      path_params: ID,
      body: `${name}Update`,
      response: name,
      errors: [404],
    },
    {
      method: "delete",
      path: `${base}/{id}`,
      tag,
      summary: `Delete a ${noun}`,
      description: "Soft delete: the row is kept for 30 days, then purged.",
      path_params: ID,
      response: "Ok",
      errors: [404],
    },
  ];
}
const reorder = (tag: string, base: string, noun: string): Operation => ({
  method: "post",
  path: `${base}/reorder`,
  tag,
  summary: `Reorder ${noun}s`,
  description:
    "Send the moved rows with their new fractional `sort_order` (between the ranks of the new neighbours).",
  body: "ReorderRequest",
  response: "Ok",
});

export const OPERATIONS: Operation[] = [
  {
    method: "get",
    path: "/instance",
    tag: "Instance",
    summary: "Discover an instance",
    description: "Public. The Supabase address and publishable key are for Stellar Focus.",
    public: true,
    response: "Instance",
  },
  {
    method: "post",
    path: "/auth/passcode",
    tag: "Auth",
    summary: "Sign in with the passcode",
    description:
      "Rate limited; repeated failures lock sign-in for a growing interval (`423 locked`). Extension and iOS clients receive `session`; the web app receives httpOnly cookies instead.",
    public: true,
    body: "PasscodeRequest",
    response: "PasscodeResponse",
    errors: [401, 423, 429],
  },
  {
    method: "post",
    path: "/auth/passkey/options",
    tag: "Auth",
    summary: "What to ask the browser for a passkey",
    description: "Pass it on to `navigator.credentials.get`. Good for five minutes and one answer.",
    public: true,
    response: "PasskeyOptions",
    errors: [429],
  },
  {
    method: "post",
    path: "/auth/passkey",
    tag: "Auth",
    summary: "Sign in with a passkey",
    description:
      "Works while wrong passcodes have to wait. The answer is the same as for the passcode.",
    public: true,
    body: "PasskeyRequest",
    response: "PasscodeResponse",
    errors: [401, 403, 429],
  },
  {
    method: "get",
    path: "/auth/passkeys",
    session: true,
    tag: "Auth",
    summary: "List the passkeys",
    response: "PasskeyList",
  },
  {
    method: "post",
    path: "/auth/passkeys/read",
    proof: true,
    tag: "Auth",
    summary: "List the passkeys, for an app",
    description: "What `GET /auth/passkeys` answers a session.",
    response: "PasskeyList",
  },
  {
    method: "post",
    path: "/auth/passkeys/options",
    session: true,
    tag: "Auth",
    summary: "What to ask the browser to make a passkey",
    response: "PasskeyOptions",
  },
  {
    method: "post",
    path: "/auth/passkeys",
    session: true,
    tag: "Auth",
    summary: "Add a passkey",
    body: "PasskeyCreate",
    response: "Passkey",
    status: 201,
  },
  {
    method: "delete",
    path: "/auth/passkeys/{id}",
    proof: true,
    tag: "Auth",
    summary: "Remove a passkey",
    path_params: [{ name: "id", description: "The passkey's own id", required: true }],
    response: "Ok",
    errors: [404],
  },
  {
    method: "post",
    path: "/auth/refresh",
    tag: "Auth",
    summary: "Refresh a session",
    public: true,
    body: "RefreshRequest",
    response: "RefreshResponse",
    errors: [401, 429],
  },
  {
    method: "post",
    path: "/auth/logout",
    proof: true,
    tag: "Auth",
    summary: "End this session",
    description:
      "With an API token and its proof: the token is stopped, and its device goes with it.",
    response: "Ok",
  },
  {
    method: "get",
    path: "/devices",
    tag: "Auth",
    summary: "List signed-in devices",
    response: "DeviceList",
  },
  {
    method: "post",
    path: "/devices",
    tag: "Auth",
    summary: "Name the device the caller is on",
    description:
      "For an app with an API token: it becomes a device with a star of its own, what it changes carries its id in `changed_by`, and it can register for Apple pushes. Call it again to rename it. Stopping the token removes the device.",
    body: "DeviceRegister",
    response: "Device",
    status: 201,
    errors: [404],
  },
  {
    method: "delete",
    path: "/devices/{id}",
    tag: "Auth",
    summary: "Sign a device out",
    description:
      "With a session: any device; one that an API token has registered goes with its token. With an API token: its own, and the token goes on working; with the passcode beside it, as with a session.",
    proof: true,
    path_params: ID,
    response: "Ok",
    errors: [404],
  },
  {
    method: "get",
    path: "/tokens",
    tag: "Auth",
    summary: "List the API tokens",
    description: "Without the tokens themselves.",
    session: true,
    response: "ApiTokenList",
  },
  {
    method: "post",
    path: "/tokens/read",
    tag: "Auth",
    summary: "List the API tokens, for an app",
    description: "What `GET /tokens` answers a session. The one that asks has `current`.",
    proof: true,
    response: "ApiTokenList",
  },
  {
    method: "post",
    path: "/tokens",
    tag: "Auth",
    summary: "Make an API token",
    description: "The answer holds the token, this once.",
    proof: true,
    body: "ApiTokenCreate",
    response: "ApiTokenCreated",
    status: 201,
  },
  {
    method: "delete",
    path: "/tokens/{id}",
    tag: "Auth",
    summary: "Revoke an API token",
    description: "It is refused from the next request on.",
    proof: true,
    path_params: ID,
    response: "Ok",
    errors: [404],
  },
  {
    method: "get",
    path: "/settings",
    tag: "Settings",
    summary: "Read settings",
    response: "Settings",
  },
  {
    method: "put",
    path: "/settings",
    tag: "Settings",
    summary: "Change settings",
    body: "SettingsUpdate",
    response: "Settings",
  },

  ...crud("Tasks", "/task-lists", "TaskList", "task list"),
  reorder("Tasks", "/task-lists", "task list"),
  {
    method: "get",
    path: "/tasks",
    tag: "Tasks",
    summary: "List tasks",
    description:
      "Without `view`: every live task, or the changes since `updated_since`. With `view`: filtered and ordered like the app's Tasks screen (`today` includes overdue).",
    query: [
      SINCE,
      {
        name: "view",
        description:
          "`today`, `all`, `calendar` (needs `from` and `to`) or `list` (needs `list_id`)",
      },
      { name: "list_id", description: "Task list id, for `view=list`" },
      { name: "from", description: "First day, `YYYY-MM-DD`, for `view=calendar`" },
      { name: "to", description: "Last day, `YYYY-MM-DD`, for `view=calendar`" },
      { name: "include_completed", description: "`true` to include completed tasks in a view" },
    ],
    response: "TaskPage",
  },
  ...crud("Tasks", "/tasks", "Task", "task").slice(1),
  reorder("Tasks", "/tasks", "task"),
  {
    method: "post",
    path: "/tasks/postpone-overdue",
    tag: "Tasks",
    summary: "Move overdue tasks to today",
    response: "PostponeResult",
  },

  ...crud("Goals", "/goal-lists", "GoalList", "goal list").map((o) => ({
    ...o,
    body: o.body?.replace("GoalList", "TaskList"),
  })),
  reorder("Goals", "/goal-lists", "goal list"),
  ...crud("Goals", "/goals", "Goal", "goal", [
    { name: "list_id", description: "Only goals in this goal list" },
  ]),
  reorder("Goals", "/goals", "goal"),
  {
    method: "post",
    path: "/goals/{id}/increment",
    tag: "Goals",
    summary: "Add to a progress goal",
    description:
      "`delta` may be negative. The amount never drops below zero; reaching the total completes the goal. Send an `op_id` of your own with each step, so that a repeated request counts once.",
    path_params: ID,
    body: "GoalIncrement",
    response: "Goal",
    errors: [404],
  },

  ...crud("Events", "/events", "Event", "event").map((o) =>
    o.method === "delete"
      ? { ...o, description: "Deleted for good. A tombstone is kept for `updated_since` sync." }
      : o.method === "get"
        ? {
            ...o,
            description:
              "Dates and deadlines to count down to, earliest first. `date` (and `time`, when set) are in the owner's time zone.",
          }
        : o,
  ),

  ...crud("Routines", "/routines", "Routine", "routine"),
  reorder("Routines", "/routines", "routine"),
  {
    method: "get",
    path: "/routines/days",
    tag: "Routines",
    summary: "Routine instances per day",
    description:
      "For each date: the routines scheduled that day, their logged result, and the day's completion. At most 400 days.",
    query: [
      { name: "from", description: "First day, `YYYY-MM-DD`", required: true },
      { name: "to", description: "Last day, `YYYY-MM-DD`", required: true },
    ],
    response: "RoutineDays",
  },
  {
    method: "put",
    path: "/routines/{id}/logs/{date}",
    tag: "Routines",
    summary: "Log a routine for a day",
    path_params: [...ID, { name: "date", description: "`YYYY-MM-DD`", required: true }],
    body: "RoutineLogSet",
    response: "RoutineLog",
    errors: [404],
  },

  {
    method: "get",
    path: "/focus/settings",
    tag: "Focus",
    summary: "Read timer settings",
    response: "FocusSettings",
  },
  {
    method: "put",
    path: "/focus/settings",
    tag: "Focus",
    summary: "Change timer settings",
    description: "`focus_list_on` and `nuclear_list_on` switch the two block lists on and off.",
    body: "FocusSettingsUpdate",
    response: "FocusSettings",
  },
  {
    method: "get",
    path: "/focus/state",
    tag: "Focus",
    summary: "Timer state",
    description:
      "State, settings, what is blocked right now, and the server clock. Compute the countdown as `phase_ends_at - (now + skew)`.",
    response: "FocusSnapshot",
  },
  {
    method: "post",
    path: "/focus/actions",
    tag: "Focus",
    summary: "Change the timer",
    description:
      "The server applies the transition only if `expectedVersion` matches the current `state.version`. On `409` the body has `ok: false`, the reason, and the current state to adopt. An action that is sent later (it was pressed with no signal) says in `at` when it was: the timer then runs from that moment, and a phase that is over by now is recorded as it was.",
    body: "FocusActionRequest",
    response: "FocusActionResponse",
    refusal: 409,
  },
  {
    method: "get",
    path: "/focus/sessions",
    tag: "Focus",
    summary: "Finished phases",
    query: [
      SINCE,
      { name: "from", description: "Lower bound on `started_at` (date or timestamp)" },
      { name: "to", description: "Upper bound on `started_at` (date or timestamp)" },
    ],
    response: "FocusSessionPage",
  },
  {
    method: "get",
    path: "/focus/stats",
    tag: "Focus",
    summary: "Focus statistics",
    query: [{ name: "days", description: "Length of the per-day series (default 30, max 366)" }],
    response: "FocusStats",
  },

  {
    method: "get",
    path: "/blocked-sites",
    tag: "Blocking",
    summary: "List blocked sites",
    description:
      "The sites of both block lists; `list` says which one a site is in. `focus` is blocked while a focus phase runs or is paused, `nuclear` all the time. Their switches are in `/focus/settings`, and what is blocked now is in `/focus/state`.",
    query: [SINCE],
    response: "BlockedSitePage",
  },
  {
    method: "post",
    path: "/blocked-sites",
    tag: "Blocking",
    summary: "Add sites to a block list",
    description:
      "Anything URL-like is reduced to a bare domain (`https://www.YouTube.com/watch` → `youtube.com`); a domain covers its subdomains. A site that is in the list already is left alone, so a retry is harmless.",
    body: "SitesChange",
    response: "BlockListSites",
  },
  {
    method: "delete",
    path: "/blocked-sites",
    tag: "Blocking",
    summary: "Take sites off a block list",
    body: "SitesChange",
    response: "BlockListSites",
  },

  {
    method: "get",
    path: "/quotes/random",
    tag: "Quotes",
    summary: "A random quote",
    response: "Quote",
  },
  {
    method: "get",
    path: "/quotes",
    tag: "Quotes",
    summary: "List quotes",
    description: "Built-in quotes and your own.",
    query: [SINCE],
    response: "QuotePage",
  },
  {
    method: "post",
    path: "/quotes",
    tag: "Quotes",
    summary: "Add a quote",
    body: "QuoteCreate",
    response: "Quote",
    status: 201,
  },
  {
    method: "delete",
    path: "/quotes",
    tag: "Quotes",
    summary: "Delete one of your quotes",
    query: [{ name: "id", description: "Quote id", required: true }],
    response: "Ok",
    errors: [404],
  },

  {
    method: "get",
    path: "/push/subscriptions",
    session: true,
    tag: "Push",
    summary: "List Web Push subscriptions",
    description: "The endpoints registered for the owner, oldest first. Keys are never returned.",
    response: "PushSubscriptionPage",
  },
  {
    method: "post",
    path: "/push/subscriptions",
    session: true,
    tag: "Push",
    summary: "Register a Web Push subscription",
    body: "PushSubscribe",
    response: "Ok",
    status: 201,
  },
  {
    method: "delete",
    path: "/push/subscriptions",
    session: true,
    tag: "Push",
    summary: "Remove a Web Push subscription",
    body: "PushUnsubscribe",
    response: "Ok",
  },
  {
    method: "post",
    path: "/push/apple",
    tag: "Push",
    summary: "Register an iPhone app for notifications",
    description:
      "An app with an API token names its device first (`POST /devices`); without one the answer is 409. Registers a device or Live Activity token with Apple's push service. Idempotent: call it on every launch. A token Apple no longer accepts is removed by the server.",
    body: "ApplePushRegister",
    response: "Ok",
    status: 201,
    errors: [409],
  },
  {
    method: "delete",
    path: "/push/apple",
    tag: "Push",
    summary: "Remove an Apple token",
    body: "ApplePushUnregister",
    response: "Ok",
  },
  {
    method: "post",
    path: "/push/test",
    tag: "Push",
    summary: "Send a test notification to every device",
    response: "PushTest",
  },
  {
    method: "get",
    path: "/push/apple/key",
    tag: "Push",
    summary: "Whether the server can send Apple pushes",
    response: "ApplePushStatus",
  },
  {
    method: "put",
    path: "/push/apple/key",
    tag: "Push",
    summary: "Set the Apple push key",
    description: "The key is checked, stored encrypted on the server and never returned.",
    body: "ApplePushKey",
    response: "ApplePushStatus",
    errors: [400, 409],
  },
  {
    method: "delete",
    path: "/push/apple/key",
    tag: "Push",
    summary: "Forget the Apple push key",
    response: "ApplePushStatus",
    errors: [409],
  },
  {
    method: "get",
    path: "/sync",
    tag: "Data",
    summary: "Everything since a moment, in one call",
    description:
      "For a client with a store of its own. Without `updated_since` it answers with everything; with it, with what changed and what is gone. Apply it by id: the last seconds may come twice.",
    query: [SINCE],
    response: "Sync",
  },
  {
    method: "get",
    path: "/live",
    tag: "Data",
    summary: "Hear at once that something has changed",
    description:
      "Server-sent events for as long as you listen. `ready`: the server hears changes now. `change`: something `GET /sync` answers with has changed. Both carry only the newest cursor; pull with it unless yours is as new. A comment comes every 20 seconds: after 45 seconds of nothing, connect again. The stream ends when the token is stopped or the session ends.",
    response: "LiveCursor",
    stream: true,
  },
  {
    method: "get",
    path: "/export",
    tag: "Data",
    summary: "Export everything as JSON",
    response: "Export",
  },
  {
    method: "post",
    path: "/import",
    tag: "Data",
    summary: "Import an export",
    description: "Merges by id; importing the same file twice changes nothing.",
    body: "Export",
    response: "Ok",
  },
  {
    method: "get",
    path: "/auth/session",
    session: true,
    tag: "Auth",
    summary: "The web app's session",
    description: "For the web app's own cookie: a short-lived access token for Realtime.",
    response: "WebSession",
    errors: [400, 503],
  },
  {
    method: "post",
    path: "/auth/passcode/change",
    proof: true,
    tag: "Auth",
    summary: "Change the passcode",
    description: "Nobody is signed out by it, and every token goes on working.",
    body: "PasscodeChange",
    response: "PasscodeChanged",
    errors: [423],
  },
  {
    method: "post",
    path: "/auth/logout-everywhere",
    proof: true,
    tag: "Auth",
    summary: "End every session on every device",
    description: "API tokens go on working.",
    response: "Ok",
  },
  {
    method: "post",
    path: "/auth/pin",
    tag: "Auth",
    summary: "What `/auth/passcode` was called until version 1.0",
    public: true,
    deprecated: true,
    body: "OldPasscodeRequest",
    response: "PasscodeResponse",
    errors: [401, 423, 429],
  },
  {
    method: "post",
    path: "/auth/unlock",
    session: true,
    tag: "Auth",
    summary: "How a page of version 1.0 unlocks itself",
    deprecated: true,
    body: "OldUnlockRequest",
    response: "Ok",
    errors: [423],
  },
  {
    method: "get",
    path: "/openapi.json",
    tag: "Instance",
    summary: "This description",
    public: true,
    response: "OpenApi",
  },
  {
    method: "get",
    base: "/api",
    path: "/health",
    tag: "Instance",
    summary: "Whether the server is up, and which build it is",
    public: true,
    response: "Health",
  },
  {
    method: "get",
    base: "/api",
    path: "/setup/connection",
    tag: "Connection",
    summary: "Where the data is, and whether its tables are current",
    description: "Never a key.",
    response: "Connection",
  },
  {
    method: "post",
    base: "/api",
    path: "/setup/connect",
    tag: "Connection",
    summary: "Test the connection, or set it",
    description:
      'With `dryRun` it only looks, and what is left out is taken from what is set: `{"dryRun": true}` is *Test it* in Settings. Without, it needs a session once the setup is over, and saves when every check passes. Open to anybody until there is a passcode.',
    body: "SetupConnectRequest",
    response: "SetupConnect",
    errors: [403],
  },
  {
    method: "post",
    base: "/api",
    path: "/setup/migrate",
    tag: "Connection",
    summary: "Update the tables",
    description: "One JSON object to a line, while it goes on. Running it again changes nothing.",
    type: "application/x-ndjson",
    response: "SetupProgress",
  },
  {
    method: "get",
    base: "/api",
    path: "/setup/state",
    tag: "Setup",
    summary: "How far the setup is",
    public: true,
    response: "SetupState",
  },
  {
    method: "post",
    base: "/api",
    path: "/setup/check",
    session: true,
    tag: "Setup",
    summary: "Look at one field of the setup",
    description: "Open to anybody until there is a passcode.",
    body: "SetupCheckRequest",
    response: "SetupCheck",
  },
  {
    method: "get",
    base: "/api",
    path: "/setup/sql",
    session: true,
    tag: "Setup",
    summary: "The script that makes the tables, to run by hand",
    description: "Open to anybody until there is a passcode.",
    type: "text/plain",
    response: "SetupSql",
  },
  {
    method: "post",
    base: "/api",
    path: "/setup/sql/read",
    proof: true,
    tag: "Setup",
    summary: "The script that makes the tables, for an app",
    description: "What `GET /setup/sql` answers a session.",
    type: "text/plain",
    response: "SetupSql",
  },
  {
    method: "post",
    base: "/api",
    path: "/setup/verify",
    proof: true,
    tag: "Setup",
    summary: "Look whether the tables are there",
    description: "Open to anybody until there is a passcode.",
    response: "SetupVerify",
  },
  {
    method: "post",
    base: "/api",
    path: "/setup/passcode",
    tag: "Setup",
    summary: "Choose the first passcode",
    description: "Refused once there is one.",
    public: true,
    body: "SetupPasscodeRequest",
    response: "SetupPasscode",
    errors: [403, 429],
  },
];

/** What an operation that takes a proof answers a token. */
const PROOF_ERRORS: Record<number, string> = {
  403: "With an API token: `needs_proof`, send the passcode with it; or `wrong_passcode`",
  429: "Too many requests, or with an API token `wait`: too many wrong passcodes, everybody's together. Come again after `Retry-After` seconds",
};

const ERROR_TEXT: Record<number, string> = {
  400: "The request was not valid",
  401: "Missing, expired or ended session, or a token that was stopped",
  403: "An API token is not enough: this needs a session",
  404: "Not found",
  409: "The state changed first",
  423: "Sign-in is temporarily locked",
  429: "Too many requests: come again after `Retry-After` seconds",
  503: "Not set up yet: come again after `Retry-After` seconds",
};

/** JSON Schema for a zod schema, as request input or response output. */
function jsonSchema(schema: z.ZodType, io: "input" | "output"): unknown {
  const out = z.toJSONSchema(schema, {
    io,
    unrepresentable: "any",
    target: "draft-2020-12",
  }) as Record<string, unknown>;
  delete out.$schema;
  return relax(out);
}

/** Responses may gain fields in later versions, so nothing is declared closed. */
function relax(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(relax);
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "additionalProperties" && v === false) continue;
      out[k] = relax(v);
    }
    return out;
  }
  return node;
}

const REQUEST_SCHEMAS = new Set(OPERATIONS.map((o) => o.body).filter(Boolean));

const server = (base: string) => ({
  url: `{appUrl}${base}`,
  variables: {
    appUrl: {
      default: "https://planner.example.com",
      description: "Where your instance is served",
    },
  },
});

export function buildOpenApi(version = "1.0.0"): Record<string, unknown> {
  const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
  const errorResponse = (description: string) => ({
    description,
    content: { "application/json": { schema: ref("Error") } },
  });
  const requestBody = ({ body, proof }: Operation) => {
    const parts = [...(body ? [ref(body)] : []), ...(proof ? [ref("Proof")] : [])];
    const schema = parts.length > 1 ? { allOf: parts } : parts[0];
    return { required: Boolean(body), content: { "application/json": { schema } } };
  };
  const paths: Record<string, Record<string, unknown>> = {};

  for (const op of OPERATIONS) {
    if (!SCHEMAS[op.response] || (op.body && !SCHEMAS[op.body]))
      throw new Error(`Unknown schema in ${op.method} ${op.path}`);
    const parameters = [
      ...(op.path_params ?? []).map((p) => ({
        name: p.name,
        in: "path",
        required: true,
        description: p.description,
        schema: { type: "string" },
      })),
      ...(op.query ?? []).map((p) => ({
        name: p.name,
        in: "query",
        required: p.required ?? false,
        description: p.description,
        schema: { type: "string" },
        ...(p.example ? { example: p.example } : {}),
      })),
    ];
    const responses: Record<string, unknown> = {
      [String(op.status ?? 200)]: {
        description: "Success",
        content: {
          [op.type ?? (op.stream ? "text/event-stream" : "application/json")]: {
            schema: ref(op.response),
          },
        },
      },
    };
    const errors = new Set([
      ...(op.body || op.query || op.proof ? [400] : []),
      ...(op.public ? [] : [401, 429, 503]),
      ...(op.session || op.proof ? [403] : []),
      ...(op.errors ?? []),
    ]);
    for (const status of [...errors].sort())
      responses[String(status)] = errorResponse(
        (op.proof ? PROOF_ERRORS[status] : undefined) ?? ERROR_TEXT[status] ?? "Error",
      );
    if (op.refusal)
      responses[String(op.refusal)] = {
        description: ERROR_TEXT[op.refusal],
        content: { "application/json": { schema: ref(op.response) } },
      };
    const path = (paths[op.path] ??= op.base ? { servers: [server(op.base)] } : {});
    path[op.method] = {
      operationId: `${op.method}${op.path.replace(/[{}]/g, "").replace(/[/-]+(\w)/g, (_, c: string) => c.toUpperCase())}`,
      tags: [op.tag],
      summary: op.summary,
      ...(op.description ? { description: op.description } : {}),
      ...(op.deprecated ? { deprecated: true } : {}),
      ...(op.public ? { security: [] } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(op.proof ? { "x-proof": "passcode" } : {}),
      ...(op.body || op.proof ? { requestBody: requestBody(op) } : {}),
      responses,
    };
  }

  const schemas: Record<string, unknown> = {};
  for (const name of Object.keys(SCHEMAS).sort()) {
    schemas[name] = jsonSchema(
      SCHEMAS[name] as z.ZodType,
      REQUEST_SCHEMAS.has(name) ? "input" : "output",
    );
  }

  return {
    openapi: "3.1.0",
    info: {
      title: "Stellar API",
      version,
      description:
        "REST API of a self-hosted Stellar instance. Send `Authorization: Bearer <token>`: an API token made in Settings (it begins `sp_`), which is enough for a whole app, or the access token `POST /auth/passcode` returns. Row-level security applies to both. What has `x-proof` refuses a token alone, and takes one with the passcode in the body of that very request: `{ proof: { passcode } }`. Errors are `{ error: { code, message } }`. List endpoints accept `updated_since` and return `deleted_ids` for delta sync.",
    },
    servers: [server("/api/v1")],
    security: [{ bearer: [] }],
    tags: [...new Set(OPERATIONS.map((o) => o.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearer: {
          type: "http",
          scheme: "bearer",
          description:
            "An API token from Settings, or the Supabase access token (a JWT) from `POST /auth/passcode`",
        },
      },
      schemas,
    },
  };
}
