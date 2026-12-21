import { NextResponse } from "next/server";
import auth from "@/app/lib/auth";
import prisma from "@/app/lib/prisma";

const DAYS = 30;

export async function GET() {
  try {
    const user = await auth();
    if (!user) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }
    if (user.role !== "ADMIN") {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    const now = new Date();
    const fromDate = new Date(now);
    fromDate.setDate(now.getDate() - DAYS + 1);
    fromDate.setHours(0, 0, 0, 0);

    const [
      totalOrders,
      totalCustomers,
      totalProducts,
      paidOrders,
      pendingPayments,
      failedPayments,
      paidRevenue,
      lowStockProducts,
      outOfStockProducts,
    ] = await Promise.all([
      prisma.order.count(),
      prisma.user.count({ where: { role: "USER" } }),
      prisma.product.count(),
      prisma.order.count({
        where: { payment: { status: "PAID" } },
      }),
      prisma.payment.count({ where: { status: "PENDING" } }),
      prisma.payment.count({ where: { status: "FAILED" } }),
      prisma.payment.aggregate({
        where: { status: "PAID" },
        _sum: { amount: true },
      }),
      prisma.product.count({ where: { stock: { lt: 5, gt: 0 } } }),
      prisma.product.count({ where: { stock: 0 } }),
    ]);

    // COD revenue recognized on delivery (order fulfilled).
    const codRevenueResult = await prisma.order.aggregate({
      where: {
        payment: { method: "COD" },
        status: "DELIVERED",
      },
      _sum: { total: true },
    });
    const codRevenue = Number(codRevenueResult._sum.total ?? 0);

    const paidRevenueValue = Number(paidRevenue._sum.amount ?? 0);
    const totalRevenue = paidRevenueValue + codRevenue;

    // Sales over time: real orders in the last 30 days whose revenue counts.
    const recentOrders = await prisma.order.findMany({
      where: {
        createdAt: { gte: fromDate },
        OR: [
          { payment: { status: "PAID" } },
          {
            payment: { method: "COD" },
            status: "DELIVERED",
          },
        ],
      },
      include: {
        payment: { select: { method: true, status: true } },
      },
      orderBy: { createdAt: "asc" },
    });

    const salesByDate: Record<string, number> = {};
    for (let i = 0; i < DAYS; i++) {
      const d = new Date(now);
      d.setDate(now.getDate() - (DAYS - 1 - i));
      d.setHours(0, 0, 0, 0);
      salesByDate[d.toISOString().slice(0, 10)] = 0;
    }

    for (const order of recentOrders) {
      const day = order.createdAt.toISOString().slice(0, 10);
      if (Object.prototype.hasOwnProperty.call(salesByDate, day)) {
        salesByDate[day] += Number(order.total);
      }
    }

    const salesOverTime = Object.entries(salesByDate).map(([date, value]) => ({
      date,
      value,
    }));

    // Recent orders for the dashboard table.
    const recentOrderList = await prisma.order.findMany({
      include: {
        user: { select: { email: true } },
        payment: { select: { method: true, status: true } },
        _count: { select: { items: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 8,
    });

    return NextResponse.json({
      totals: {
        totalOrders,
        totalCustomers,
        totalProducts,
        paidOrders,
        pendingPayments,
        failedPayments,
        paidRevenue: paidRevenueValue,
        codRevenue,
        totalRevenue,
        lowStockProducts,
        outOfStockProducts,
      },
      salesOverTime,
      recentOrders: recentOrderList.map((o) => ({
        id: o.id,
        customer: o.user?.email ?? "—",
        total: Number(o.total),
        status: o.status,
        paymentMethod: o.payment?.method ?? "—",
        paymentStatus: o.payment?.status ?? "—",
        createdAt: o.createdAt,
        itemCount: o._count.items,
      })),
    });
  } catch {
    return NextResponse.json({ message: "Server error" }, { status: 500 });
  }
}
