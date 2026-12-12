import { runMain } from "@elysian/di/main";
import { createApp } from "./bootstrap/app";
import { createRegistry } from "./bootstrap/container";
import { loadConfig } from "./shared/infrastructure/config";

const config = loadConfig(process.env);

await runMain(createRegistry(config), (c) => {
  const app = createApp(c);
  // Bun's default body limit is 128 MB; no request here needs more than a few KB.
  app.listen({ port: config.port, maxRequestBodySize: 64 * 1024 });
  console.log(`listening on :${app.server?.port}`);
  return () => app.stop();
});
