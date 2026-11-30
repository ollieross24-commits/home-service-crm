export type ErrorCode = "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "PRECONDITION" | "INTERNAL";

export type FieldErrors = Record<string, string[] | undefined>;

export class DomainError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
    public fieldErrors?: FieldErrors,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export const forbidden = (msg = "You don't have permission to do that.") => new DomainError("FORBIDDEN", msg);
export const notFound = (what = "Record") => new DomainError("NOT_FOUND", `${what} not found.`);
export const conflict = (msg: string) => new DomainError("CONFLICT", msg);
export const precondition = (msg: string) => new DomainError("PRECONDITION", msg);
export const invalid = (msg: string, fieldErrors?: FieldErrors) => new DomainError("VALIDATION", msg, fieldErrors);

export type Ok<T> = { ok: true; data: T };
export type Err = { ok: false; error: { code: ErrorCode; message: string; fieldErrors?: FieldErrors } };
export type Result<T> = Ok<T> | Err;
