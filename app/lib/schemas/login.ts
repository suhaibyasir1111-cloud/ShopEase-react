import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().email("Invalid email address"),
  password: z.string().min(1, "Password is required"),
});

export const registerSchema = loginSchema.extend({
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(72, "Password must not exceed 72 characters")
    .refine(
      (password) => new TextEncoder().encode(password).byteLength <= 72,
      "Password must not exceed bcrypt's 72-byte limit"
    ),
});

export type LoginInput = z.infer<typeof loginSchema>;