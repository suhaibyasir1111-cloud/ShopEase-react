import prisma from "../../../lib/prisma";
import auth from "@/app/lib/auth";
import { NextResponse } from "next/server";

const allowedStatuses = new Set([
  "PENDING",
  "PROCESSING",
  "SHIPPED",
  "DELIVERED",
  "CANCELLED",
]);

const allowedPaymentStatuses = new Set([
  "PENDING",
  "PAID",
  "FAILED",
  "CANCELLED",
  "REFUNDED",
]);

export async function GET(request: Request) {
  try {
    const user = await auth();
    if (!user) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    if (user.role !== "ADMIN") {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") ?? "";
    const orderStatus = searchParams.get("orderStatus") ?? "";
    const paymentStatus = searchParams.get("paymentStatus") ?? "";
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const pageSize = Math.min(
      100,
      Math.max(1, Number(searchParams.get("pageSize")) || 20)
    );

    if (orderStatus && !allowedStatuses.has(orderStatus)) {
      return NextResponse.json(
        { message: "Invalid order status filter" },
        { status: 400 }
      );
    }
    if (paymentStatus && !allowedPaymentStatuses.has(paymentStatus)) {
      return NextResponse.json(
        { message: "Invalid payment status filter" },
        { status: 400 }
      );
    }

    const where: Record<string, unknown> = {};

    if (search) {
      where.OR = [
        { id: Number.isNaN(Number(search)) ? -1 : Number(search) },
        { user: { email: { contains: search, mode: "insensitive" } } },
        { shippingName: { contains: search, mode: "insensitive" } },
        { shippingPhone: { contains: search, mode: "insensitive" } },
        { shippingAddress: { contains: search, mode: "insensitive" } },
      ];
    }
    if (orderStatus) {
      where.status = orderStatus;
    }
    if (paymentStatus) {
      where.payment = { status: paymentStatus };
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          user: { select: { email: true } },
          payment: { select: { method: true, status: true } },
          items: { include: { product: { select: { title: true } } } },
          _count: { select: { items: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.order.count({ where }),
    ]);

    return NextResponse.json({
      orders,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    });
  } catch {
    return NextResponse.json({ message: "Server error" }, { status: 500 });
  }
}
