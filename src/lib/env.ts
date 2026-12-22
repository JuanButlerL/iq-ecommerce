import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().optional(),
  DIRECT_URL: z.string().optional(),
  NEXT_PUBLIC_SITE_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_GTM_ID: z.string().regex(/^GTM-[A-Z0-9]+$/).optional().or(z.literal("")),
  NEXT_PUBLIC_GA_MEASUREMENT_ID: z.string().optional(),
  GA_MEASUREMENT_PROTOCOL_API_SECRET: z.string().min(8).optional().or(z.literal("")),
  NEXT_PUBLIC_MICROSOFT_CLARITY_ID: z.string().optional(),
  NEXT_PUBLIC_FB_PIXEL_ID: z.string().optional(),
  META_CONVERSIONS_API_ACCESS_TOKEN: z.string().optional(),
  META_CONVERSIONS_API_TEST_EVENT_CODE: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_PRODUCT_BUCKET: z.string().default("product-images"),
  SUPABASE_PROOF_BUCKET: z.string().default("payment-proofs"),
  SUPABASE_PRODUCT_BUCKET_PUBLIC: z.enum(["true", "false"]).default("true"),
  SUPABASE_PROOF_SIGNED_URL_EXPIRES_IN: z.coerce.number().default(31536000),
  ORDER_SYNC_PROVIDER: z.enum(["mock", "google_sheets", "apps_script"]).default("mock"),
  ORDER_SYNC_SOURCE_LABEL: z.string().default("web"),
  GOOGLE_SHEETS_SPREADSHEET_ID: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_EMAIL: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: z.string().optional(),
  APPS_SCRIPT_WEBHOOK_URL: z.string().url().optional().or(z.literal("")),
  APPS_SCRIPT_API_KEY: z.string().optional(),
  MERCADO_PAGO_ENABLED: z.enum(["true", "false"]).default("false"),
  MERCADO_PAGO_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),
  MERCADO_PAGO_ACCESS_TOKEN: z.string().optional(),
  MERCADO_PAGO_WEBHOOK_SECRET: z.string().optional(),
  MERCADO_PAGO_STATEMENT_DESCRIPTOR: z.string().max(22).optional(),
  ADMIN_BOOTSTRAP_EMAIL: z.string().email().default("admin@iqkids.local"),
  ADMIN_LOCAL_EMAIL: z.string().email().optional(),
  ADMIN_LOCAL_PASSWORD: z.string().min(8).optional(),
  ADMIN_SESSION_SECRET: z.string().min(16).optional(),
  // Signs the referral portal session. Falls back to a key derived from ADMIN_SESSION_SECRET.
  REFERRAL_SESSION_SECRET: z.string().min(32).optional().or(z.literal("")),
  ENABLE_PROOF_PUBLIC_URL_SYNC: z.enum(["true", "false"]).default("false"),
  EMAIL_SENDING_ENABLED: z.enum(["true", "false"]).default("false"),
  EMAIL_POST_PURCHASE_SEND_FROM: z.string().optional(),
  EMAIL_PROVIDER: z.enum(["resend", "smtp", "graph"]).default("resend"),
  // Empty = newsletters use EMAIL_PROVIDER. Lets mass sends stay on Brevo while the rest goes through Microsoft 365.
  NEWSLETTER_EMAIL_PROVIDER: z.enum(["resend", "smtp", "graph"]).optional().or(z.literal("")),
  EMAIL_FROM_DEFAULT: z.string().email().default("no-reply@iqkids.com.ar"),
  EMAIL_REPLY_TO_DEFAULT: z.string().email().optional().or(z.literal("")),
  EMAIL_CRON_SECRET: z.string().min(16).optional().or(z.literal("")),
  RESEND_API_KEY: z.string().optional().or(z.literal("")),
  NEWSLETTER_SENDING_ENABLED: z.enum(["true", "false"]).default("false"),
  NEWSLETTER_BATCH_SIZE: z.coerce.number().int().min(1).max(200).default(40),
  NEWSLETTER_LATE_MARGIN_HOURS: z.coerce.number().int().min(1).max(168).default(12),
  SMTP_HOST: z.string().optional().or(z.literal("")),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: z.enum(["true", "false"]).default("false"),
  SMTP_USER: z.string().optional().or(z.literal("")),
  SMTP_PASSWORD: z.string().optional().or(z.literal("")),
  GRAPH_TENANT_ID: z.string().optional().or(z.literal("")),
  GRAPH_CLIENT_ID: z.string().optional().or(z.literal("")),
  GRAPH_SENDER_EMAIL: z.string().email().optional().or(z.literal("")),
  GRAPH_CERTIFICATE: z.string().optional().or(z.literal("")),
  GRAPH_PRIVATE_KEY: z.string().optional().or(z.literal("")),
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: z.string().optional().or(z.literal("")),
  WHATSAPP_APP_SECRET: z.string().optional().or(z.literal("")),
  WHATSAPP_APP_ID: z.string().optional().or(z.literal("")),
  WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID: z.string().optional().or(z.literal("")),
  WHATSAPP_GRAPH_API_VERSION: z.string().default("v25.0"),
  WHATSAPP_TOKEN_ENCRYPTION_KEY: z.string().optional().or(z.literal("")),
  WHATSAPP_AUTOREPLY_PHONE_NUMBER_ID: z.string().default("1210396342161310"),
  WHATSAPP_AUTOREPLY_ACCESS_TOKEN: z.string().optional().or(z.literal("")),
  DEV_ADMIN_BYPASS: z.enum(["true", "false"]).default("false"),
  // Facturación electrónica ARCA (WSFEv1). Apagada por defecto: con "false" no se emite ninguna factura.
  ARCA_INVOICING_ENABLED: z.enum(["true", "false"]).default("false"),
  ARCA_ENVIRONMENT: z.enum(["homologacion", "produccion"]).default("homologacion"),
  ARCA_CUIT: z.string().regex(/^\d{11}$/).default("30718938305"),
  ARCA_POINT_OF_SALE: z.coerce.number().int().min(1).max(99998).default(5),
  // Certificado y clave del computador fiscal en PEM (se aceptan los saltos de línea como \n).
  ARCA_CERTIFICATE: z.string().optional().or(z.literal("")),
  ARCA_PRIVATE_KEY: z.string().optional().or(z.literal("")),
  // Sólo se facturan pedidos creados desde esta fecha (ISO, ej. 2026-12-26T06:00:00-03:00): los viejos ya se facturaron a mano.
  ARCA_INVOICING_SINCE: z.string().optional().or(z.literal("")),
});

