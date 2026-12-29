import { existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { decryptJson, encryptJson, type Envelope } from "./crypto";
import { dataPath } from "./paths";
import type { StoredPasskey } from "./passkeys";
import { appSecret } from "./secret";

/** A key from an Apple developer account (Certificates, Identifiers & Profiles, Keys). */
export interface ApplePushKey {
  keyId: string;
  teamId: string;
  /** The contents of the .p8 file. */
  key: string;
}

/** Everything the server needs to run, stored encrypted at /data/config.json. */
export interface StoredConfig {
  version: 1;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  supabaseServiceRoleKey: string | null;
  databaseUrl: string | null;
  /** True once sp_schema_version reports the latest migration. */
  schemaVerified: boolean;
  ownerUserId: string | null;
  /** Random 64-char password of the hidden owner user. Exists only here. */
  ownerPassword: string | null;
  /** argon2id hash of the passcode. Null until the passcode step, or after RESET_PASSCODE. */
  passcodeHash: string | null;
  /** How many digits it has, so that every keypad can send it on the last one. */
  passcodeLength: number | null;
  /** Counts up with every change, so that a device knows when the one it checks by itself is old. */
  passcodeVersion: number;
  /** Other ways in beside the passcode, each for the address it was made at (passkeys.ts). */
  passkeys: StoredPasskey[];
  vapid: { publicKey: string; privateKey: string } | null;
  /** Signs notifications to an iPhone app. Null until the owner adds their Apple key. */
  applePush: ApplePushKey | null;
  setupCompletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SetupStage = "connect" | "database" | "passcode" | "complete";

/** Config with environment overrides applied. */
export interface EffectiveConfig extends StoredConfig {
  publicAppUrl: string | null;
  /** Which values come from the environment (shown read-only in the UI). */
  fromEnv: {
    supabaseUrl: boolean;
    anonKey: boolean;
    serviceRoleKey: boolean;
    databaseUrl: boolean;
    applePush: boolean;
  };
  stage: SetupStage;
  configured: boolean;
}

const FILE = "config.json";

export function emptyConfig(): StoredConfig {
  const now = new Date().toISOString();
  return {
    version: 1,
    supabaseUrl: null,
    supabaseAnonKey: null,
    supabaseServiceRoleKey: null,
    databaseUrl: null,
    schemaVerified: false,
    ownerUserId: null,
    ownerPassword: null,
    passcodeHash: null,
    passcodeLength: null,
    passcodeVersion: 0,
    passkeys: [],
    vapid: null,
    applePush: null,
    setupCompletedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** What it was called until version 1.0 (December 2026). */
interface OldNames {
  pinHash?: string | null;
  pinLength?: number | null;
}
function withNewNames(stored: StoredConfig & OldNames): StoredConfig {
  const { pinHash, pinLength, ...rest } = stored;
  return {
    ...rest,
    passcodeHash: rest.passcodeHash ?? pinHash ?? null,
    passcodeLength: rest.passcodeLength ?? pinLength ?? null,
  };
}

interface Cache {
  mtimeMs: number;
  size: number;
  stored: StoredConfig;
}
let cache: Cache | null = null;

/** Reads the stored config (null when the app has never been set up). Cached by file mtime. */
export function readStoredConfig(): StoredConfig | null {
  const file = dataPath(FILE);
  if (!existsSync(file)) {
    cache = null;
    return null;
  }
  const stat = statSync(file);
  if (cache && cache.mtimeMs === stat.mtimeMs && cache.size === stat.size) return cache.stored;
  const envelope = JSON.parse(readFileSync(file, "utf8")) as Envelope;
  const stored = withNewNames({
    ...emptyConfig(),
    ...decryptJson<StoredConfig & OldNames>(envelope, appSecret().value),
  });
  cache = { mtimeMs: stat.mtimeMs, size: stat.size, stored };
  return stored;
}

export function writeStoredConfig(config: StoredConfig): StoredConfig {
  const file = dataPath(FILE);
  const next = { ...config, updatedAt: new Date().toISOString() };
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(encryptJson(next, appSecret().value)), { mode: 0o600 });
  renameSync(tmp, file);
  cache = null;
  return next;
}

export function updateStoredConfig(patch: Partial<StoredConfig>): StoredConfig {
  return writeStoredConfig({ ...(readStoredConfig() ?? emptyConfig()), ...patch });
}

function env(name: string): string | null {
  const v = process.env[name]?.trim();
  return v ? v : null;
}

export function stageOf(
  c: Pick<
    StoredConfig,
    | "supabaseUrl"
    | "supabaseAnonKey"
    | "supabaseServiceRoleKey"
    | "schemaVerified"
    | "passcodeHash"
    | "ownerUserId"
    | "ownerPassword"
  >,
): SetupStage {
  if (!c.supabaseUrl || !c.supabaseAnonKey || !c.supabaseServiceRoleKey) return "connect";
  if (!c.schemaVerified) return "database";
  if (!c.passcodeHash || !c.ownerUserId || !c.ownerPassword) return "passcode";
  return "complete";
}

/** The Apple key from the environment: all three values, or none. */
function appleKeyFromEnv(): ApplePushKey | null {
  const keyId = env("APPLE_PUSH_KEY_ID");
  const teamId = env("APPLE_TEAM_ID");
  const key = env("APPLE_PUSH_KEY");
  return keyId && teamId && key ? { keyId, teamId, key } : null;
}

/** Stored config merged with env overrides (env wins). */
export function getConfig(): EffectiveConfig {
  const stored = readStoredConfig() ?? emptyConfig();
  const merged: StoredConfig = {
    ...stored,
    supabaseUrl: env("SUPABASE_URL")?.replace(/\/+$/, "") ?? stored.supabaseUrl,
    supabaseAnonKey: env("SUPABASE_ANON_KEY") ?? stored.supabaseAnonKey,
    supabaseServiceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY") ?? stored.supabaseServiceRoleKey,
    databaseUrl: env("DATABASE_URL") ?? stored.databaseUrl,
    applePush: appleKeyFromEnv() ?? stored.applePush,
  };
  const stage = stageOf(merged);
  return {
    ...merged,
    publicAppUrl: normalizePublicUrl(env("PUBLIC_APP_URL")),
    fromEnv: {
      supabaseUrl: env("SUPABASE_URL") !== null,
      anonKey: env("SUPABASE_ANON_KEY") !== null,
      serviceRoleKey: env("SUPABASE_SERVICE_ROLE_KEY") !== null,
      databaseUrl: env("DATABASE_URL") !== null,
      applePush: appleKeyFromEnv() !== null,
    },
    stage,
    configured: stage === "complete",
  };
}

/** Config that is guaranteed to be complete; throws otherwise. */
export interface ReadyConfig extends EffectiveConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceRoleKey: string;
  ownerUserId: string;
  ownerPassword: string;
  passcodeHash: string;
}

export class NotConfiguredError extends Error {
  constructor() {
    super("Stellar has not been set up yet.");
    this.name = "NotConfiguredError";
  }
}

export function requireConfig(): ReadyConfig {
  const c = getConfig();
  if (!c.configured) throw new NotConfiguredError();
  return c as ReadyConfig;
}

export function resetPasscodeRequested(): boolean {
  return /^(1|true|yes)$/i.test(process.env.RESET_PASSCODE ?? "");
}

/**
 * RESET_PASSCODE=1 recovery: on boot, clear the passcode so the app returns to the
 * "Create your passcode" step. Returns true when a passcode was cleared.
 */
export function applyPasscodeReset(): boolean {
  if (!resetPasscodeRequested()) return false;
  const stored = readStoredConfig();
  if (!stored?.passcodeHash) return false;
  writeStoredConfig({ ...stored, passcodeHash: null, passcodeLength: null });
  return true;
}

/**
 * PUBLIC_APP_URL as an origin-safe URL. "planner.example.com" (no scheme) is a common way
 * to write it; left as typed it made `new URL()` throw in every request that looked at it.
 * A missing scheme becomes https, and a value that still is not a URL is ignored.
 */
export function normalizePublicUrl(raw: string | undefined | null): string | null {
  const value = raw?.trim().replace(/\/+$/, "");
  if (!value) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return withScheme;
  } catch {
    return null;
  }
}
