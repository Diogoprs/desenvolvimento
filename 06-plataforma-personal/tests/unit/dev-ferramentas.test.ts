import { afterEach, describe, expect, it, vi } from "vitest";
import { ferramentasDevLigadas } from "@/lib/dev-ferramentas";

afterEach(() => vi.unstubAllEnvs());

describe("ferramentasDevLigadas", () => {
  it("liga com DEV_FERRAMENTAS=1 fora de produção", () => {
    vi.stubEnv("DEV_FERRAMENTAS", "1");
    vi.stubEnv("NODE_ENV", "development");
    expect(ferramentasDevLigadas()).toBe(true);
  });
  it("desliga sem a variável ou com 0", () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("DEV_FERRAMENTAS", "0");
    expect(ferramentasDevLigadas()).toBe(false);
    vi.stubEnv("DEV_FERRAMENTAS", "");
    expect(ferramentasDevLigadas()).toBe(false);
  });
  it("desliga em produção mesmo com DEV_FERRAMENTAS=1", () => {
    vi.stubEnv("DEV_FERRAMENTAS", "1");
    vi.stubEnv("NODE_ENV", "production");
    expect(ferramentasDevLigadas()).toBe(false);
  });
});
