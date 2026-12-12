export function formatMoney(
  value: number | string,
  currency: string,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }
): string {
  const numeric = typeof value === "string" ? Number(value) : value;
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  const code = currency.toUpperCase();
  const locale = code === "INR" ? "en-IN" : "en-US";

  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: options?.minimumFractionDigits ?? 2,
      maximumFractionDigits: options?.maximumFractionDigits ?? 2,
    }).format(safeValue);
  } catch {
    return `${code} ${safeValue.toFixed(2)}`;
  }
}

export function getCurrencySymbol(currency: string): string {
  const code = currency.toUpperCase();
  try {
    const parts = new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: code,
    }).formatToParts(0);
    return parts.find((p) => p.type === "currency")?.value ?? code;
  } catch {
    return code;
  }
}

export function splitMoneyParts(
  value: number | string,
  currency: string
): { symbol: string; integer: string; fraction: string } {
  const numeric = typeof value === "string" ? Number(value) : value;
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  const code = currency.toUpperCase();
  const locale = code === "INR" ? "en-IN" : "en-US";

  try {
    const parts = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).formatToParts(safeValue);

    const symbol = parts.find((p) => p.type === "currency")?.value ?? code;
    const integer = parts
      .filter((p) => p.type === "integer" || p.type === "group" || p.type === "minusSign")
      .map((p) => p.value)
      .join("");
    const dec = parts.find((p) => p.type === "decimal")?.value ?? ".";
    const frac = parts.find((p) => p.type === "fraction")?.value ?? "00";

    return { symbol, integer: integer || "0", fraction: `${dec}${frac}` };
  } catch {
    const fixed = safeValue.toFixed(2);
    const [intPart, fracPart] = fixed.split(".");
    return { symbol: code, integer: intPart, fraction: `.${fracPart}` };
  }
}

export function getLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}
