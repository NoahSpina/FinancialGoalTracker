import { z } from "zod";

import { isValidIsoDate } from "../utils/date";

export const IsoDateSchema = z.string().refine(isValidIsoDate, {
  message: "Expected a real YYYY-MM-DD date",
});

export type IsoDate = z.infer<typeof IsoDateSchema>;

export const NullableIsoDateSchema = z.union([IsoDateSchema, z.null()]);
