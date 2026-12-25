"use client";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { EmailInput } from "@/components/email-input";
import { useFieldError } from "./action-form";

type Base = { name: string; label?: ReactNode; hint?: ReactNode; required?: boolean; className?: string };

export function TextField({ name, label, hint, required, className, ...props }: Base & Omit<ComponentProps<typeof Input>, "name">) {
  const error = useFieldError(name);
  // Unique per field so two forms on one page with the same field name keep their own labels.
  const auto = useId();
  const id = props.id ?? `${name}-${auto}`;
  const Box = props.type === "email" ? EmailInput : Input;
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint} required={required} className={className}>
      <Box name={name} aria-invalid={error ? true : undefined} required={required} {...props} id={id} />
    </Field>
  );
}

export function TextAreaField({ name, label, hint, required, className, ...props }: Base & Omit<ComponentProps<typeof Textarea>, "name">) {
  const error = useFieldError(name);
  // Unique per field so two forms on one page with the same field name keep their own labels.
  const auto = useId();
  const id = props.id ?? `${name}-${auto}`;
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint} required={required} className={className}>
      <Textarea name={name} aria-invalid={error ? true : undefined} {...props} id={id} />
    </Field>
  );
}

export function SelectField({ name, label, hint, required, className, children, ...props }: Base & Omit<ComponentProps<typeof Select>, "name">) {
  const error = useFieldError(name);
  // Unique per field so two forms on one page with the same field name keep their own labels.
  const auto = useId();
  const id = props.id ?? `${name}-${auto}`;
  return (
    <Field label={label} htmlFor={id} error={error} hint={hint} required={required} className={className}>
      <Select name={name} aria-invalid={error ? true : undefined} {...props} id={id}>
        {children}
      </Select>
    </Field>
  );
}
