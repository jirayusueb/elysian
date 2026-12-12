export interface AppConfig {
  readonly databaseUrl: string;
  readonly port: number;
}

export const loadConfig = (
  env: Record<string, string | undefined>,
): AppConfig => {
  const databaseUrl = env["DATABASE_URL"] ?? ":memory:";
  if (databaseUrl === "") throw new Error("DATABASE_URL must not be empty");
  const raw = env["PORT"] ?? "3000";
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port > 65535)
    throw new Error(`PORT must be an integer from 0 to 65535, got "${raw}"`);
  return { databaseUrl, port };
};