const parsedEnv = envSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  DIRECT_URL: process.env.DIRECT_URL,
  NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
  NEXT_PUBLIC_GTM_ID: process.env.NEXT_PUBLIC_GTM_ID,
  NEXT_PUBLIC_GA_MEASUREMENT_ID: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
  GA_MEASUREMENT_PROTOCOL_API_SECRET: process.env.GA_MEASUREMENT_PROTOCOL_API_SECRET,
  NEXT_PUBLIC_MICROSOFT_CLARITY_ID: process.env.NEXT_PUBLIC_MICROSOFT_CLARITY_ID,
  NEXT_PUBLIC_FB_PIXEL_ID: process.env.NEXT_PUBLIC_FB_PIXEL_ID,
  META_CONVERSIONS_API_ACCESS_TOKEN: process.env.META_CONVERSIONS_API_ACCESS_TOKEN,
  META_CONVERSIONS_API_TEST_EVENT_CODE: process.env.META_CONVERSIONS_API_TEST_EVENT_CODE,
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_PRODUCT_BUCKET: process.env.SUPABASE_PRODUCT_BUCKET,
  SUPABASE_PROOF_BUCKET: process.env.SUPABASE_PROOF_BUCKET,
  SUPABASE_PRODUCT_BUCKET_PUBLIC: process.env.SUPABASE_PRODUCT_BUCKET_PUBLIC,
  SUPABASE_PROOF_SIGNED_URL_EXPIRES_IN: process.env.SUPABASE_PROOF_SIGNED_URL_EXPIRES_IN,
  ORDER_SYNC_PROVIDER: process.env.ORDER_SYNC_PROVIDER,
  ORDER_SYNC_SOURCE_LABEL: process.env.ORDER_SYNC_SOURCE_LABEL,
  GOOGLE_SHEETS_SPREADSHEET_ID: process.env.GOOGLE_SHEETS_SPREADSHEET_ID,
  GOOGLE_SERVICE_ACCOUNT_EMAIL: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY,
  APPS_SCRIPT_WEBHOOK_URL: process.env.APPS_SCRIPT_WEBHOOK_URL,
  APPS_SCRIPT_API_KEY: process.env.APPS_SCRIPT_API_KEY,
  MERCADO_PAGO_ENABLED: process.env.MERCADO_PAGO_ENABLED,
  MERCADO_PAGO_ENVIRONMENT: process.env.MERCADO_PAGO_ENVIRONMENT,
  MERCADO_PAGO_ACCESS_TOKEN: process.env.MERCADO_PAGO_ACCESS_TOKEN,
  MERCADO_PAGO_WEBHOOK_SECRET: process.env.MERCADO_PAGO_WEBHOOK_SECRET,
  MERCADO_PAGO_STATEMENT_DESCRIPTOR: process.env.MERCADO_PAGO_STATEMENT_DESCRIPTOR,
  ADMIN_BOOTSTRAP_EMAIL: process.env.ADMIN_BOOTSTRAP_EMAIL,
  ADMIN_LOCAL_EMAIL: process.env.ADMIN_LOCAL_EMAIL,
  ADMIN_LOCAL_PASSWORD: process.env.ADMIN_LOCAL_PASSWORD,
  ADMIN_SESSION_SECRET: process.env.ADMIN_SESSION_SECRET,
  REFERRAL_SESSION_SECRET: process.env.REFERRAL_SESSION_SECRET,
  ENABLE_PROOF_PUBLIC_URL_SYNC: process.env.ENABLE_PROOF_PUBLIC_URL_SYNC,
  EMAIL_SENDING_ENABLED: process.env.EMAIL_SENDING_ENABLED,
  EMAIL_POST_PURCHASE_SEND_FROM: process.env.EMAIL_POST_PURCHASE_SEND_FROM,
  EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
  NEWSLETTER_EMAIL_PROVIDER: process.env.NEWSLETTER_EMAIL_PROVIDER,
  EMAIL_FROM_DEFAULT: process.env.EMAIL_FROM_DEFAULT,
  EMAIL_REPLY_TO_DEFAULT: process.env.EMAIL_REPLY_TO_DEFAULT,
  EMAIL_CRON_SECRET: process.env.EMAIL_CRON_SECRET,
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  NEWSLETTER_SENDING_ENABLED: process.env.NEWSLETTER_SENDING_ENABLED,
  NEWSLETTER_BATCH_SIZE: process.env.NEWSLETTER_BATCH_SIZE,
  NEWSLETTER_LATE_MARGIN_HOURS: process.env.NEWSLETTER_LATE_MARGIN_HOURS,
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_PORT: process.env.SMTP_PORT,
  SMTP_SECURE: process.env.SMTP_SECURE,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASSWORD: process.env.SMTP_PASSWORD,
  GRAPH_TENANT_ID: process.env.GRAPH_TENANT_ID,
  GRAPH_CLIENT_ID: process.env.GRAPH_CLIENT_ID,
  GRAPH_SENDER_EMAIL: process.env.GRAPH_SENDER_EMAIL,
  GRAPH_CERTIFICATE: process.env.GRAPH_CERTIFICATE,
  GRAPH_PRIVATE_KEY: process.env.GRAPH_PRIVATE_KEY,
  WHATSAPP_WEBHOOK_VERIFY_TOKEN: process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN,
  WHATSAPP_APP_SECRET: process.env.WHATSAPP_APP_SECRET,
  WHATSAPP_APP_ID: process.env.WHATSAPP_APP_ID,
  WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID: process.env.WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID,
  WHATSAPP_GRAPH_API_VERSION: process.env.WHATSAPP_GRAPH_API_VERSION || undefined,
  WHATSAPP_TOKEN_ENCRYPTION_KEY: process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY,
  WHATSAPP_AUTOREPLY_PHONE_NUMBER_ID: process.env.WHATSAPP_AUTOREPLY_PHONE_NUMBER_ID || undefined,
  WHATSAPP_AUTOREPLY_ACCESS_TOKEN: process.env.WHATSAPP_AUTOREPLY_ACCESS_TOKEN,
  DEV_ADMIN_BYPASS: process.env.DEV_ADMIN_BYPASS,
  ARCA_INVOICING_ENABLED: process.env.ARCA_INVOICING_ENABLED || undefined,
  ARCA_ENVIRONMENT: process.env.ARCA_ENVIRONMENT || undefined,
  ARCA_CUIT: process.env.ARCA_CUIT || undefined,
  ARCA_POINT_OF_SALE: process.env.ARCA_POINT_OF_SALE || undefined,
  ARCA_CERTIFICATE: process.env.ARCA_CERTIFICATE,
  ARCA_PRIVATE_KEY: process.env.ARCA_PRIVATE_KEY,
  ARCA_INVOICING_SINCE: process.env.ARCA_INVOICING_SINCE,
});

