import type { ReactNode } from "react";
import auth from "../lib/auth";
import { redirect } from "next/navigation";

import AdminSidebar from "@/components/admin-sidebar";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await auth();
  if (!user) {
    redirect("/login");
  }
  if (user.role !== "ADMIN") {
    redirect("/");
  }

  return <AdminSidebar>{children}</AdminSidebar>;
}
