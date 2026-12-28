import { ProductForm } from "@/features/admin/components/product-form";
import { getComboProductOptions } from "@/features/products/queries";
import { requireAdminSection } from "@/lib/auth/admin";

export default async function AdminNewProductPage() {
  await requireAdminSection("products");
  return <ProductForm mode="create" comboProductOptions={await getComboProductOptions()} />;
}
