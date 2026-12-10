import { ApiError, ConfigError, UsageError } from "../../errors.js";
import { findUsersByEmail, inviteUsers, type AccountUser } from "../../monday-api.js";
import { createClient } from "../client-helpers.js";
import {
  assertWritable,
  confirmDestructive,
  dryRunSummary,
  printDryRun,
  reportAbort,
} from "../guardrails.js";
import { reporter } from "../output.js";
import type { MutationOpts } from "../types.js";

/** The CLI's role names, and the `UserRole` value Monday takes for each. */
export const ROLES = { member: "MEMBER", viewer: "VIEW_ONLY", guest: "GUEST", admin: "ADMIN" } as const;
export type RoleName = keyof typeof ROLES;

/** Monday's `Product` values. `work_management` is the main "monday" product. */
export const PRODUCTS = [
  "work_management",
  "crm",
  "dev",
  "service",
  "whiteboard",
  "knowledge",
  "forms",
  "workflows",
] as const;
export type ProductName = (typeof PRODUCTS)[number];

/** The most addresses one run takes: Monday's default page of users, so the check before inviting sees them all. */
export const MAX_INVITES = 200;

type InviteOpts = MutationOpts & { role?: string; product?: string };

export type InviteOutcome = "invited" | "already_in_account" | "refused" | "not_confirmed" | "would_invite";

export type InviteRow = {
  email: string;
  outcome: InviteOutcome;
  id?: string;
  name?: string;
  status?: string;
  kind?: string;
  message?: string;
};

export function parseRole(value: string | undefined): { name: RoleName; apiValue: string } {
  const name = (value ?? "member").trim().toLowerCase();
  if (!Object.hasOwn(ROLES, name)) {
    throw new UsageError(`Unknown role "${value}".`, `Use one of: ${Object.keys(ROLES).join(", ")}.`);
  }
  return { name: name as RoleName, apiValue: ROLES[name as RoleName] };
}

export function parseProduct(value: string | undefined): ProductName {
  const name = (value ?? "work_management").trim().toLowerCase();
  if (!(PRODUCTS as readonly string[]).includes(name)) {
    throw new UsageError(`Unknown product "${value}".`, `Use one of: ${PRODUCTS.join(", ")}.`);
  }
  return name as ProductName;
}

/** Lower-case each address, check it has an @ and a dot in the domain, and drop repeats. */
export function cleanEmails(values: string[]): string[] {
  const out: string[] = [];
  const bad: string[] = [];
  for (const raw of values) {
    const email = raw.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@.]+$/.test(email) || /\.\./.test(email.split("@")[1] ?? "")) {
      bad.push(raw);
    } else if (!out.includes(email)) {
      out.push(email);
    }
  }
  if (bad.length) {
    throw new UsageError(
      `Not an email address: ${bad.map((b) => `"${b}"`).join(", ")}.`,
      "Give each address in full, such as name@example.com."
    );
  }
  if (out.length === 0) throw new UsageError("Give at least one email address.");
  if (out.length > MAX_INVITES) {
    throw new UsageError(`Too many addresses: ${out.length}.`, `Invite at most ${MAX_INVITES} people in one run.`);
  }
  return out;
}

function roleLabel(role: RoleName): string {
  return role === "viewer" ? "Viewer" : role.charAt(0).toUpperCase() + role.slice(1);
}

function productLabel(product: ProductName): string {
  return product.replace(/_/g, " ");
}

function people(n: number): string {
  return n === 1 ? "1 person" : `${n} people`;
}

/**
 * Monday refuses a call the token has no scope for with "missing required scopes".
 * The generic hint would send the person to check their IDs, so say what is missing.
 */
function explainScope(error: unknown, scope: string): never {
  if (error instanceof ApiError && /missing required scopes?/i.test(error.message)) {
    throw new ConfigError(
      `Your sign-in lacks the \`${scope}\` scope, so Monday refused the request.`,
      `Once the Monday app you sign in through has \`${scope}\`, run \`monday login --oauth --force\` to get a token with it. ` +
        "Or set MONDAY_API_KEY to the personal API token of an account admin."
    );
  }
  // A refused token (401) keeps its own sign-in hint.
  if (
    error instanceof ApiError &&
    error.status !== 401 &&
    /permission|not (allowed|authori[sz]ed|permitted)|forbidden|unauthori[sz]ed/i.test(error.message)
  ) {
    throw new ConfigError(
      error.message,
      "This is a permission problem: the token works, but its user may not be allowed to invite people. `monday me` shows who is signed in."
    );
  }
  throw error;
}

