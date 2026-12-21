"use client";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { createProductSchema } from "@/app/lib/schemas/product";
import { aiProductSchema } from "@/app/lib/ai/schemas/product";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

type ProductInput = z.infer<typeof createProductSchema>;
type ApiValidationIssue = {
  path: (string | number)[];
  message: string;
};
type ApiResponse = {
  message?: string;
  errors?: ApiValidationIssue[];
  product?: unknown;
};

type UploadResponse = {
  message?: string;
  imageUrl?: string;
  objectKey?: string;
  cleanupToken?: string;
};

type PendingUploadedImage = {
  imageUrl: string;
  objectKey: string;
  cleanupToken: string;
};

type SubmitPhase = "idle" | "cleaning" | "uploading" | "saving";

const productFields: readonly string[] = [
  "title",
  "category",
  "description",
  "price",
  "stock",
  "image",
];

function isApiValidationIssue(value: unknown): value is ApiValidationIssue {
  return (
    typeof value === "object" &&
    value !== null &&
    "path" in value &&
    Array.isArray(value.path) &&
    value.path.every(
      (part) => typeof part === "string" || typeof part === "number"
    ) &&
    "message" in value &&
    typeof value.message === "string"
  );
}
function isApiResponse(value: unknown): value is ApiResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    (("message" in value && typeof value.message === "string") ||
      ("errors" in value &&
        Array.isArray(value.errors) &&
        value.errors.every(isApiValidationIssue)) ||
      ("product" in value &&
        typeof value.product === "object" &&
        value.product !== null))
  );
}

function isProductField(value: unknown): value is keyof ProductInput {
  return typeof value === "string" && productFields.includes(value);
}

function isUploadResponse(value: unknown): value is UploadResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    (("message" in value && typeof value.message === "string") ||
      ("imageUrl" in value &&
        typeof value.imageUrl === "string" &&
        "objectKey" in value &&
        typeof value.objectKey === "string" &&
        "cleanupToken" in value &&
        typeof value.cleanupToken === "string"))
  );
}

const allowedImageTypes = ["image/jpeg", "image/png", "image/webp"];
const maxImageSize = 5 * 1024 * 1024;

