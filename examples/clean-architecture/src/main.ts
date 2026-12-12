import { createApp } from "./bootstrap/app";
import { createRegistry } from "./bootstrap/container";
import { loadConfig } from "./shared/infrastructure/config";

const config = loadConfig(process.env);

const stop = new AbortController();
const signals = ["SIGTERM", "SIGINT"];
const onSignal = () => {
  // Both handlers go: a second signal of either kind gets the OS default and ends the process.
  for (const name of signals) process.off(name, onSignal);
  stop.abort();
};
for (const name of signals) process.on(name, onSignal);

// The server is the last key: dispose runs newest first, so it stops before the database closes.
await using app = await createRegistry(config)
  .factory("server", (c, { defer }) => {
    // Bun's default body limit is 128 MB; no request here needs more than a few KB.
    const http = createApp(c).listen({
      port: config.port,
      maxRequestBodySize: 64 * 1024,
    });
    defer(() => http.stop());
    return { port: http.server?.port };
  })
  .start({ signal: stop.signal });

console.log(`listening on :${app.server.port}`);
if (!stop.signal.aborted)
  await new Promise((resolve) =>
    stop.signal.addEventListener("abort", resolve, { once: true }),
  );
