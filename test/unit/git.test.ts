import { describe, it, expect, vi } from "vitest";
import { EventEmitter } from "node:events";

import { runGit, validateRemoteUrl, redact } from "../../src/git/git";
import { GitError } from "../../src/core/types";

/**
 * These tests run against the real local Git binary where possible (no network).
 * Timeout, missing-binary and env-var cases are simulated by mocking
 * node:child_process so the tests stay deterministic on any machine.
 */

interface FakeProc extends EventEmitter {
  stdout: EventEmitter;
  stderr: EventEmitter;
  kill(): boolean;
}

type SpawnCallArgs = [string, string[], { cwd?: string | null; env: Record<string, string | undefined> }];

function fakeProc(kill: () => boolean = () => true): FakeProc {
  const proc = new EventEmitter() as FakeProc;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.kill = kill;
  return proc;
}

describe("runGit", () => {
  it("runs `git --version` and returns code 0 with version info on stdout", async () => {
    const result = await runGit(["--version"], {});
    expect(result.code).toBe(0);
    expect(result.stdout).toMatch(/git version \d/);
  });

  it("returns a non-zero exit code instead of throwing", async () => {
    const result = await runGit(
      ["rev-parse", "--verify", "definitely-not-a-ref-xyz"]
    , {});
    expect(result.code).toBeGreaterThan(0);
    expect(result.stderr.length).toBeGreaterThan(0);
  });

  it("throws GitError with kind 'timeout' and the hint message when the process never finishes", async () => {
    vi.resetModules();
    const killSpy = vi.fn(() => true);
    const proc = fakeProc(killSpy); // never emits "close"
    const spawnMock = vi.fn(() => proc);
    vi.doMock("node:child_process", () => ({ spawn: spawnMock }));
    const { runGit: mockedRunGit } = await import("../../src/git/git");
    // Re-import GitError: vi.resetModules() means git.ts's own import of
    // core/types is a fresh module instance, so the top-level GitError is not
    // the same class the runner throws.
    const { GitError: MockedGitError } = await import("../../src/core/types");
    await expect(mockedRunGit(["fetch", "origin"], { timeoutMs: 200 })).rejects.toMatchObject({
      name: "GitError",
      kind: "timeout",
    });
    // Hard rule 7: the hint is fixed text; no stderr/process content is leaked.
    try {
      await mockedRunGit(["fetch", "origin"], { timeoutMs: 200 });
      throw new Error("expected a timeout");
    } catch (err) {
      expect(err).toBeInstanceOf(MockedGitError);
      expect((err as GitError).message).toMatch(/waited for input/i);
      expect((err as GitError).message).toMatch(/SSH agent/);
      expect(killSpy).toHaveBeenCalled();
    }
    vi.doUnmock("node:child_process");
  });

  it("sets safe env vars: GIT_TERMINAL_PROMPT=0, LC_ALL=C, GIT_OPTIONAL_LOCKS=0", async () => {
    vi.resetModules();
    const proc = fakeProc();
    process.nextTick(() => proc.emit("close", 0, null));
    let call: SpawnCallArgs | undefined;
    const spawnMock = vi.fn((...args: SpawnCallArgs): FakeProc => {
      call = args;
      return proc;
    });
    vi.doMock("node:child_process", () => ({ spawn: spawnMock }));
    const { runGit: mockedRunGit } = await import("../../src/git/git");
    await mockedRunGit(["--version"], {});
    expect(spawnMock).toHaveBeenCalledTimes(1);
    expect(call).toBeDefined();
    const [bin, args, options] = call!;
    expect(bin).toBe("git");
    expect(args).toEqual(["--version"]);
    expect(options.cwd).toBeUndefined();
    expect(options.env.GIT_TERMINAL_PROMPT).toBe("0");
    expect(options.env.LC_ALL).toBe("C");
    expect(options.env.GIT_OPTIONAL_LOCKS).toBe("0");
    vi.doUnmock("node:child_process");
  });

  it("throws GitError with kind 'not-installed' when the git binary is missing", async () => {
    vi.resetModules();
    const spawnMock = vi.fn(() => {
      throw new Error("spawn git ENOENT");
    });
    vi.doMock("node:child_process", () => ({ spawn: spawnMock }));
    const { runGit: mockedRunGit } = await import("../../src/git/git");
    await expect(mockedRunGit(["--version"], {})).rejects.toMatchObject({
      name: "GitError",
      kind: "not-installed",
    });
    // Hard rule 7: the raw spawn error (paths/ENOENT details) must not leak.
    await expect(mockedRunGit(["--version"], {})).rejects.toMatchObject({
      message: /not-installed/,
    });
    vi.doUnmock("node:child_process");
  });
});

describe("validateRemoteUrl", () => {
  it("rejects an argument that starts with '-' (option injection, e.g. -oProxyCommand=x)", () => {
    expect(() => validateRemoteUrl("-oProxyCommand=x")).toThrow();
    expect(() => validateRemoteUrl("--help")).toThrow();
  });

  it("rejects embedded user:password@ credentials", () => {
    expect(() => validateRemoteUrl("https://user:pass@host/r.git")).toThrow();
  });

  it("rejects an empty string", () => {
    expect(() => validateRemoteUrl("")).toThrow();
  });

  it("rejects a URL containing whitespace", () => {
    expect(() => validateRemoteUrl("git@host:a b.git")).toThrow();
    expect(() => validateRemoteUrl("https://host/r.git extra")).toThrow();
  });

  it("accepts scp-style git@host:path", () => {
    expect(validateRemoteUrl("git@host:a/b.git")).toBe("git@host:a/b.git");
  });

  it("accepts ssh:// and https:// URLs without credentials", () => {
    expect(validateRemoteUrl("ssh://git@host:2222/a/b.git")).toBe(
      "ssh://git@host:2222/a/b.git"
    );
    expect(validateRemoteUrl("https://host/r.git")).toBe("https://host/r.git");
  });

  it("accepts absolute local paths and file:// URLs", () => {
    expect(validateRemoteUrl("/tmp/remote.git")).toBe("/tmp/remote.git");
    expect(validateRemoteUrl("C:/repos/remote.git")).toBe("C:/repos/remote.git");
    expect(validateRemoteUrl("file:///tmp/remote.git")).toBe("file:///tmp/remote.git");
  });
});

describe("redact", () => {
  it("replaces https/ssh URLs with <url>", () => {
    expect(redact("push to https://host/r.git done")).toBe(
      "push to <url> done"
    );
    expect(redact("clone ssh://git@host:22/a.git")).toBe("clone <url>");
  });

  it("scrubs embedded user:password@ credentials", () => {
    expect(redact("url=https://user:pass@host/r.git end")).toBe(
      "url=<url> end"
    );
    // Credentials on a host without a recognized scheme are scrubbed too.
    expect(redact("connecting to user:pass@host/x.git now")).toBe(
      "connecting to <url> now"
    );
  });

  it("replaces file:// URLs and absolute local paths", () => {
    expect(redact("remote is file:///tmp/remote.git here")).toBe(
      "remote is <url> here"
    );
    expect(redact("at /tmp/remote.git end")).toBe("at <url> end");
  });

  it("leaves credential-free text untouched", () => {
    expect(redact("AGENTS.md updated, 3 files, no problems")).toBe(
      "AGENTS.md updated, 3 files, no problems"
    );
  });
});
