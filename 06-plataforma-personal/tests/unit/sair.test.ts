import { describe, expect, it, vi } from "vitest";

const chamadas: unknown[] = [];

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined, revalidateTag: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/legal/registrar-acesso", () => ({ registrarAcesso: async () => undefined }));
vi.mock("@/lib/supabase/admin", () => ({ criarClienteAdmin: () => ({}) }));
vi.mock("@/lib/supabase/server", () => ({
  criarClienteServidor: async () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "u-1" } } }),
      signOut: async (opc?: unknown) => {
        chamadas.push(opc);
        return { error: null };
      },
    },
  }),
}));

describe("Sair da conta", () => {
  it("encerra só a sessão deste aparelho (scope local) e volta para a tela de entrar", async () => {
    const { sair } = await import("@/app/painel/conta/actions");
    await expect(sair()).rejects.toThrow("REDIRECT:/entrar");
    expect(chamadas).toEqual([{ scope: "local" }]);
  });
});