async function cleanupTemporaryImage(
  image: PendingUploadedImage
): Promise<boolean> {
  try {
    const response = await fetch("/api/admin/products/upload-image", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        objectKey: image.objectKey,
        cleanupToken: image.cleanupToken,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

type Props = {
  product?: {
    id: number;
    title: string;
    category: string;
    description: string;
    price: number;
    stock: number;
    image: string;
  };
};

export default function ProductForm({ product }: Props) {
  const router = useRouter();
  const [phase, setPhase] = useState<SubmitPhase>("idle");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [productIdea, setProductIdea] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState("");
  const [generationMessage, setGenerationMessage] = useState("");
  const generationInProgress = useRef(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadedImage, setUploadedImage] =
    useState<PendingUploadedImage | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    clearErrors,
    getValues,
    setError: setFieldError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<ProductInput>({
    resolver: zodResolver(createProductSchema),
    defaultValues: {
      title: product?.title ?? "",
      category: product?.category ?? "",
      description: product?.description ?? "",
      price: product?.price ?? 0,
      stock: product?.stock ?? 0,
      image: product?.image ?? "",
    },
  });

  const onGenerateWithAI = async () => {
    if (generationInProgress.current || isBusy) {
      return;
    }

    const idea = productIdea.trim();
    if (!idea || idea.length > 500) {
      setGenerationMessage("");
      setGenerationError("Enter a product idea of up to 500 characters.");
      return;
    }

    const currentDetails = getValues(["title", "description", "category"]);
    if (
      currentDetails.some((value) => value.trim()) &&
      !window.confirm(
        "Generate new details and replace the current title, description, and category?"
      )
    ) {
      return;
    }

    generationInProgress.current = true;
    setIsGenerating(true);
    setGenerationError("");
    setGenerationMessage("");

    try {
      const response = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idea }),
      });

      let result: unknown;
      try {
        result = await response.json();
      } catch {
        result = null;
      }

      if (response.status === 401) {
        setGenerationError("Please sign in as an administrator to use AI generation.");
        return;
      }
      if (response.status === 403) {
        setGenerationError("Only administrators can generate product details.");
        return;
      }
      if (response.status === 400) {
        setGenerationError("Enter a valid product idea of up to 500 characters.");
        return;
      }
      if (response.status === 500) {
        setGenerationError("Unable to verify authorization. Please try again.");
        return;
      }
      if (!response.ok) {
        const requestId = response.headers.get("x-request-id");
        setGenerationError(
          `Product details could not be generated. Please try again.${
            requestId ? ` Reference: ${requestId}` : ""
          }`
        );
        return;
      }

      if (typeof result !== "object" || result === null || !("product" in result)) {
        setGenerationError(
          "The AI service returned an invalid response. Please try again."
        );
        return;
      }

      const validatedProduct = aiProductSchema.safeParse(result.product);
      if (!validatedProduct.success) {
        setGenerationError(
          "The AI service returned invalid product details. Please try again."
        );
        return;
      }

      setValue("title", validatedProduct.data.title, {
        shouldDirty: true,
        shouldValidate: true,
      });
      setValue("description", validatedProduct.data.description, {
        shouldDirty: true,
        shouldValidate: true,
      });
      setValue("category", validatedProduct.data.category, {
        shouldDirty: true,
        shouldValidate: true,
      });
      clearErrors(["title", "description", "category"]);
      setGenerationMessage(
        "Details generated. Review and edit them before saving."
      );
    } catch {
      setGenerationError(
        "Unable to reach the AI service. Check your connection and try again."
      );
    } finally {
      generationInProgress.current = false;
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    if (previewUrl?.startsWith("blob:")) {
      return () => URL.revokeObjectURL(previewUrl);
    }
  }, [previewUrl]);

  const onImageSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0] ?? null;
    setMessage("");
    setError("");

    if (!file) {
      return;
    }

    if (!allowedImageTypes.includes(file.type)) {
      event.currentTarget.value = "";
      setError("Choose a JPEG, PNG, or WebP image.");
      return;
    }

    if (file.size === 0 || file.size > maxImageSize) {
      event.currentTarget.value = "";
      setError(
        file.size === 0
          ? "The selected image is empty."
          : "Image files must be 5 MB or smaller."
      );
      return;
    }

    if (uploadedImage) {
      setPhase("cleaning");
      const cleanupSucceeded = await cleanupTemporaryImage(uploadedImage);
      setPhase("idle");
      if (!cleanupSucceeded) {
        event.currentTarget.value = "";
        setError(
          "The previous temporary image could not be removed. Retry before selecting another image."
        );
        return;
      }
      setUploadedImage(null);
    }

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setValue("image", product?.image || "image-upload-pending", {
      shouldValidate: true,
    });
  }

  const onSubmit = async (data: ProductInput) => {
    setMessage("");
    setError("");
    clearErrors();
    let succeeded = false;
    let cleanupAfterDefinitiveRejection = false;
    let uploadedImageForCleanup = uploadedImage;

    if (!uploadedImage && !selectedFile && !product?.image) {
      setFieldError("image", {
        type: "required",
        message: "Select an image file.",
      });
      return;
    }

    let imageUrl = uploadedImage?.imageUrl ?? product?.image ?? data.image;

    try {
      if (selectedFile && !uploadedImage) {
        setPhase("uploading");
        const formData = new FormData();
        formData.append("image", selectedFile);

        let uploadResponse: Response;
        try {
          uploadResponse = await fetch(
            "/api/admin/products/upload-image",
            { method: "POST", body: formData }
          );
        } catch {
          setError("Unable to reach the image upload service. Please try again.");
          return;
        }

        const uploadResult: unknown = await uploadResponse
          .json()
          .catch(() => null);
        if (!isUploadResponse(uploadResult)) {
          setError("The image upload service returned an invalid response.");
          return;
        }
        if (!uploadResponse.ok) {
          setError(
            uploadResult.message || "The image could not be uploaded."
          );
          return;
        }
        if (!uploadResult.imageUrl) {
          setError("The image upload service did not return an image URL.");
          return;
        }
        if (!uploadResult.objectKey) {
          setError("The image upload service did not return an image reference.");
          return;
        }
        if (!uploadResult.cleanupToken) {
          setError("The image upload service did not return a cleanup reference.");
          return;
        }

        imageUrl = uploadResult.imageUrl;
        uploadedImageForCleanup = {
          imageUrl,
          objectKey: uploadResult.objectKey,
          cleanupToken: uploadResult.cleanupToken,
        };
        setUploadedImage(uploadedImageForCleanup);
        setValue("image", imageUrl);
      }

      setPhase("saving");
      const url = product
        ? `/api/products/${product.id}`
        : "/api/products";
      const response = await fetch(url, {
        method: product ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, image: imageUrl }),
      });
      cleanupAfterDefinitiveRejection =
        !response.ok && response.status < 500;

      const result: unknown = await response.json().catch(() => null);
      if (!isApiResponse(result)) {
        setError("The server returned an invalid response. Please try again.");
        return;
      }

      if (!response.ok) {
        let hasFieldErrors = false;
        for (const issue of result.errors ?? []) {
          const field = issue.path[0];
          if (isProductField(field)) {
            setFieldError(field, { type: "server", message: issue.message });
            hasFieldErrors = true;
          }
        }

        setError(
          hasFieldErrors
            ? "Please correct the highlighted fields."
            : result.message || "Product could not be saved. Please try again."
        );
        return;
      }

      setMessage(result.message || "Product saved successfully. Redirecting...");
      succeeded = true;
      window.setTimeout(() => {
        router.push("/admin/products");
        router.refresh();
      }, 1000);
    } catch {
      setError("Unable to save the product. Please try again.");
    } finally {
      if (
        uploadedImageForCleanup &&
        !succeeded &&
        cleanupAfterDefinitiveRejection
      ) {
        const cleanupSucceeded = await cleanupTemporaryImage(
          uploadedImageForCleanup
        );
        if (cleanupSucceeded) {
          setUploadedImage((currentImage) =>
            currentImage?.objectKey === uploadedImageForCleanup?.objectKey
              ? null
              : currentImage
          );
          setValue(
            "image",
            product?.image ?? "image-upload-pending",
            { shouldValidate: true }
          );
        } else {
          setError((currentError) =>
            `${currentError} The uploaded image could not be removed.`
          );
        }
      }

      if (!succeeded) {
        setPhase("idle");
      }
    }
  };

  const isBusy = phase !== "idle" || isSubmitting;
  const imageField = register("image");

  return (
    <div>
      <form onSubmit={handleSubmit(onSubmit)}>
        {!product && (
          <section aria-labelledby="ai-product-generator-heading">
            <h2 id="ai-product-generator-heading">Generate product details with AI</h2>
            <label>
              Product idea
              <textarea
                value={productIdea}
                onChange={(event) => {
                  setProductIdea(event.target.value);
                  setGenerationError("");
                  setGenerationMessage("");
                }}
                maxLength={500}
                disabled={isBusy || isGenerating}
                placeholder="Describe the product you want to add"
              />
            </label>
            <button
              type="button"
              onClick={onGenerateWithAI}
              disabled={isBusy || isGenerating || !productIdea.trim()}
            >
              {isGenerating ? "Generating..." : "Generate with AI"}
            </button>
            {isGenerating && (
              <p role="status">Generating product details...</p>
            )}
            {generationMessage && (
              <p className="text-green-600" role="status">
                {generationMessage}
              </p>
            )}
            {generationError && (
              <p className="text-red-500" role="alert">
                {generationError}
              </p>
            )}
          </section>
        )}
        <fieldset disabled={isBusy || isGenerating}>
          <input type="hidden" {...imageField} />
          <label>
            Product name
            <input type="text" {...register("title")} placeholder="Product name" />
          </label>
          {errors.title && (
            <p className="text-red-500">{errors.title.message}</p>
          )}

          <label>
            Product price
            <input
              type="number"
              step="any"
              {...register("price", { valueAsNumber: true })}
              placeholder="Product price"
            />
          </label>
          {errors.price && (
            <p className="text-red-500">{errors.price.message}</p>
          )}

          <label>
            Product category
            <input
              type="text"
              {...register("category")}
              placeholder="Product category"
            />
          </label>
          {errors.category && (
            <p className="text-red-500">{errors.category.message}</p>
          )}

          <label>
            Product description
            <textarea
              {...register("description")}
              placeholder="Product description"
            />
          </label>
          {errors.description && (
            <p className="text-red-500">{errors.description.message}</p>
          )}

          <label>
            Product stock
            <input
              type="number"
              {...register("stock", { valueAsNumber: true })}
              placeholder="Product stock"
            />
          </label>
          {errors.stock && (
            <p className="text-red-500">{errors.stock.message}</p>
          )}

          <label>
            Product image
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={onImageSelected}
            />
          </label>
          {errors.image && (
            <p className="text-red-500">
              {selectedFile ? errors.image.message : "Select an image file."}
            </p>
          )}
          {(previewUrl || product?.image) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={previewUrl ?? product?.image}
              alt="Product image preview"
              className="mt-2 max-h-48 max-w-full object-contain"
            />
          )}
        </fieldset>
        {phase === "uploading" && (
          <p role="status">Uploading image...</p>
        )}
        {phase === "cleaning" && <p role="status">Removing previous upload...</p>}
        {phase === "saving" && <p role="status">Saving product...</p>}
        {message && (
          <p className="text-green-600" role="status">
            {message}
          </p>
        )}
        {error && (
          <p className="text-red-500" role="alert">
            {error}
          </p>
        )}
        <button type="submit" disabled={isBusy}>
          {phase === "uploading"
            ? "Uploading image..."
            : phase === "saving"
              ? "Saving..."
              : product
                ? "Save changes"
                : "Add product"}
        </button>
      </form>
    </div>
  );
}