"use client";
import type { FormEvent, MouseEvent } from "react";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

function getCheckoutReturnTo() {
  const returnTo = new URLSearchParams(window.location.search).get("returnTo");
  return returnTo === "/cart" ? returnTo : null;
}

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [signInRequired, setSignInRequired] = useState(false);
  const router = useRouter();

  function navigateToLogin(event: MouseEvent<HTMLAnchorElement>) {
    const returnTo = getCheckoutReturnTo();
    if (!returnTo) return;
    event.preventDefault();
    router.push(`/login?returnTo=${encodeURIComponent(returnTo)}`);
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setSignInRequired(false);
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data: unknown = await response.json();
      if (!response.ok) {
        const errorMessage =
          typeof data === "object" &&
          data !== null &&
          "message" in data &&
          typeof data.message === "string"
            ? data.message
            : "Unable to register. Please try again.";
        setMessage(errorMessage);
        return;
      }

      const returnTo = getCheckoutReturnTo();
      if (!returnTo) {
        router.push("/login");
        return;
      }

      try {
        const loginResponse = await fetch("/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, password }),
        });
        if (loginResponse.ok) {
          router.replace(returnTo);
          router.refresh();
          return;
        }
        setSignInRequired(true);
      } catch {
        setSignInRequired(true);
      }

      setMessage(
        "Your account was created, but automatic sign-in failed. Use Login to continue to checkout."
      );
    } catch {
      setMessage("Unable to register right now. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <form
        onSubmit={handleRegister}
        className="w-full max-w-md rounded-lg border bg-white p-6 shadow sm:p-8"
      >
        <h1 className="mb-6 text-center text-3xl font-bold">Register</h1>
        <label htmlFor="register-email" className="mb-1 block font-medium">Email</label>
        <input
          id="register-email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="mb-4 w-full rounded border p-3"
        />
        <label htmlFor="register-password" className="mb-1 block font-medium">Password</label>
        <input
          id="register-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={72}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="mb-2 w-full rounded border p-3"
        />
        <p className="mb-5 text-sm text-gray-600">Use at least 8 characters. Passwords are limited to bcrypt&apos;s supported length.</p>
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded bg-blue-600 py-3 text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {isSubmitting ? "Creating account..." : "Register"}
        </button>
        {message && (
          <p
            role={signInRequired ? "status" : "alert"}
            className={`mt-4 rounded p-3 text-sm ${
              signInRequired
                ? "bg-green-50 text-green-800"
                : "bg-red-50 text-red-700"
            }`}
          >
            {message}
          </p>
        )}
        <p className="mt-5 text-center text-sm">
          Already have an account?{" "}
          <Link
            href="/login"
            onClick={navigateToLogin}
            className="font-semibold text-blue-700 underline"
          >
            Login
          </Link>
        </p>
      </form>
    </main>
  );
}