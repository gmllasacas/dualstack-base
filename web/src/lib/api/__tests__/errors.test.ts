import { describe, expect, it, vi } from "vitest";
import { ApiClientError, mapApiValidationErrors } from "../errors";

describe("mapApiValidationErrors", () => {
  it("maps 422 VALIDATION_ERROR details[] onto react-hook-form setError", () => {
    const setError = vi.fn();
    const error = new ApiClientError(422, "VALIDATION_ERROR", "Invalid data", [
      { field: "email", message: "Must be a valid email" },
      { field: "firstName", message: "First name is required" },
    ]);

    const mapped = mapApiValidationErrors(error, setError);

    expect(mapped).toBe(true);
    expect(setError).toHaveBeenCalledTimes(2);
    expect(setError).toHaveBeenCalledWith("email", {
      type: "server",
      message: "Must be a valid email",
    });
    expect(setError).toHaveBeenCalledWith("firstName", {
      type: "server",
      message: "First name is required",
    });
  });

  it("returns false for non-validation errors", () => {
    const setError = vi.fn();
    const error = new ApiClientError(409, "CONFLICT", "Email already exists");

    expect(mapApiValidationErrors(error, setError)).toBe(false);
    expect(setError).not.toHaveBeenCalled();
  });
});
