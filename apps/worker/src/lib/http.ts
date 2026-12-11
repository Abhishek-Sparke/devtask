import type { Context } from "hono";
import type { ZodSchema } from "zod";
import type { AppEnv } from "../types";

export class HttpError extends Error {
  status: number;
  code: string;
  fields?: Record<string, string>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function ok<T>(c: Context<AppEnv>, data: T, status = 200) {
  return c.json({ data }, status as never);
}

export function errorBody(code: string, message: string, fields?: Record<string, string>) {
  return { error: fields ? { code, message, fields } : { code, message } };
}

export async function parseBody<T>(
  c: Context<AppEnv>,
  schema: ZodSchema<T>
): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw new HttpError(400, "invalid_json", "The request body must be valid JSON.");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_";
      if (!fields[key]) fields[key] = issue.message;
    }
    throw new HttpError(422, "validation_failed", "Some fields are not valid.", fields);
  }
  return result.data;
}

export function parseQuery<T>(c: Context<AppEnv>, schema: ZodSchema<T>): T {
  const entries: Record<string, string> = {};
  new URL(c.req.url).searchParams.forEach((value, key) => {
    entries[key] = value;
  });
  const result = schema.safeParse(entries);
  if (!result.success) {
    const fields: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_";
      if (!fields[key]) fields[key] = issue.message;
    }
    throw new HttpError(422, "validation_failed", "Some query values are not valid.", fields);
  }
  return result.data;
}

/* Cursor helpers keep pagination stable: base64 of "<sort-value>|<id>". */
export function encodeCursor(...parts: Array<string | number>): string {
  return btoa(parts.map(String).join("|"));
}

export function decodeCursor(cursor: string | undefined): string[] | null {
  if (!cursor) return null;
  try {
    return atob(cursor).split("|");
  } catch {
    throw new HttpError(400, "invalid_cursor", "The pagination cursor is not valid.");
  }
}
