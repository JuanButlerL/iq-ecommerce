"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

type CartItem = {
  productId: string;
  quantity: number;
  // Combo: sabor (productId) de cada display elegido en la ficha.
  selection?: string[];
};

type CartState = {
  items: CartItem[];
  addItem: (productId: string, quantity?: number, selection?: string[]) => void;
  updateItem: (productId: string, quantity: number) => void;
  removeItem: (productId: string) => void;
  replaceItems: (items: CartItem[]) => void;
  clear: () => void;
};

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      addItem: (productId, quantity = 1, selection) => {
        const existing = get().items.find((item) => item.productId === productId);

        // Un combo se vuelve a armar desde la ficha: reemplaza los sabores y la cantidad de la línea.
        if (selection) {
          const line = { productId, quantity: Math.min(quantity, 99), selection };
          set({
            items: existing
              ? get().items.map((item) => (item.productId === productId ? line : item))
              : [...get().items, line],
          });
          return;
        }

        if (existing) {
          set({
            items: get().items.map((item) =>
              item.productId === productId
                ? { ...item, quantity: Math.min(item.quantity + quantity, 99) }
                : item,
            ),
          });
          return;
        }

        set({
          items: [...get().items, { productId, quantity }],
        });
      },
      updateItem: (productId, quantity) => {
        if (quantity <= 0) {
          set({
            items: get().items.filter((item) => item.productId !== productId),
          });
          return;
        }

        set({
          items: get().items.map((item) => (item.productId === productId ? { ...item, quantity } : item)),
        });
      },
      removeItem: (productId) => {
        set({
          items: get().items.filter((item) => item.productId !== productId),
        });
      },
      replaceItems: (items) => {
        const sanitizedItems = items
          .filter((item) => item.quantity > 0)
          .map((item) => ({
            productId: item.productId,
            quantity: Math.min(item.quantity, 99),
            ...(item.selection?.length ? { selection: item.selection } : {}),
          }));

        set({ items: sanitizedItems });
      },
      clear: () => set({ items: [] }),
    }),
    {
      name: "iqkids-cart",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

export type CartStoreItem = CartItem;
