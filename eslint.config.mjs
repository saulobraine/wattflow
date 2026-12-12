import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FlatCompat } from "@eslint/eslintrc";
import { defineConfig, globalIgnores } from "eslint/config";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// eslint-config-next 15.5 exporta configs no formato legado (extends);
// FlatCompat é a ponte oficial para flat config nessa versão.
const compat = new FlatCompat({ baseDirectory: __dirname });

export default defineConfig([
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "test-results/**",
    "playwright-report/**",
    "android/**",
    "public/sw.js",
    // Gerado pelo Next a cada build (cabeçalho "do not edit"): triple-slash é dele.
    "next-env.d.ts",
    // Rascunhos temporários já ignorados pelo git (.gitignore), não são fonte.
    "qa03r-tmp.cjs",
    "qa03shot-tmp.cjs",
  ]),
  {
    // Suíte de testes (640 testes): casts `as any` em fakes/mocks de Prisma e
    // clientes são o padrão atual (113 ocorrências em 23 arquivos na medição
    // inicial). Rebaixado para warn SOMENTE em testes/e2e, com burn-down
    // registrado no log da fase4c; produção segue em error.
    files: ["**/*.test.{ts,tsx}", "e2e/**"],
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  {
    // Daemons CommonJS em scripts/ usam require() legitimamente (Node CJS).
    files: ["scripts/**"],
    rules: {
      "@typescript-eslint/no-require-imports": "off",
    },
  },
]);