function isRealSupabaseUrl(value?: string) {
  return Boolean(value) && !String(value).includes("your-project.supabase.co") && !String(value).includes("placeholder.supabase.co");
}

function isRealSupabaseKey(value?: string) {
  return Boolean(value) && !String(value).includes("your-anon-key") && !String(value).includes("your-service-role-key") && !String(value).includes("placeholder-");
}

function isRealMercadoPagoToken(value?: string) {
  return Boolean(value) && !String(value).includes("your-mercado-pago-access-token");
}

function isRealMercadoPagoSecret(value?: string) {
  return Boolean(value) && !String(value).includes("your-mercado-pago-webhook-secret");
}

function isRealFacebookPixelId(value?: string) {
  return Boolean(value) && value !== "TU_PIXEL_ID";
}

function isRealMetaConversionsApiAccessToken(value?: string) {
  return Boolean(value) && !String(value).includes("your-meta-conversions-api-access-token");
}

function isRealResendApiKey(value?: string) {
  return Boolean(value) && !String(value).includes("your-resend-api-key");
}

type EmailProvider = (typeof parsedEnv)["EMAIL_PROVIDER"];

function hasEmailProviderConfig(values: typeof parsedEnv, provider: EmailProvider) {
  if (provider === "smtp") {
    return Boolean(values.SMTP_HOST) && Boolean(values.SMTP_USER) && Boolean(values.SMTP_PASSWORD);
  }

  if (provider === "graph") {
    return (
      Boolean(values.GRAPH_TENANT_ID) &&
      Boolean(values.GRAPH_CLIENT_ID) &&
      Boolean(values.GRAPH_SENDER_EMAIL) &&
      Boolean(values.GRAPH_CERTIFICATE) &&
      Boolean(values.GRAPH_PRIVATE_KEY)
    );
  }

  return isRealResendApiKey(values.RESEND_API_KEY);
}

