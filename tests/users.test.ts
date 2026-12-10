// `monday users invite`, driven through the built CLI against the fake server. No test
// here reaches the real Monday account: setup.ts refuses any host but this machine.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanEmails, parseProduct, parseRole } from "../src/cli/commands/users.js";
import type { Call } from "./fake-monday.js";
import { fakeMonday } from "./fake-monday.js";
import { runCli } from "./run-cli.js";

let fake: Awaited<ReturnType<typeof fakeMonday>>;
let env: Record<string, string>;
let answer: (call: Call) => unknown;

beforeEach(async () => {
  answer = () => ({});
  fake = await fakeMonday((call) => answer(call));
  env = { MONDAY_BASE_URL: fake.url, MONDAY_API_KEY: "good-token" };
});

afterEach(async () => {
  await fake.close();
});

const isInvite = (call: Call) => call.query.includes("invite_users");
const isLookup = (call: Call) => /\busers\s*\(/.test(call.query);

type User = { id: string; name: string; email: string; kind: string; status: string };

/**
 * A small account: `existing` are already there. An invite adds each address that
 * `refuse` does not name, as a pending member.
 */
function account(existing: User[], opts: { refuse?: Record<string, string>; inviteReply?: unknown } = {}) {
  const users = [...existing];
  return (call: Call): unknown => {
    if (isInvite(call)) {
      if (opts.inviteReply) return opts.inviteReply;
      const invited: User[] = [];
      const errors: Array<{ message: string; code: string; email: string }> = [];
      for (const email of call.variables.emails as string[]) {
        const reason = opts.refuse?.[email];
        if (reason) {
          errors.push({ message: reason, code: "ERROR", email });
        } else {
          const user = { id: String(100 + users.length), name: email, email, kind: "member", status: "PENDING" };
          users.push(user);
          invited.push(user);
        }
      }
      return { invite_users: { invited_users: invited.map(({ id, name, email }) => ({ id, name, email })), errors } };
    }
    if (isLookup(call)) {
      const wanted = new Set((call.variables.emails as string[]).map((e) => e.toLowerCase()));
      return { users: users.filter((u) => wanted.has(u.email.toLowerCase())) };
    }
    return {};
  };
}

const MISSING_SCOPE = {
  status: 200,
  body: {
    errors: [
      {
        message: "Unauthorized to load field 'Mutation.invite_users', Reason: missing required scopes.",
        extensions: { code: "UNAUTHORIZED_FIELD_OR_TYPE" },
      },
    ],
  },
};

describe("users invite: values checked before any call", () => {
  it.each([
    ["member", "MEMBER"],
    ["viewer", "VIEW_ONLY"],
    ["guest", "GUEST"],
    ["admin", "ADMIN"],
    ["Admin", "ADMIN"],
    [undefined, "MEMBER"],
  ])("role %s maps to %s", (input, expected) => {
    expect(parseRole(input).apiValue).toBe(expected);
  });

  it("product defaults to work_management and takes Monday's values", () => {
    expect(parseProduct(undefined)).toBe("work_management");
    expect(parseProduct("CRM")).toBe("crm");
  });

  it("refuses an unknown role or product, listing the allowed values", () => {
    expect(() => parseRole("owner")).toThrow(/Unknown role/);
    try {
      parseProduct("sales");
    } catch (e) {
      expect((e as { hint: string }).hint).toContain("work_management, crm");
    }
    expect(() => parseProduct("sales")).toThrow(/Unknown product/);
  });

  it("lower-cases addresses and drops repeats", () => {
    expect(cleanEmails([" A@Example.com", "a@example.com", "b@example.co.uk"])).toEqual([
      "a@example.com",
      "b@example.co.uk",
    ]);
  });

  it.each(["nobody", "a@b", "a@@b.com", "a b@c.com", "a@b..com", "a@b."])("refuses %s as an address", (bad) => {
    expect(() => cleanEmails([bad])).toThrow(/Not an email address/);
  });

  it.each([
    ["a bad role", ["users", "invite", "a@example.com", "--role", "owner", "--yes"]],
    ["a bad product", ["users", "invite", "a@example.com", "--product", "sales", "--yes"]],
    ["a bad address", ["users", "invite", "not-an-address", "--yes"]],
  ])("the CLI refuses %s and calls nothing", async (_name, args) => {
    const { code, stderr } = await runCli(args, { env });
    expect(code).toBe(1);
    expect(JSON.parse(stderr).hint).toMatch(/Use one of|Give each address/);
    expect(fake.calls).toEqual([]);
  });
});

describe("users invite: guards", () => {
  it("refuses in read-only mode and calls nothing", async () => {
    for (const run of [
      () => runCli(["--read-only", "users", "invite", "a@example.com", "--yes"], { env }),
      () => runCli(["users", "invite", "a@example.com", "--yes"], { env: { ...env, MONDAY_READ_ONLY: "1" } }),
    ]) {
      const { code, stderr } = await run();
      expect(code).toBe(1);
      expect(JSON.parse(stderr).message).toContain("Read-only");
    }
    expect(fake.calls).toEqual([]);
  });

  it("--dry-run runs the check, lists who would be invited, and sends no invite", async () => {
    answer = account([{ id: "5", name: "Ann", email: "ann@example.com", kind: "member", status: "ACTIVE" }]);
    const { code, stdout } = await runCli(
      ["users", "invite", "ann@example.com", "new@example.com", "--role", "viewer", "--dry-run"],
      { env }
    );
    expect(code).toBe(0);
    const out = JSON.parse(stdout);
    expect(out).toMatchObject({ ok: true, dryRun: true, changed: false, role: "VIEW_ONLY", product: "work_management" });
    expect(out.summary).toBe("Would invite 1 person as Viewer to work management.");
    expect(out.results).toEqual([
      expect.objectContaining({ email: "ann@example.com", outcome: "already_in_account", id: "5" }),
      { email: "new@example.com", outcome: "would_invite" },
    ]);
    expect(fake.calls.some(isInvite)).toBe(false);
  });

  it("needs --yes when nobody can answer, and sends no invite", async () => {
    answer = account([]);
    const { code, stdout } = await runCli(["users", "invite", "new@example.com"], { env });
    expect(code).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({ aborted: true, changed: false, hint: expect.stringContaining("--yes") });
    expect(fake.calls.some(isInvite)).toBe(false);
  });
});

describe("users invite: against the fake account", () => {
  it("invites, with values in variables, and confirms each person by reading them back", async () => {
    answer = account([]);
    const { code, stdout } = await runCli(
      ["users", "invite", "New@Example.com", "two@example.com", "--product", "crm", "--yes"],
      { env }
    );
    expect(code).toBe(0);
    const invite = fake.calls.find(isInvite)!;
    expect(invite.variables).toEqual({ emails: ["new@example.com", "two@example.com"], role: "MEMBER", product: "crm" });
    expect(invite.query).not.toContain("new@example.com");
    // Check, invite, read back.
    expect(fake.calls.map((c) => (isInvite(c) ? "invite" : isLookup(c) ? "lookup" : c.query))).toEqual([
      "lookup",
      "invite",
      "lookup",
    ]);
    const out = JSON.parse(stdout);
    expect(out).toMatchObject({ ok: true, dryRun: false, changed: true, counts: { total: 2, succeeded: 2, failed: 0 } });
    expect(out.results[0]).toMatchObject({ email: "new@example.com", outcome: "invited", status: "PENDING", kind: "member" });
  });

  it("asks Monday for every status, so a pending invite is found", async () => {
    answer = account([]);
    await runCli(["users", "invite", "new@example.com", "--yes"], { env });
    expect(fake.calls[0]!.query).toMatch(/status:\s*\[ACTIVE, INACTIVE, PENDING\]/);
  });

  it("leaves out people already in the account, and changes nothing when no one is left", async () => {
    answer = account([{ id: "5", name: "Ann", email: "ann@example.com", kind: "guest", status: "PENDING" }]);
    const { code, stdout } = await runCli(["users", "invite", "ANN@example.com", "--yes"], { env });
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      ok: true,
      changed: false,
      results: [{ email: "ann@example.com", outcome: "already_in_account", id: "5", status: "PENDING" }],
    });
    expect(fake.calls.some(isInvite)).toBe(false);
  });

  it("a dry run where everyone is already in the account still says it is a dry run", async () => {
    answer = account([{ id: "5", name: "Ann", email: "ann@example.com", kind: "member", status: "ACTIVE" }]);
    const { code, stdout } = await runCli(["users", "invite", "ann@example.com", "--dry-run"], { env });
    expect(code).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ ok: true, dryRun: true, changed: false });
    expect(fake.calls.some(isInvite)).toBe(false);
  });

  it("an address Monday refuses is listed with its reason, and the run exits 1", async () => {
    answer = account([], { refuse: { "blocked@example.com": "Email domain is not allowed" } });
    const { code, stdout } = await runCli(["users", "invite", "ok@example.com", "blocked@example.com", "--yes"], { env });
    expect(code).toBe(1);
    const out = JSON.parse(stdout);
    expect(out).toMatchObject({ ok: false, changed: true, counts: { total: 2, succeeded: 1, failed: 1 } });
    expect(out.results).toContainEqual({ email: "blocked@example.com", outcome: "refused", message: "Email domain is not allowed" });
  });

  it("a person Monday says it invited but does not list is not reported as invited", async () => {
    answer = account([], {
      inviteReply: { invite_users: { invited_users: [{ id: "9", name: "x", email: "ghost@example.com" }], errors: [] } },
    });
    const { code, stdout } = await runCli(["users", "invite", "ghost@example.com", "--yes"], { env });
    expect(code).toBe(1);
    expect(JSON.parse(stdout)).toMatchObject({ ok: false, changed: false, results: [{ outcome: "not_confirmed" }] });
  });

  it("a token without users:write gets the scope message, not the generic hint", async () => {
    const base = account([]);
    answer = (call) => (isInvite(call) ? MISSING_SCOPE : base(call));
    const { code, stdout, stderr } = await runCli(["users", "invite", "new@example.com", "--yes"], { env });
    expect(code).toBe(1);
    expect(stdout).toBe("");
    const err = JSON.parse(stderr);
    expect(err.message).toContain("`users:write`");
    expect(err.hint).toContain("monday login --oauth --force");
    expect(err.hint).toContain("MONDAY_API_KEY");
  });

  it("prints a readable list with --pretty", async () => {
    answer = account([{ id: "5", name: "Ann", email: "ann@example.com", kind: "member", status: "ACTIVE" }]);
    const { code, stdout } = await runCli(
      ["--pretty", "users", "invite", "ann@example.com", "new@example.com", "--yes"],
      { env }
    );
    expect(code).toBe(0);
    expect(stdout).toContain("Invited 1 person as Member to work management.");
    expect(stdout).toContain("already in the account, not sent: ann@example.com (5, active, member)");
    expect(stdout).toContain("invited: new@example.com");
    expect(stdout).toContain("resend it from Admin");
  });
});
