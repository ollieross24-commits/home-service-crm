export type FieldErrors = Record<string, string[] | undefined>;

export type ActionState = {
  ok: boolean | null;
  message?: string;
  fieldErrors?: FieldErrors;
  /** Changes on every submission so clients can react once per response. */
  at: number;
  data?: unknown;
};

export const initialActionState: ActionState = { ok: null, at: 0 };
