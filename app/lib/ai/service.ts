
import "server-only";
import { aiProductSchema, type AIProduct } from "./schemas/product";
import { generateGeminiJson } from "./providers/gemini";

export class AIProductValidationFailure extends Error {
  constructor(
    readonly issues: { path: (string | number)[]; code: string }[]
  ) {
    super("AI response failed product validation");
    this.name = "AIProductValidationFailure";
  }
}
export async function generateProductDetails(
  productIdea: string
): Promise<AIProduct> {
  const prompt = `
    Generate ecommerce product details for this product idea:

    ${productIdea}

    Return a clear product title, useful description,
    and one category from Watches, Clothing, Accessories.

    Do not invent technical specifications.
  `;

  const aiResponse = await generateGeminiJson(prompt);

  const validated = aiProductSchema.safeParse(aiResponse);

  if (!validated.success) {
    throw new AIProductValidationFailure(
      validated.error.issues.map(({ path, code }) => ({
        path: path.filter(
          (part): part is string | number => typeof part !== "symbol"
        ),
        code,
      }))
    );
  }

  return validated.data;
}
