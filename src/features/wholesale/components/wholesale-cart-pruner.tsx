"use client";

import { useEffect } from "react";

import { useWholesaleCartStore } from "@/features/wholesale/cart-store";

// Al abrir la página mayorista, limpia del carrito guardado los productos que ya no están a la venta.
export function WholesaleCartPruner({ productIds }: { productIds: string[] }) {
  const keepOnly = useWholesaleCartStore((state) => state.keepOnly);
  const key = productIds.join(",");

  useEffect(() => {
    keepOnly(key ? key.split(",") : []);
  }, [keepOnly, key]);

  return null;
}
