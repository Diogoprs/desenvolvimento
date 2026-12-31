import { Suspense } from "react";
import { criarClienteServidor } from "@/lib/supabase/server";
import AdminNav from "./nav";

// A checagem de admin fica em cada página e action (exigirAdmin); aqui só a navegação.
// O número de cadastros esperando aprovação vem do banco (que confere admin); se falhar, o item fica sem número.
async function NavComPendentes() {
  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("admin_contagem_aprovacoes");
  return <AdminNav pendentes={error || typeof data !== "number" ? null : data} />;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={<AdminNav pendentes={null} />}>
        <NavComPendentes />
      </Suspense>
      {children}
    </>
  );
}
