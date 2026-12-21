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
    const filter = searchParams.get("filter") ?? "all"; // all | low-stock | out-of-stock | in-stock
    const page = Math.max(1, Number(searchParams.get("page")) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(searchParams.get("pageSize")) || 20));

    const where: Record<string, unknown> = {};
    if (search) {
      where.OR = [
        { title: { contains: search, mode: "insensitive" } },
        { category: { contains: search, mode: "insensitive" } },
        { id: Number.isNaN(Number(search)) ? -1 : Number(search) },
      ];
    }

    const [products] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          stockReservations: {
            where: { status: "ACTIVE" },
            select: { quantity: true },
          },
          _count: { select: { orderItems: true } },
        },
        orderBy: { id: "asc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.product.count({ where }),
    ]);

    const allowed = new Set(["all", "low-stock", "out-of-stock", "in-stock"]);
    if (!allowed.has(filter)) {
      return NextResponse.json({ error: "Invalid filter." }, { status: 400 });
    }

    const items = products
      .map((product) => {
        const reserved = product.stockReservations.reduce(
          (sum, r) => sum + r.quantity,
          0
        );
        const available = Math.max(0, Number(product.stock) - reserved);
        let status: string;
        if (Number(product.stock) === 0) status = "out-of-stock";
        else if (Number(product.stock) < 5) status = "low-stock";
        else status = "in-stock";
        if (filter !== "all" && status !== filter) return null;
        return {
          id: product.id,
          title: product.title,
          category: product.category,
          stock: Number(product.stock),
          reserved,
          available,
          status,
        };
      })
      .filter(Boolean);

    return NextResponse.json({
      inventory: items,
      page,
      pageSize,
      total: items.length,
      totalPages: Math.ceil(items.length / pageSize),
    });
  } catch {
    return NextResponse.json(
      { error: "Inventory could not be loaded." },
      { status: 500 }
    );
  }
}
