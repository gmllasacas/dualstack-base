const MONTH_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function resolveTimeZone(timeZone?: string | null): string {
  if (!timeZone) return "UTC";
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return timeZone;
  } catch {
    return "UTC";
  }
}

function getDatePartsInTimeZone(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";

  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

export function formatConfiguredDate(
  value: string | Date | null | undefined,
  timeZone?: string | null,
  dateFormat?: string | null,
  fallback = "-"
): string {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;

  const tz = resolveTimeZone(timeZone);
  const { year, month, day } = getDatePartsInTimeZone(date, tz);

  switch (dateFormat) {
    case "DD/MM/YYYY":
      return `${day}/${month}/${year}`;
    case "MM/DD/YYYY":
      return `${month}/${day}/${year}`;
    case "MMM D, YYYY": {
      const monthName = MONTH_SHORT[Number(month) - 1] ?? month;
      return `${monthName} ${Number(day)}, ${year}`;
    }
    case "YYYY-MM-DD":
    default:
      return `${year}-${month}-${day}`;
  }
}

export function formatConfiguredDateTime(
  value: string | Date | null | undefined,
  timeZone?: string | null,
  dateFormat?: string | null,
  fallback = "-"
): string {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return fallback;

  const tz = resolveTimeZone(timeZone);
  const datePart = formatConfiguredDate(date, tz, dateFormat, fallback);
  const { hour, minute, second } = getDatePartsInTimeZone(date, tz);
  return `${datePart} ${hour}:${minute}:${second}`;
}

/**
 * Converts a YYYY-MM-DD date string into a UTC ISO-8601 timestamp
 * interpreted in the configured system timezone.
 */
export function toTimeZoneBoundaryIso(
  dateStr: string,
  boundary: "start" | "end",
  timeZone?: string | null
): string {
  const trimmed = dateStr.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = boundary === "start" ? 0 : 23;
  const minute = boundary === "start" ? 0 : 59;
  const second = boundary === "start" ? 0 : 59;
  const ms = boundary === "start" ? 0 : 999;

  const tz = resolveTimeZone(timeZone);
  const naiveUtc = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  const parts = getDatePartsInTimeZone(new Date(naiveUtc), tz);
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  const offset = asUtc - naiveUtc;
  return new Date(naiveUtc - offset).toISOString();
}
