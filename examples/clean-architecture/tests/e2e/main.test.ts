import { expect, test } from "bun:test";

const spawnMain = (flags: string[] = [], port = "0") =>
  Bun.spawn(["bun", ...flags, "src/main.ts"], {
    cwd: `${import.meta.dir}/../..`,
    env: { ...process.env, PORT: port, DATABASE_URL: ":memory:" },
    stdout: "pipe",
    stderr: "pipe",
  });

async function readUntil(
  stream: ReadableStream<Uint8Array>,
  pattern: RegExp,
): Promise<string> {
  const reader = stream.getReader();
  let out = "";
  while (!pattern.test(out)) {
    const { value, done } = await reader.read();
    if (done) throw new Error(`exited early: ${out}`);
    out += new TextDecoder().decode(value);
  }
  reader.releaseLock();
  return out;
}

// Runs the real entry point: init before listen, the logged port, the body limit and SIGTERM.
test("main serves, caps bodies and exits cleanly on SIGTERM", async () => {
  const server = spawnMain();
  try {
    const out = await readUntil(server.stdout, /listening on :\d+/);
    const port = Number(/listening on :(\d+)/.exec(out)![1]);
    expect(port).toBeGreaterThan(0);
    const base = `http://localhost:${port}`;
    const json = { "content-type": "application/json" };
    const registered = await fetch(`${base}/auth/register`, {
      method: "POST",
      headers: json,
      body: JSON.stringify({
        email: "m@example.com",
        password: "correct horse",
      }),
    });
    expect(registered.status).toBe(201);
    const huge = await fetch(`${base}/auth/login`, {
      method: "POST",
      headers: json,
      body: "a".repeat(70 * 1024),
    });
    expect(huge.status).toBe(413);
    server.kill("SIGTERM");
    expect(await server.exited).toBe(0);
  } finally {
    server.kill("SIGKILL");
  }
});

test("an init that fails while stopping is logged and exits 1", async () => {
  const server = spawnMain(["--preload", "./tests/e2e/failing-init.ts"]);
  try {
    await readUntil(server.stdout, /init started/);
    server.kill("SIGTERM");
    expect(await server.exited).toBe(1);
    expect(await new Response(server.stderr).text()).toContain(
      "migration failed",
    );
  } finally {
    server.kill("SIGKILL");
  }
});

test("a second signal while stopping forces exit 1", async () => {
  const server = spawnMain(["--preload", "./tests/e2e/hung-init.ts"]);
  try {
    await readUntil(server.stdout, /init started/);
    server.kill("SIGTERM");
    await readUntil(server.stdout, /got SIGTERM/); // the first stop has started
    server.kill("SIGTERM");
    expect(await server.exited).toBe(1);
  } finally {
    server.kill("SIGKILL");
  }
});

test("SIGTERM during init disposes and never starts listening", async () => {
  const server = spawnMain(["--preload", "./tests/e2e/slow-init.ts"]);
  try {
    await readUntil(server.stdout, /init started/);
    server.kill("SIGTERM");
    let rest = "";
    for await (const chunk of server.stdout)
      rest += new TextDecoder().decode(chunk);
    expect(await server.exited).toBe(0);
    expect(rest).not.toContain("listening");
  } finally {
    server.kill("SIGKILL");
  }
});

test("an init that honors the abort signal stops silently with exit 0", async () => {
  const server = spawnMain(["--preload", "./tests/e2e/honoring-init.ts"]);
  try {
    await readUntil(server.stdout, /init started/);
    server.kill("SIGTERM");
    let rest = "";
    for await (const chunk of server.stdout)
      rest += new TextDecoder().decode(chunk);
    expect(await server.exited).toBe(0);
    expect(await new Response(server.stderr).text()).toBe("");
    expect(rest).not.toContain("listening");
  } finally {
    server.kill("SIGKILL");
  }
});

test("a port already in use is logged and exits 1", async () => {
  const taken = Bun.serve({ port: 0, fetch: () => new Response() });
  const server = spawnMain([], String(taken.port));
  try {
    expect(await server.exited).toBe(1);
    expect(await new Response(server.stderr).text()).toMatch(/in use/i);
  } finally {
    server.kill("SIGKILL");
    await taken.stop(true);
  }
});
