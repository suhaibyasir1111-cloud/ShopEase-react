"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput } from "../../lib/schemas/login";
import { useRouter } from "next/navigation";
import Link from "next/link";

function getCheckoutReturnTo() {
  const returnTo = new URLSearchParams(window.location.search).get("returnTo");
  return returnTo === "/cart" ? returnTo : null;
}

export default function LoginPage() {
  const [message, setMessage] = useState("");
  const { register, handleSubmit, setFocus, formState: { errors, isSubmitting } } = useForm<LoginInput>({
  resolver: zodResolver(loginSchema),
  defaultValues: { email: "", password: "" },
  });
  const router = useRouter();
  useEffect(() => {
    setFocus("email");
  }, [setFocus]);

  function navigateToRegister(event: MouseEvent<HTMLAnchorElement>) {
    const returnTo = getCheckoutReturnTo();
    if (!returnTo) return;
    event.preventDefault();
    router.push(`/register?returnTo=${encodeURIComponent(returnTo)}`);
  }

  async function handleLogin(loginData: LoginInput) {
  setMessage("");
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(loginData),
    });
    const data: unknown = await response.json();
    if (!response.ok) {
      const errorMessage =
        typeof data === "object" &&
        data !== null &&
        "message" in data &&
        typeof data.message === "string"
          ? data.message
          : "Invalid email or password.";
      setMessage(errorMessage);
      return;
    }
    if (
      typeof data !== "object" ||
      data === null ||
      !("user" in data) ||
      typeof data.user !== "object" ||
      data.user === null ||
      !("role" in data.user) ||
      (data.user.role !== "ADMIN" && data.user.role !== "USER")
    ) {
      setMessage("Unable to sign in right now. Please try again.");
      return;
    }
    const destination =
      getCheckoutReturnTo() ??
      (data.user.role === "ADMIN" ? "/admin/overview" : "/");
    router.push(destination);
    router.refresh();
  } catch {
    setMessage("Unable to sign in right now. Please try again.");
  }
  }

  return (
  <main className="flex min-h-screen items-center justify-center bg-gray-100 p-4">
    <form onSubmit={handleSubmit(handleLogin)} className="w-full max-w-sm rounded-lg bg-white p-6 shadow-lg sm:p-8">
      <h1 className="mb-6 text-center text-3xl font-bold">Login</h1>
      <label htmlFor="login-email" className="mb-1 block font-medium">Email</label>
      <input
        id="login-email"
        type="email"
        autoComplete="email"
        {...register("email")}
        className="mb-2 w-full rounded border p-3"
      />
      {errors.email && <p className="mb-3 text-sm text-red-600">{errors.email.message}</p>}

      <label htmlFor="login-password" className="mb-1 block font-medium">Password</label>
      <input
        id="login-password"
        type="password"
        autoComplete="current-password"
        {...register("password")}
        className="mb-2 w-full rounded border p-3"
      />
      {errors.password && <p className="mb-3 text-sm text-red-600">{errors.password.message}</p>}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded bg-blue-600 py-3 text-white hover:bg-blue-700 disabled:opacity-60"
      >
        {isSubmitting ? "Signing in..." : "Login"}
      </button>
      {message && <p role="alert" className="mt-4 rounded bg-red-50 p-3 text-sm text-red-700">{message}</p>}
      <p className="mt-5 text-center text-sm">
        Don&apos;t have an account?{" "}
        <Link
          href="/register"
          onClick={navigateToRegister}
          className="font-semibold text-blue-700 underline"
        >
          Register
        </Link>
      </p>
    </form>
  </main>
  );
}
