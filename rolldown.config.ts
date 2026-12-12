import { existsSync, readdirSync, readFileSync } from "node:fs";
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
    // `main.ts`, when a package has one, is its `./main` subpath.
    input: Object.fromEntries(
      ["index", "main"]
        .filter((entry) => existsSync(`${root}/src/${entry}.ts`))
        .map((entry) => [entry, `${root}/src/${entry}.ts`]),
    ),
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
