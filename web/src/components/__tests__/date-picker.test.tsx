import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DatePicker } from "../date-picker";

describe("DatePicker range bounds", () => {
  it("disables dates before minDate and after maxDate", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();

    render(
      <DatePicker
        ariaLabel="Pick date"
        value="2026-12-10"
        minDate="2026-12-08"
        maxDate="2026-12-12"
        onChange={onChange}
      />
    );

    await user.click(screen.getByRole("button", { name: "Pick date" }));

    const beforeDay = screen.getByRole("button", { name: /December 7/i });
    const inRangeDay = screen.getByRole("button", { name: /December 9/i });
    const afterDay = screen.getByRole("button", { name: /December 13/i });

    expect(beforeDay).toBeDisabled();
    expect(afterDay).toBeDisabled();
    expect(inRangeDay).not.toBeDisabled();

    await user.click(inRangeDay);
    expect(onChange).toHaveBeenCalledWith("2026-12-09");
  });
});
