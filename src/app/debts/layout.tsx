import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dívidas – LootFinance",
  description:
    "Gerencie suas dívidas sem vínculo com datas, acompanhe o total ativo, o total quitado e abata seu passivo.",
};

export default function DebtsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
