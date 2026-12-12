import { readdirSync, readFileSync } from "node:fs";
import type { RolldownOptions } from "rolldown";
import { dts } from "rolldown-plugin-dts";

function externals(root: string): RegExp[] {
  const pkg = JSON.parse(readFileSync(`${root}/package.json`, "utf8"));
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies });
  return [
    /^node:/,
    /^bun(:|$)/,
    ...deps.map((dep) => new RegExp(`^${dep}(/|$)`)),
  ];
}

const config: RolldownOptions[] = readdirSync("packages").map((name) => {
  const root = `packages/${name}`;
  return {
    input: { index: `${root}/src/index.ts` },
    platform: "node",
    external: externals(root),
    plugins: [
      dts({
        cwd: root,
        generator: "oxc",
        compilerOptions: { stripInternal: true },
      }),
    ],
    // Unhashed chunk names keep dist paths stable across builds.
    output: {
      dir: `${root}/dist`,
      format: "es",
      cleanDir: true,
      chunkFileNames: "[name].js",
    },
  };
});

export default config;
