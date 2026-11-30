"use client";
import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Label } from "./input";

/**
 * Label + control + error/hint. When the control has no id, one is generated and the label
 * is linked to it so screen readers (and tests) can find the field by its label.
 */
export function Field({
  label,
  htmlFor,
  error,
  hint,
  children,
  className,
  required,
}: {
  label?: ReactNode;
  htmlFor?: string;
  error?: string[] | string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  required?: boolean;
}) {
  const auto = useId();
  const msg = Array.isArray(error) ? error[0] : error;
  let id = htmlFor;
  let control = children;
  if (!id && isValidElement(children)) {
    const el = children as ReactElement<{ id?: string; "aria-describedby"?: string }>;
    id = el.props.id ?? auto;
    if (!el.props.id) control = cloneElement(el, { id });
  }
  const descId = msg || hint ? `${id ?? auto}-desc` : undefined;
  if (descId && isValidElement(control)) {
    control = cloneElement(control as ReactElement<{ "aria-describedby"?: string }>, { "aria-describedby": descId });
  }
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label && (
        <Label htmlFor={id}>
          {label}
          {required && <span className="text-danger"> *</span>}
        </Label>
      )}
      {control}
      {msg ? (
        <p id={descId} className="text-[12.5px] text-danger">
          {msg}
        </p>
      ) : hint ? (
        <p id={descId} className="text-[12.5px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
