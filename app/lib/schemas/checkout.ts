import z from "zod";
export const shippingSchema = z.object({
  name: z.string().trim().min(3, "Name must be at least 3 characters"),

  phone: z.string().trim().min(10, "Enter a valid phone number").max(15),

  address: z.string().trim().min(10, "Enter complete address"),

  city: z.string().trim().min(2, "Enter your city"),

  postalCode: z.string().trim().min(4, "Enter valid postal code").max(10),
});
export  const checkoutSchema = z.object({

    paymentMethod:z.enum(["COD", "MOCK_CARD"]),
    idempotencyKey:z.string().trim().min(8).max(100).optional(),

    items:z.array(z.object({
        productId:z.number().min(1),
        quantity:z.number().int() .positive()
    })).min(1).superRefine((items, ctx) => {
        const seenProductIds = new Set<number>();

        items.forEach((item, index) => {
            if (seenProductIds.has(item.productId)) {
                ctx.addIssue({
                    code: "custom",
                    path: [index, "productId"],
                    message: "Each product can only appear once in checkout.",
                });
            }
            seenProductIds.add(item.productId);
        });
    }),
    shipping:shippingSchema,
})