function rowLine(row: InviteRow): string {
  const who = row.id ? ` (${row.id}, ${String(row.status ?? "").toLowerCase()}, ${String(row.kind ?? "").replace(/_/g, " ")})` : "";
  switch (row.outcome) {
    case "invited":
      return `  invited: ${row.email}${who}`;
    case "already_in_account":
      return `  already in the account, not sent: ${row.email}${who}`;
    case "refused":
      return `  refused: ${row.email}: ${row.message ?? "no reason given"}`;
    case "not_confirmed":
      return `  not confirmed: ${row.email}: ${row.message ?? "Monday did not list this person after the invite"}`;
    case "would_invite":
      return `  would invite: ${row.email}`;
  }
}

/** Index users by lower-cased address. */
function byEmail(users: AccountUser[]): Map<string, AccountUser> {
  return new Map(users.map((u) => [String(u.email).toLowerCase(), u]));
}

/**
 * Invite people to the account. A pre-check leaves out anyone already there, and a
 * read-back after the invite confirms each person. Exits 1 when anyone was not invited.
 */
export async function usersInviteCommand(emailArgs: string[], opts: InviteOpts = {}): Promise<void> {
  const r = reporter(opts);
  const emails = cleanEmails(emailArgs);
  const role = parseRole(opts.role);
  const product = parseProduct(opts.product);
  assertWritable(opts);

  const client = createClient(opts);
  const existing = byEmail(await findUsersByEmail(client, emails).catch((e) => explainScope(e, "users:read")));

  const rows: InviteRow[] = [];
  const toInvite: string[] = [];
  for (const email of emails) {
    const user = existing.get(email);
    if (user) {
      rows.push({ email, outcome: "already_in_account", id: user.id, name: user.name, status: user.status, kind: user.kind });
    } else {
      toInvite.push(email);
    }
  }

  const what = `${people(toInvite.length)} as ${roleLabel(role.name)} to ${productLabel(product)}`;
  const counts = (succeeded: number, failed: number) => ({ total: emails.length, succeeded, failed });

  if (toInvite.length === 0) {
    printDryRun(
      dryRunSummary(false, "No one to invite: every address is already in the account."),
      Boolean(opts.dryRun),
      r,
      { counts: counts(0, 0), results: rows }
    );
    for (const row of rows) r.line(rowLine(row));
    return;
  }

  if (opts.dryRun) {
    const preview = [...rows, ...toInvite.map((email): InviteRow => ({ email, outcome: "would_invite" }))];
    printDryRun(dryRunSummary(true, `Would invite ${what}.`), true, r, {
      role: role.apiValue,
      product,
      counts: counts(0, 0),
      results: preview,
    });
    for (const row of preview) r.line(rowLine(row));
    return;
  }

  const answer = await confirmDestructive(`Invite ${what}?`, opts);
  if (!answer.confirmed) {
    reportAbort(r, answer.reason, `Did not invite anyone.`);
    return;
  }

  const result = await inviteUsers(client, toInvite, role.apiValue, product).catch((e) => explainScope(e, "users:write"));
  const refused = new Map<string, string>();
  const unattributed: string[] = [];
  for (const err of result?.errors ?? []) {
    if (err.email) refused.set(err.email.toLowerCase(), err.message);
    else unattributed.push(err.message);
  }

  // Monday's answer is not the proof: read the people back, and call someone
  // invited only when the account lists them.
  const after = byEmail(await findUsersByEmail(client, toInvite).catch((e) => explainScope(e, "users:read")));
  for (const email of toInvite) {
    const user = after.get(email);
    if (refused.has(email)) {
      rows.push({ email, outcome: "refused", message: refused.get(email) });
    } else if (user) {
      rows.push({ email, outcome: "invited", id: user.id, name: user.name, status: user.status, kind: user.kind });
    } else {
      rows.push({
        email,
        outcome: "not_confirmed",
        message: unattributed.length ? unattributed.join("; ") : "Monday did not list this person after the invite",
      });
    }
  }

  const invited = rows.filter((row) => row.outcome === "invited").length;
  const failed = rows.filter((row) => row.outcome === "refused" || row.outcome === "not_confirmed").length;
  const ok = failed === 0;
  const summary =
    invited === 0
      ? `Invited no one: ${people(failed)} not invited.`
      : `Invited ${people(invited)} as ${roleLabel(role.name)} to ${productLabel(product)}` +
        (failed ? `; ${people(failed)} not invited.` : ".");

  printDryRun(dryRunSummary(invited > 0, summary), false, r, {
    ok,
    role: role.apiValue,
    product,
    counts: counts(invited, failed),
    results: rows,
  });
  for (const row of rows) r.line(rowLine(row));
  if (invited > 0) r.line("If the invitation email does not arrive, resend it from Admin, then Users, in Monday.");
  if (!ok) process.exitCode = 1;
}
