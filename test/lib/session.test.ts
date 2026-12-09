/** The credentials file, the resolution order and the refresh of ADR 0009. */
import { chmodSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_MANAGEMENT_CLIENT_ID,
  DEFAULT_MANAGEMENT_DASHBOARD_URL,
  DEFAULT_MANAGEMENT_URL,
} from "../../src/lib/config.js";
import type { MeiliCliError } from "../../src/lib/errors.js";
import {
  credentialsFilePath,
  readCredentialsFile,
  refreshSession,
  removeCredentialsFile,
  resolveManagementCredentials,
  resolveOauthClient,
  writeCredentialsFile,
} from "../../src/lib/session.js";
import { startAuthorizationServer } from "../helpers/oauth-server.js";
import { makeSession, sessionHome, storeSession } from "../helpers/session.js";

/** A read that must not warn: an unexpected warning fails the test. */
const noWarning = (warning: MeiliCliError): never => {
  throw warning;
};

const URL = "https://mgmt.test";

describe("the credentials file", () => {
  it("sits next to the config file, so MEILI_CONFIG moves both", () => {
    expect(credentialsFilePath({ MEILI_CONFIG: "/tmp/agent/config.json" })).toBe(
      "/tmp/agent/credentials.json",
    );
  });

  it("is written owner-only and read back as it was written", () => {
    const env = sessionHome();
    const path = credentialsFilePath(env);
    const written = makeSession(URL);
    writeCredentialsFile(path, written);

    expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readCredentialsFile(path, noWarning)).toEqual(written);
  });

  it("is undefined when nobody logged in, and warns when others can read it", () => {
    const env = sessionHome();
    const path = credentialsFilePath(env);
    expect(readCredentialsFile(path, noWarning)).toBeUndefined();

    writeCredentialsFile(path, makeSession(URL));
    chmodSync(path, 0o644);
    const warnings: MeiliCliError[] = [];
    expect(readCredentialsFile(path, (warning) => warnings.push(warning))).toBeDefined();
    expect(warnings[0]?.code).toBe("cli_config");
    expect(warnings[0]?.message).toContain("readable by others");
  });

  it("refuses a file that is not a session, and says how to write it again", () => {
    const env = sessionHome();
    const path = storeSession(env, URL);
    writeCredentialsFile(path, { accessToken: "lonely" } as never);
    try {
      readCredentialsFile(path, noWarning);
      expect.unreachable();
    } catch (error) {
      expect((error as MeiliCliError).code).toBe("cli_config");
      expect((error as MeiliCliError).hint).toContain("meili auth login");
    }
  });

  it("is removed by the logout path, twice without failing", () => {
    const env = sessionHome();
    const path = storeSession(env, URL);
    removeCredentialsFile(path);
    removeCredentialsFile(path);
    expect(existsSync(path)).toBe(false);
  });
});

describe("resolveOauthClient", () => {
  const client = { MEILI_MANAGEMENT_CLIENT_ID: "uid" };
  const cloud = (managementUrl: string, dashboardUrl = managementUrl) => ({
    MEILI_MANAGEMENT_URL: managementUrl,
    MEILI_MANAGEMENT_DASHBOARD_URL: dashboardUrl,
  });

  it("logs in to Meilisearch Cloud, with the application of this CLI, when given nothing", () => {
    expect(resolveOauthClient({})).toEqual({
      clientId: DEFAULT_MANAGEMENT_CLIENT_ID,
      managementUrl: DEFAULT_MANAGEMENT_URL,
      dashboardUrl: DEFAULT_MANAGEMENT_DASHBOARD_URL,
    });
  });

  it("still takes it when Meilisearch Cloud is the one named, URLs and all", () => {
    expect(
      resolveOauthClient(cloud(DEFAULT_MANAGEMENT_URL, DEFAULT_MANAGEMENT_DASHBOARD_URL)),
    ).toMatchObject({ clientId: DEFAULT_MANAGEMENT_CLIENT_ID });
  });

  it("takes the application of this CLI on another Cloud too: every Cloud registers it", () => {
    expect(
      resolveOauthClient(cloud("https://api.example.com", "https://cloud.example.com")),
    ).toMatchObject({ clientId: DEFAULT_MANAGEMENT_CLIENT_ID });
  });

  it("takes a loopback address in plain HTTP, including IPv6", () => {
    for (const url of ["http://localhost:3000", "http://127.0.0.1:8888", "http://[::1]:8888"]) {
      expect(resolveOauthClient({ ...client, ...cloud(url) })).toMatchObject({
        clientId: "uid",
        managementUrl: url,
      });
    }
  });

  it("refuses plain HTTP anywhere else, which would send the token in the clear", () => {
    expect(() =>
      resolveOauthClient({ ...client, ...cloud("http://api.example.com") }),
    ).toThrowError(/HTTPS/);
  });

  it("refuses one URL without the other: a Cloud is named by both", () => {
    expect(() =>
      resolveOauthClient({ ...client, MEILI_MANAGEMENT_URL: "https://api.example.com" }),
    ).toThrowError(/together/);
  });
});

