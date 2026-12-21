import { NextResponse } from "next/server";
import auth from "@/app/lib/auth";
import prisma from "@/app/lib/prisma";

export async function GET(request: Request) {
  try {
    const user = await auth();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
    if (user.role !== "ADMIN") {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") ?? "";
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize")) || 20));

    const where: Record<string, unknown> = {
      role: "USER",
    };
    if (search) {
      where.OR = [
        { email: { contains: search, mode: "insensitive" } },
        { id: Number.isNaN(Number(search)) ? -1 : Number(search) },
      ];
    }

    const [customers, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          role: true,
          _count: { select: { orders: true } },
          orders: {
            select: { total: true, payment: { select: { status: true } } },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { id: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.user.count({ where }),
    ]);

    const items = customers.map((customer) => {
      const paidOrders = customer.orders.filter(
        (o) => o.payment?.status === "PAID"
      );
      const totalOrderValue = paidOrders.reduce(
        (sum, o) => sum + Number(o.total),
        0
      );
      return {
        id: customer.id,
        email: customer.email,
        role: customer.role,
        orderCount: customer._count.orders,
        totalOrderValue,
      };
    });

    return NextResponse.json({
      customers: items,
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    });
  } catch {
    return NextResponse.json(
      { error: "Customers could not be loaded." },
      { status: 500 }
    );
  }
}
