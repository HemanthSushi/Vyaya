const DECIMAL_RE = /^\s*([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))\s*$/;

export function parseMinorUnits(
  raw: number | string,
  places: number = 2
): bigint | null {
  const text = typeof raw === "number" ? (Number.isFinite(raw) ? String(raw) : "") : raw;
  const match = DECIMAL_RE.exec(text);
  if (!match) return null;

  const sign = match[1] === "-" ? -1n : 1n;
  const intDigits = match[2] ?? "0";
  const fracRaw = match[3] ?? match[4] ?? "";
  const padded = fracRaw.padEnd(places + 1, "0");
  const mainFrac = padded.slice(0, places);
  const roundDigit = Number(padded[places] ?? "0");

  const base = BigInt(intDigits + mainFrac);
  const rounded = roundDigit >= 5 ? base + 1n : base;
  return sign * rounded;
}

export function formatMinorUnits(units: bigint, places: number = 2): string {
  const neg = units < 0n;
  const abs = neg ? -units : units;
  const factor = 10n ** BigInt(places);
  const intPart = (abs / factor).toString();
  if (places === 0) {
    return `${neg ? "-" : ""}${intPart}`;
  }
  const fracPart = (abs % factor).toString().padStart(places, "0");
  return `${neg ? "-" : ""}${intPart}.${fracPart}`;
}

export function normalizeDecimal(raw: number | string, places: number = 2): string {
  const units = parseMinorUnits(raw, places);
  if (units === null) return formatMinorUnits(0n, places);
  return formatMinorUnits(units, places);
}

export function addDecimals(
  a: number | string,
  b: number | string,
  places: number = 2
): string {
  const ua = parseMinorUnits(a, places) ?? 0n;
  const ub = parseMinorUnits(b, places) ?? 0n;
  return formatMinorUnits(ua + ub, places);
}

export function subtractDecimals(
  a: number | string,
  b: number | string,
  places: number = 2
): string {
  const ua = parseMinorUnits(a, places) ?? 0n;
  const ub = parseMinorUnits(b, places) ?? 0n;
  return formatMinorUnits(ua - ub, places);
}

export function sumDecimals(
  values: Array<number | string>,
  places: number = 2
): string {
  let total = 0n;
  for (const val of values) {
    total += parseMinorUnits(val, places) ?? 0n;
  }
  return formatMinorUnits(total, places);
}

export function clampNonNegativeDecimal(
  raw: string,
  places: number = 2
): string {
  const units = parseMinorUnits(raw, places) ?? 0n;
  return formatMinorUnits(units < 0n ? 0n : units, places);
}

export function multiplyDecimalRate(
  amountRaw: number | string,
  rateRaw: number | string,
  places: number = 2
): string {
  const amtUnits = parseMinorUnits(amountRaw, 4) ?? 0n;
  const rateUnits = parseMinorUnits(rateRaw, 8) ?? 0n;
  // amtUnits has scale 10^4 and rateUnits has scale 10^8 -> total scale 10^12
  const shift = 12 - places;
  const divisor = 10n ** BigInt(shift);
  const half = divisor / 2n;
  const rawProd = amtUnits * rateUnits;
  const neg = rawProd < 0n;
  const absProd = neg ? -rawProd : rawProd;
  const scaled = (absProd + half) / divisor;
  return formatMinorUnits(neg ? -scaled : scaled, places);
}

export function formatMoney(
  value: number | string,
  currency: string,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }
): string {
  const code = currency.toUpperCase();
  const locale = code === "INR" ? "en-IN" : "en-US";
  const exactStr =
    typeof value === "string" && DECIMAL_RE.test(value) ? value.trim() : null;
  const numeric = typeof value === "string" ? Number(value) : value;
  const safeValue = Number.isFinite(numeric) ? numeric : 0;

  try {
    const formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: options?.minimumFractionDigits ?? 2,
      maximumFractionDigits: options?.maximumFractionDigits ?? 2,
    });
    return formatter.format(
      (exactStr ?? safeValue) as unknown as number
    );
  } catch {
    return `${code} ${exactStr ? normalizeDecimal(exactStr, 2) : safeValue.toFixed(2)}`;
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
