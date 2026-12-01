"use client";
import type { ComponentProps, ReactNode } from "react";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { useFieldError } from "./action-form";

type Base = { name: string; label?: ReactNode; hint?: ReactNode; required?: boolean; className?: string };

export function TextField({ name, label, hint, required, className, ...props }: Base & Omit<ComponentProps<typeof Input>, "name">) {
  const error = useFieldError(name);
  return (
    <Field label={label} htmlFor={props.id ?? name} error={error} hint={hint} required={required} className={className}>
      <Input id={name} name={name} aria-invalid={error ? true : undefined} required={required} {...props} />
    </Field>
  );
}

export function TextAreaField({ name, label, hint, required, className, ...props }: Base & Omit<ComponentProps<typeof Textarea>, "name">) {
  const error = useFieldError(name);
  return (
    <Field label={label} htmlFor={props.id ?? name} error={error} hint={hint} required={required} className={className}>
      <Textarea id={name} name={name} aria-invalid={error ? true : undefined} {...props} />
    </Field>
  );
}

export function SelectField({ name, label, hint, required, className, children, ...props }: Base & Omit<ComponentProps<typeof Select>, "name">) {
  const error = useFieldError(name);
  return (
    <Field label={label} htmlFor={props.id ?? name} error={error} hint={hint} required={required} className={className}>
      <Select id={name} name={name} aria-invalid={error ? true : undefined} {...props}>
        {children}
      </Select>
    </Field>
  );
}