const newsletterEmailProvider: EmailProvider = parsedEnv.NEWSLETTER_EMAIL_PROVIDER || parsedEnv.EMAIL_PROVIDER;
const hasDefaultEmailProvider = hasEmailProviderConfig(parsedEnv, parsedEnv.EMAIL_PROVIDER);
const hasNewsletterEmailProvider = hasEmailProviderConfig(parsedEnv, newsletterEmailProvider);

export const env = {
  ...parsedEnv,
  isProduction: process.env.NODE_ENV === "production",
  isProductBucketPublic: parsedEnv.SUPABASE_PRODUCT_BUCKET_PUBLIC === "true",
  enableProofPublicUrlSync: parsedEnv.ENABLE_PROOF_PUBLIC_URL_SYNC === "true",
  emailSendingEnabled: parsedEnv.EMAIL_SENDING_ENABLED === "true",
  isSmtpSecure: parsedEnv.SMTP_SECURE === "true",
  newsletterEmailProvider,
  hasEmailProvider: hasDefaultEmailProvider,
  canSendEmail: parsedEnv.EMAIL_SENDING_ENABLED === "true" && hasDefaultEmailProvider,
  canSendNewsletterEmail: parsedEnv.EMAIL_SENDING_ENABLED === "true" && hasNewsletterEmailProvider,
  // Newsletter mass sends need their own explicit switch on top of the global email switch.
  newsletterSendingEnabled:
    parsedEnv.NEWSLETTER_SENDING_ENABLED === "true" && parsedEnv.EMAIL_SENDING_ENABLED === "true" && hasNewsletterEmailProvider,
  devAdminBypass: parsedEnv.DEV_ADMIN_BYPASS === "true" && process.env.NODE_ENV !== "production",
  hasLocalAdminAuth:
    Boolean(parsedEnv.ADMIN_LOCAL_EMAIL) &&
    Boolean(parsedEnv.ADMIN_LOCAL_PASSWORD) &&
    Boolean(parsedEnv.ADMIN_SESSION_SECRET),
  localAdminUsesDefaultEmail: parsedEnv.ADMIN_LOCAL_EMAIL === "admin@iqkids.local",
  localAdminUsesDefaultPassword: parsedEnv.ADMIN_LOCAL_PASSWORD === "Cambiame123!",
  localAdminUsesDefaultSecret: parsedEnv.ADMIN_SESSION_SECRET === "iqkids-local-admin-secret",
  hasSupabaseAuth: isRealSupabaseUrl(parsedEnv.NEXT_PUBLIC_SUPABASE_URL) && isRealSupabaseKey(parsedEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  hasSupabaseAdmin:
    isRealSupabaseUrl(parsedEnv.NEXT_PUBLIC_SUPABASE_URL) && isRealSupabaseKey(parsedEnv.SUPABASE_SERVICE_ROLE_KEY),
  mercadoPagoEnabled: parsedEnv.MERCADO_PAGO_ENABLED === "true",
  hasMercadoPagoAccessToken: isRealMercadoPagoToken(parsedEnv.MERCADO_PAGO_ACCESS_TOKEN),
  hasMercadoPagoWebhookSecret: isRealMercadoPagoSecret(parsedEnv.MERCADO_PAGO_WEBHOOK_SECRET),
  hasMercadoPagoCredentials:
    isRealMercadoPagoToken(parsedEnv.MERCADO_PAGO_ACCESS_TOKEN) && isRealMercadoPagoSecret(parsedEnv.MERCADO_PAGO_WEBHOOK_SECRET),
  mercadoPagoUsesTestToken: String(parsedEnv.MERCADO_PAGO_ACCESS_TOKEN ?? "").startsWith("TEST-"),
  canUseLocalAdminAuth:
    Boolean(parsedEnv.ADMIN_LOCAL_EMAIL) &&
    Boolean(parsedEnv.ADMIN_LOCAL_PASSWORD) &&
    Boolean(parsedEnv.ADMIN_SESSION_SECRET) &&
    (process.env.NODE_ENV !== "production" ||
      (parsedEnv.ADMIN_LOCAL_PASSWORD !== "Cambiame123!" &&
        parsedEnv.ADMIN_SESSION_SECRET !== "iqkids-local-admin-secret")),
  // Firma la cookie del navegador recordado del canal mayorista: en producción, sin un secreto propio sería falsificable.
  canSignWholesaleDevices:
    process.env.NODE_ENV !== "production" ||
    (Boolean(parsedEnv.ADMIN_SESSION_SECRET) && parsedEnv.ADMIN_SESSION_SECRET !== "iqkids-local-admin-secret"),
  hasGoogleAnalytics: Boolean(parsedEnv.NEXT_PUBLIC_GA_MEASUREMENT_ID),
  hasGoogleMeasurementProtocol: Boolean(parsedEnv.NEXT_PUBLIC_GA_MEASUREMENT_ID && parsedEnv.GA_MEASUREMENT_PROTOCOL_API_SECRET),
  hasGoogleTagManager: Boolean(parsedEnv.NEXT_PUBLIC_GTM_ID),
  hasMicrosoftClarity: Boolean(parsedEnv.NEXT_PUBLIC_MICROSOFT_CLARITY_ID),
  hasFacebookPixel: isRealFacebookPixelId(parsedEnv.NEXT_PUBLIC_FB_PIXEL_ID),
  hasMetaConversionsApi:
    isRealFacebookPixelId(parsedEnv.NEXT_PUBLIC_FB_PIXEL_ID) &&
    isRealMetaConversionsApiAccessToken(parsedEnv.META_CONVERSIONS_API_ACCESS_TOKEN),
};

export function requireServerEnv(key: keyof typeof parsedEnv) {
  const value = parsedEnv[key];

  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }

  return String(value);
}
