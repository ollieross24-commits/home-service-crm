"use client";
import { createContext, startTransition, useActionState, useContext, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { toast } from "sonner";
import { initialActionState, type ActionState } from "@/lib/action-state";
import { Button } from "@/components/ui/button";

type Ctx = { state: ActionState; pending: boolean };
const FormCtx = createContext<Ctx>({ state: initialActionState, pending: false });

export function useFormState() {
  return useContext(FormCtx);
}

export function useFieldError(name: string): string[] | undefined {
  return useContext(FormCtx).state.fieldErrors?.[name];
}

export function ActionForm({
  action,
  children,
  className,
  successToast = true,
  onSuccess,
  resetOnSuccess,
  id,
}: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  successToast?: boolean;
  onSuccess?: (state: ActionState) => void;
  resetOnSuccess?: boolean;
  id?: string;
}) {
  const [state, formAction, pending] = useActionState(action, initialActionState);
  const formRef = useRef<HTMLFormElement>(null);
  const lastAt = useRef(0);
  useEffect(() => {
    if (!state.at || state.at === lastAt.current) return;
    lastAt.current = state.at;
    if (state.ok) {
      if (successToast) toast.success(state.message ?? "Saved");
      if (resetOnSuccess) formRef.current?.reset();
      onSuccess?.(state);
    } else if (state.ok === false) {
      toast.error(state.message ?? "Something went wrong");
    }
  }, [state, successToast, resetOnSuccess, onSuccess]);
  return (
    <FormCtx value={{ state, pending }}>
      <form
        ref={formRef}
        className={className}
        id={id}
        noValidate
        onSubmit={(e) => {
          // Submit manually so React doesn't reset the inputs when validation fails.
          e.preventDefault();
          const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLElement | null;
          const fd = new FormData(e.currentTarget, submitter);
          startTransition(() => formAction(fd));
        }}
      >
        {children}
      </form>
    </FormCtx>
  );
}

export function SubmitButton(props: ComponentProps<typeof Button>) {
  const { pending } = useFormState();
  return <Button type="submit" loading={pending} {...props} />;
}

export function FormError() {
  const { state } = useFormState();
  if (state.ok !== false || !state.message) return null;
  return (
    <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-[13px] text-danger">
      {state.message}
    </p>
  );
}
