import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import type { ApiErrorBody, ApiErrorDetail } from "./types";

export class ApiClientError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: ApiErrorDetail[];
  readonly requestId?: string;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details: ApiErrorDetail[] = [],
    requestId?: string
  ) {
    super(message);
    this.name = "ApiClientError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }

  static fromBody(statusCode: number, body: unknown): ApiClientError {
    if (body && typeof body === "object" && "error" in body) {
      const errBody = body as ApiErrorBody;
      return new ApiClientError(
        errBody.meta?.statusCode ?? statusCode,
        errBody.error?.code ?? "INTERNAL_ERROR",
        errBody.error?.message ?? "Request failed",
        Array.isArray(errBody.error?.details) ? errBody.error.details : [],
        errBody.meta?.requestId
      );
    }
    return new ApiClientError(statusCode, "INTERNAL_ERROR", "Request failed");
  }
}

/**
 * Maps CONTRACT.md 422 VALIDATION_ERROR `details[]` onto react-hook-form fields.
 * Returns true if at least one field error was mapped, false otherwise.
 */
export function mapApiValidationErrors<TFieldValues extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<TFieldValues>
): boolean {
  if (!(error instanceof ApiClientError)) return false;
  if (error.code !== "VALIDATION_ERROR" || error.details.length === 0) {
    return false;
  }

  let mapped = false;
  for (const detail of error.details) {
    if (!detail.field) continue;
    setError(detail.field as Path<TFieldValues>, {
      type: "server",
      message: detail.message,
    });
    mapped = true;
  }
  return mapped;
}
