// Datos de entrega que guarda la versión nueva de la web mayorista en orders.wholesale_delivery.
export type WholesaleDeliveryInfo = {
  mode: "HOME" | "EXPRESO";
  receiverDni: string | null;
  expreso: { name: string; street: string; city: string; province: string; postalCode: string | null; phone: string | null } | null;
  finalDestination: {
    contactName: string;
    phone: string;
    street: string;
    floor: string | null;
    city: string;
    province: string;
    postalCode: string;
    reference: string | null;
  } | null;
};

export function parseWholesaleDelivery(value: unknown): WholesaleDeliveryInfo | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<WholesaleDeliveryInfo>;
  return {
    mode: raw.mode === "EXPRESO" ? "EXPRESO" : "HOME",
    receiverDni: typeof raw.receiverDni === "string" && raw.receiverDni ? raw.receiverDni : null,
    expreso: raw.expreso && typeof raw.expreso === "object" ? raw.expreso : null,
    finalDestination: raw.finalDestination && typeof raw.finalDestination === "object" ? raw.finalDestination : null,
  };
}
