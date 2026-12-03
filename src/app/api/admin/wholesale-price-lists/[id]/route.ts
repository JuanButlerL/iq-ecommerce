import { deleteWholesalePriceList, updateWholesalePriceList } from "@/features/wholesale/price-lists";
import { assertAdminSection } from "@/lib/auth/admin";
import { AppError } from "@/lib/errors/app-error";
import { routeError, routeOk } from "@/lib/http/route";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readId(params: Promise<{ id: string }>) {
  const { id } = await params;
  if (!UUID.test(id)) throw new AppError("La lista no existe.", 404, true);
  return id;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminSection("wholesale");
    await updateWholesalePriceList(await readId(params), await request.json());
    return routeOk({ success: true });
  } catch (error) {
    return routeError(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await assertAdminSection("wholesale");
    await deleteWholesalePriceList(await readId(params));
    return routeOk({ success: true });
  } catch (error) {
    return routeError(error);
  }
}
