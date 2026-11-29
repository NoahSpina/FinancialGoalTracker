import { z } from "zod";

/**
 * SimpleFIN Bridge `GET /accounts` payload.
 *
 * The product contract includes the original account shape (`errors`, `org`).
 * Protocol v2 (2026-03-19) replaced those with `errlist` and `connections` and
 * links each account through `conn_id`. Both shapes validate. An account must
 * carry either `org` or `conn_id`.
 */

const DecimalStringSchema = z.string().regex(/^-?\d+(?:\.\d+)?$/, "Expected a decimal string");

const UnixTimeSchema = z.number().finite();

export const SimpleFinErrorSchema = z.object({
  code: z.string().min(1),
  msg: z.string(),
  conn_id: z.string().optional(),
  account_id: z.string().optional(),
});

export const SimpleFinConnectionSchema = z.object({
  conn_id: z.string().min(1),
  name: z.string(),
  org_id: z.string().min(1),
  org_name: z.string().optional(),
  org_url: z.string().optional(),
  sfin_url: z.string().min(1),
});

export const SimpleFinOrgSchema = z.object({
  domain: z.string().optional(),
  "sfin-url": z.string().optional(),
  name: z.string().optional(),
  url: z.string().optional(),
  id: z.string().optional(),
});

export const SimpleFinTransactionSchema = z.object({
  id: z.string().min(1),
  posted: UnixTimeSchema,
  amount: DecimalStringSchema,
  description: z.string(),
  transacted_at: UnixTimeSchema.optional(),
  pending: z.boolean().optional(),
  extra: z.record(z.unknown()).optional(),
});

export const SimpleFinAccountSchema = z
  .object({
    id: z.string().min(1),
    org: SimpleFinOrgSchema.optional(),
    conn_id: z.string().min(1).optional(),
    conn_name: z.string().optional(),
    name: z.string(),
    currency: z.string().min(1),
    balance: DecimalStringSchema,
    "available-balance": DecimalStringSchema.optional(),
    "balance-date": UnixTimeSchema,
    transactions: z.array(SimpleFinTransactionSchema).optional(),
    extra: z.record(z.unknown()).optional(),
  })
  .superRefine((account, ctx) => {
    if (account.org === undefined && account.conn_id === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Account must include org or conn_id",
        path: ["org"],
      });
    }
  });

export const SimpleFinAccountsResponseSchema = z.object({
  errors: z.array(z.string()).optional(),
  errlist: z.array(SimpleFinErrorSchema).optional(),
  connections: z.array(SimpleFinConnectionSchema).optional(),
  accounts: z.array(SimpleFinAccountSchema),
});

export type SimpleFinError = z.infer<typeof SimpleFinErrorSchema>;
export type SimpleFinConnection = z.infer<typeof SimpleFinConnectionSchema>;
export type SimpleFinOrg = z.infer<typeof SimpleFinOrgSchema>;
export type SimpleFinTransaction = z.infer<typeof SimpleFinTransactionSchema>;
export type SimpleFinAccount = z.infer<typeof SimpleFinAccountSchema>;
export type SimpleFinAccountsResponse = z.infer<typeof SimpleFinAccountsResponseSchema>;
