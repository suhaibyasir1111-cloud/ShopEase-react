
import { z } from "zod";

export const aiProductSchema = z.object({
  title: z.string().trim().min(3).max(80),

  description: z.string().trim().min(10).max(1000),

  category: z.enum([
    "Watches",
    "Clothing",
    "Accessories",
  ]),
});

export type AIProduct = z.infer<typeof aiProductSchema>;
