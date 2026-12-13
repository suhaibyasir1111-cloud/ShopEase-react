"use client";

import ProductForm from "@/app/admin/products/productForm";

export default function NewProductPage() {
  return (
    <div className="mx-auto max-w-2xl p-6">
      <h1 className="mb-6 text-3xl font-bold">Add New Product</h1>
      <ProductForm />
    </div>
  );
}
