import type { SyncProvider } from "@prisma/client";

export type OrderSheetRow = {
  order_id: string;
  public_order_number: string;
  fecha_hora: string;
  estado: string;
  payment_status: string;
  customer_first_name: string;
  customer_last_name: string;
  email: string;
  telefono: string;
  dni_cuit: string;
  provincia: string;
  localidad: string;
  codigo_postal: string;
  direccion: string;
  calle: string;
  altura: string;
  sin_altura: boolean;
  direccion_extra: string;
  observaciones: string;
  cupon: string;
  porcentaje_descuento: number;
  descuento: number;
  subtotal: number;
  envio: number;
  total: number;
  medio_pago: string;
  comprobante_url: string;
  fuente: string;
  created_at: string;
  // Appended at the end: the Apps Script writes columns by position.
  canal: "MINORISTA" | "MAYORISTA";
  razon_social: string;
  condicion_iva: string;
  tipo_factura: string;
  descuento_mayorista: number;
  domicilio_fiscal: string;
  // Logística (al final, igual que el resto de lo agregado). Vacío en pedidos sin la integración.
  logistica: "" | "PROPIA" | "ANDREANI" | "CORREO";
  tipo_entrega: "" | "DOMICILIO" | "SUCURSAL";
  sucursal: string;
  tracking: string;
  etiqueta_url: string;
  fecha_despacho: string;
  estado_envio: string;
  // Remito automático (mayorista con entrega en sucursal o expreso). Vacío en el resto.
  remito_numero: string;
  remito_url: string;
  // Factura ARCA del pedido (y su nota de crédito si se anuló). Vacío mientras no se emitió.
  factura_numero: string;
  factura_url: string;
  nota_credito_numero: string;
  nota_credito_url: string;
};

export type OrderItemSheetRow = {
  order_item_id: string;
  order_id: string;
  product_id: string;
  producto: string;
  cantidad: number;
  precio_unitario: number;
  subtotal_item: number;
};

export type OrderSyncPayload = {
  provider: SyncProvider;
  order: OrderSheetRow;
  items: OrderItemSheetRow[];
};

export type OrderSyncResult = {
  success: boolean;
  provider: SyncProvider;
  requestPayload: OrderSyncPayload;
  responsePayload?: unknown;
  errorMessage?: string;
};

export interface OrderSyncProvider {
  readonly provider: SyncProvider;
  syncOrder(payload: OrderSyncPayload): Promise<OrderSyncResult>;
}
