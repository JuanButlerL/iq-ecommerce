import { redirect } from "next/navigation";

// La "Página v2" pasó a ser Admin > Mayorista > Página con el switch del 20/12/2026.
export default function AdminWholesaleV2PageRedirect() {
  redirect("/admin/mayoristas/pagina");
}
