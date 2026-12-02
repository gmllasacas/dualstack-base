import { en, type Messages } from "./locales/en";
import { es } from "./locales/es";

export type AppLocale = "en" | "es";

export const APP_LOCALE: AppLocale =
  process.env.NEXT_PUBLIC_LOCALE === "es" ? "es" : "en";

const LOCALES: Record<AppLocale, Messages> = { en, es };

export const messages: Messages = LOCALES[APP_LOCALE];

export function formatMessage(
  template: string,
  vars: Record<string, string | number>
): string {
  return Object.entries(vars).reduce(
    (acc, [key, value]) => acc.replaceAll(`{${key}}`, String(value)),
    template
  );
}
