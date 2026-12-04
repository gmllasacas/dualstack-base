"use client";

import { useMemo, useState } from "react";
import { CalendarIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { APP_LOCALE } from "@/lib/i18n/messages";
import { cn } from "@/lib/utils";

interface DatePickerProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  allowClear?: boolean;
  ariaLabel?: string;
  className?: string;
  minDate?: string;
  maxDate?: string;
}

function parseYmd(value: string): Date | undefined {
  if (!value) return undefined;
  const parts = value.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return undefined;
  const [year, month, day] = parts;
  return new Date(year, month - 1, day);
}

function formatYmd(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function DatePicker({
  value,
  onChange,
  placeholder,
  allowClear = false,
  ariaLabel,
  className,
  minDate,
  maxDate,
}: DatePickerProps) {
  const [open, setOpen] = useState(false);
  const selectedDate = useMemo(() => parseYmd(value), [value]);
  const minDateObj = useMemo(() => (minDate ? parseYmd(minDate) : undefined), [minDate]);
  const maxDateObj = useMemo(() => (maxDate ? parseYmd(maxDate) : undefined), [maxDate]);

  const disabledMatchers = useMemo(() => {
    const matchers: Array<{ before: Date } | { after: Date }> = [];
    if (minDateObj) matchers.push({ before: minDateObj });
    if (maxDateObj) matchers.push({ after: maxDateObj });
    return matchers.length > 0 ? matchers : undefined;
  }, [minDateObj, maxDateObj]);

  const displayText = useMemo(() => {
    if (!selectedDate) return placeholder ?? "YYYY-MM-DD";
    return new Intl.DateTimeFormat(APP_LOCALE === "es" ? "es-ES" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(selectedDate);
  }, [selectedDate, placeholder]);

  return (
    <div className={cn("relative inline-flex items-center", className)}>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <Button
              type="button"
              variant="outline"
              aria-label={ariaLabel ?? placeholder}
              className={cn(
                "w-44 justify-start text-left font-normal",
                !selectedDate && "text-muted-foreground",
                allowClear && selectedDate && "pr-8"
              )}
            />
          }
        >
          <CalendarIcon className="mr-2 size-4 shrink-0" />
          <span className="truncate">{displayText}</span>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={selectedDate}
            defaultMonth={selectedDate ?? minDateObj ?? maxDateObj}
            disabled={disabledMatchers}
            onSelect={(date) => {
              if (date) {
                const ymd = formatYmd(date);
                if (minDate && ymd < minDate) return;
                if (maxDate && ymd > maxDate) return;
                onChange(ymd);
              } else {
                onChange("");
              }
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {allowClear && selectedDate ? (
        <button
          type="button"
          aria-label="Clear date"
          onClick={() => onChange("")}
          className="absolute right-2 inline-flex size-5 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <XIcon className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