describe("resolveManagementCredentials", () => {
  const empty = { MEILI_CONFIG: join("/nowhere", "config.json") };

  it("reads the token and the URL, with the production URL by default", async () => {
    await expect(
      resolveManagementCredentials({ ...empty, MEILI_MANAGEMENT_TOKEN: "envToken" }, noWarning),
    ).resolves.toEqual({ token: "envToken", url: DEFAULT_MANAGEMENT_URL });
    await expect(
      resolveManagementCredentials(
        { ...empty, MEILI_MANAGEMENT_TOKEN: "envToken", MEILI_MANAGEMENT_URL: URL },
        noWarning,
      ),
    ).resolves.toEqual({ token: "envToken", url: URL });
  });

  it("refuses plain HTTP for a token, unless the host is a loopback address", async () => {
    const token = { ...empty, MEILI_MANAGEMENT_TOKEN: "envToken" };
    await expect(
      resolveManagementCredentials(
        { ...token, MEILI_MANAGEMENT_URL: "http://api.example.com" },
        noWarning,
      ),
    ).rejects.toMatchObject({
      code: "cli_usage",
      message: expect.stringContaining("MEILI_MANAGEMENT_URL"),
    });
    await expect(
      resolveManagementCredentials(
        { ...token, MEILI_MANAGEMENT_URL: "http://localhost:3000" },
        noWarning,
      ),
    ).resolves.toEqual({ token: "envToken", url: "http://localhost:3000" });
  });

  it("fails before any network call with cli_auth_missing and exit 3", async () => {
    await expect(resolveManagementCredentials(empty, noWarning)).rejects.toMatchObject({
      code: "cli_auth_missing",
      exitCode: 3,
      hint: expect.stringContaining("meili auth login"),
    });
  });

  it("falls back to the session of `auth login`, and the environment wins over it", async () => {
    const env = sessionHome();
    storeSession(env, URL, { accessToken: "fromFile" });

    await expect(resolveManagementCredentials(env, noWarning)).resolves.toEqual({
      token: "fromFile",
      url: URL,
    });
    await expect(
      resolveManagementCredentials({ ...env, MEILI_MANAGEMENT_TOKEN: "envToken" }, noWarning),
    ).resolves.toEqual({ token: "envToken", url: DEFAULT_MANAGEMENT_URL });
  });

  it("refuses to send a session to a Cloud that did not issue it", async () => {
    const env = sessionHome();
    storeSession(env, URL);
    await expect(
      resolveManagementCredentials(
        { ...env, MEILI_MANAGEMENT_URL: "https://other.test" },
        noWarning,
      ),
    ).rejects.toMatchObject({ code: "cli_config", exitCode: 2 });
  });

  it("refreshes an expired session and writes the new pair back", async () => {
    const server = await startAuthorizationServer();
    const env = sessionHome();
    const path = storeSession(env, server.url, {
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    server.accept("refresh-token-seed");
    try {
      const { token } = await resolveManagementCredentials(env, noWarning);
      expect(token).not.toBe("access-token-seed");
      expect(readCredentialsFile(path, noWarning)).toMatchObject({ accessToken: token });
    } finally {
      await server.close();
    }
  });

  it("takes the pair another command wrote when its own refresh token is already spent", async () => {
    const server = await startAuthorizationServer();
    const env = sessionHome();
    // The other command refreshed first: the file holds its new pair, and the server
    // refuses the refresh token this command read before.
    const path = storeSession(env, server.url, {
      accessToken: "access-token-other",
      refreshToken: "refresh-token-other",
    });
    const stale = makeSession(server.url, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    try {
      await expect(refreshSession(path, stale)).resolves.toMatchObject({
        accessToken: "access-token-other",
      });
    } finally {
      await server.close();
    }
  });

  it("does not take a session of another Cloud that the file holds after a refused refresh", async () => {
    const server = await startAuthorizationServer();
    const env = sessionHome();
    // Someone logged in to another Cloud meanwhile: the command must not switch to it.
    const path = storeSession(env, "https://other.test", { refreshToken: "refresh-token-other" });
    const stale = makeSession(server.url, { expiresAt: new Date(Date.now() - 1000).toISOString() });
    try {
      await expect(refreshSession(path, stale)).rejects.toMatchObject({ code: "cli_auth_failed" });
    } finally {
      await server.close();
    }
  });

  it("refuses an expired session that carries no refresh token", async () => {
    const env = sessionHome();
    storeSession(env, URL, {
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      refreshToken: undefined,
    });
    await expect(resolveManagementCredentials(env, noWarning)).rejects.toMatchObject({
      code: "cli_auth_failed",
      exitCode: 3,
      hint: expect.stringContaining("meili auth login"),
    });
  });
});
