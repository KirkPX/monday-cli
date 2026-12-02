// `monday login --oauth` asks for the app's client ID when none is saved, so someone
// whose account lets only admins create tokens can sign in with one command.

import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeMonday } from "./fake-monday.js";

const prompts = vi.hoisted(() => ({ line: vi.fn(), secret: vi.fn() }));
const oauth = vi.hoisted(() => ({ clientIds: [] as string[], token: "good-token", refuse: false }));

vi.mock("../src/login/prompt.js", () => ({ promptLine: prompts.line, promptSecret: prompts.secret }));
vi.mock("../src/login/oauth.js", () => ({
  // Stands in for the browser round trip: Monday hands back a token.
  runOAuthLogin: async (opts: { clientId: string; accept: (token: string) => Promise<unknown> }) => {
    oauth.clientIds.push(opts.clientId);
    if (oauth.refuse) {
      // What the code exchange throws when Monday answers "invalid_request".
      const { LoginError } = await import("../src/errors.js");
      throw new LoginError("Monday refused the sign-in: invalid_request.", "Check the app's client ID and client secret.");
    }
    return opts.accept(oauth.token);
  },
}));

const { loginCommand } = await import("../src/cli/commands/login.js");
const { resetCredentialStore } = await import("../src/auth.js");

let home: string;
let fake: Awaited<ReturnType<typeof fakeMonday>>;
let configFile: string;
const wasTTY = process.stdin.isTTY;

beforeEach(async () => {
  home = mkdtempSync(path.join(tmpdir(), "monday home "));
  fake = await fakeMonday();
  configFile = path.join(home, "config.json");
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("MONDAY_BASE_URL", fake.url);
  vi.stubEnv("MONDAY_CLI_CREDENTIAL_STORE", "file");
  vi.stubEnv("MONDAY_CLI_CREDENTIALS_FILE", path.join(home, "credentials.json"));
  vi.stubEnv("MONDAY_CLI_CONFIG_FILE", configFile);
  vi.stubEnv("MONDAY_CLIENT_SECRET", "app-secret");
  vi.stubEnv("MONDAY_API_KEY", "");
  vi.stubEnv("MONDAY_CLIENT_ID", "");
  resetCredentialStore();
  oauth.clientIds = [];
  oauth.token = "good-token";
  oauth.refuse = false;
  prompts.line.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  Object.defineProperty(process.stdin, "isTTY", { value: wasTTY, configurable: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetCredentialStore();
  await fake.close();
  rmSync(home, { recursive: true, force: true });
});

function atTerminal(): void {
  Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
}

describe("login --oauth with no saved client ID", () => {
  it("asks for it at a terminal, signs in, and saves it", async () => {
    atTerminal();
    prompts.line.mockResolvedValue("client-from-admin");
    await loginCommand({ oauth: true, json: true });
    expect(prompts.line).toHaveBeenCalledOnce();
    expect(oauth.clientIds).toEqual(["client-from-admin"]);
    expect(JSON.parse(readFileSync(configFile, "utf-8"))).toMatchObject({ oauthClientId: "client-from-admin" });
  });

  it("keeps nothing when Monday refuses the sign-in", async () => {
    atTerminal();
    prompts.line.mockResolvedValue("typo-id");
    oauth.token = "bad-token";
    await expect(loginCommand({ oauth: true, json: true })).rejects.toThrow("Monday refused");
    expect(existsSync(configFile) && readFileSync(configFile, "utf-8").includes("typo-id")).toBe(false);
  });

  it("does not ask when one is saved", async () => {
    atTerminal();
    writeFileSync(configFile, JSON.stringify({ oauthClientId: "saved-id" }));
    await loginCommand({ oauth: true, json: true });
    expect(prompts.line).not.toHaveBeenCalled();
    expect(oauth.clientIds).toEqual(["saved-id"]);
  });

  it("does not ask in a pipe, and says who to ask", async () => {
    Object.defineProperty(process.stdin, "isTTY", { value: false, configurable: true });
    const error = (await loginCommand({ oauth: true, json: true }).then(
      () => ({ message: "", hint: "" }),
      (e: unknown) => e as { message: string; hint: string }
    ));
    expect(prompts.line).not.toHaveBeenCalled();
    expect(error.message).toBe("No Monday app is set up for this sign-in.");
    expect(error.hint).toContain("client ID");
  });
});

async function refusal(): Promise<{ message: string; hint: string }> {
  return await loginCommand({ oauth: true, json: true }).then(
    () => ({ message: "", hint: "" }),
    (e: unknown) => e as { message: string; hint: string }
  );
}

describe("login --oauth when Monday refuses the sign-in", () => {
  it("names the saved client ID and how to change it", async () => {
    atTerminal();
    writeFileSync(configFile, JSON.stringify({ oauthClientId: "wrong-saved-id" }));
    oauth.refuse = true;
    const error = await refusal();
    expect(error.message).toBe("Monday refused the sign-in: invalid_request.");
    expect(error.hint).toContain("wrong-saved-id (saved in your settings)");
    expect(error.hint).toContain("monday config set oauthClientId");
    expect(error.hint).toContain("monday logout");
  });

  it("says a typed client ID was not saved", async () => {
    atTerminal();
    prompts.line.mockResolvedValue("typed-id");
    oauth.refuse = true;
    const error = await refusal();
    expect(error.hint).toContain("typed-id (the one you typed)");
    expect(error.hint).toContain("Nothing was saved");
    expect(existsSync(configFile) && readFileSync(configFile, "utf-8").includes("typed-id")).toBe(false);
  });

  it("points at MONDAY_CLIENT_ID when the ID comes from there", async () => {
    vi.stubEnv("MONDAY_CLIENT_ID", "env-id");
    oauth.refuse = true;
    const error = await refusal();
    expect(error.hint).toContain("env-id (from MONDAY_CLIENT_ID)");
    expect(error.hint).not.toContain("monday config set");
  });
});

describe("login --oauth with a saved client ID", () => {
  it("says which ID it uses before it opens the browser", async () => {
    atTerminal();
    writeFileSync(configFile, JSON.stringify({ oauthClientId: "saved-id" }));
    await loginCommand({ oauth: true, json: true });
    const said = vi.mocked(console.error).mock.calls.flat().join("\n");
    expect(said).toContain("Using the Monday app client ID saved-id (saved in your settings)");
  });
});
