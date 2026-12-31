import { ImageResponse } from "next/og";
import { carregarPerfilPublico } from "@/lib/publico/carregar";
import { fotoPerfilSegura } from "@/lib/publico/links";

export const alt = "Perfil do personal trainer";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Imagem({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const p = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug.toLowerCase())
    ? await carregarPerfilPublico(slug.toLowerCase())
    : null;
  const foto = fotoPerfilSegura(p?.foto_url);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", gap: 48, padding: 72, background: "#18181b", color: "#fff" }}>
        {foto ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={foto} alt="" width={280} height={280} style={{ borderRadius: 140, objectFit: "cover" }} />
        ) : (
          <div style={{ width: 280, height: 280, borderRadius: 140, background: "#3f3f46", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 120 }}>
            {(p?.nome ?? "T").charAt(0).toUpperCase()}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ fontSize: 64, fontWeight: 700 }}>{p?.nome ?? "Treinador e Treinados"}</div>
          {p?.cidade && <div style={{ fontSize: 36, color: "#d4d4d8" }}>{`Personal trainer em ${p.cidade}`}</div>}
        </div>
      </div>
    ),
    size,
  );
}
