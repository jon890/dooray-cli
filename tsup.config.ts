import { defineConfig } from "tsup";
import { readFileSync } from "node:fs";

// 빌드 옵션은 이 파일이 갖는다. package.json 의 build 스크립트 문자열에 옵션을 붙이지 않는다.
// CLI 버전은 package.json 하나를 원천으로 삼아 define 으로 심고 src/version.ts 가 읽는다.
const packageJson: unknown = JSON.parse(readFileSync("package.json", "utf8"));

if (
  packageJson == null ||
  typeof packageJson !== "object" ||
  !("version" in packageJson) ||
  typeof packageJson.version !== "string"
) {
  throw new Error("package.json version must be a string");
}

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["cjs"],
  target: "node20",
  clean: true,
  noExternal: [],
  external: ["imapflow", "mailparser", "nodemailer"],
  define: {
    __DOORAY_CLI_VERSION__: JSON.stringify(packageJson.version),
  },
  banner: {
    js: "#!/usr/bin/env node",
  },
});
