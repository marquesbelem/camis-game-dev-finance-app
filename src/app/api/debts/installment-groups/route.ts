import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isRateLimited, getClientIp } from "@/lib/rate-limit";
import { computeInstallmentInfo } from "@/lib/debts";
import type { InstallmentGroupSummary } from "@/lib/types";

// GET /api/debts/installment-groups — list all user installment groups with summary & linkedDebtId
export async function GET(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id");
    if (!userId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const ip = getClientIp(request);
    if (isRateLimited(`debts:groups:get:${userId}:${ip}`, { windowMs: 60000, max: 60 })) {
      return NextResponse.json(
        { error: "Muitas requisições. Tente novamente mais tarde." },
        { status: 429 }
      );
    }

    const [slips, linkedDebts] = await Promise.all([
      prisma.paymentSlip.findMany({
        where: {
          userId,
          isInstallment: true,
          installmentGroupId: { not: null },
        },
        include: {
          category: {
            select: {
              id: true,
              name: true,
              colorCode: true,
              iconRef: true,
            },
          },
        },
        orderBy: [{ installmentNumber: "asc" }, { dueDate: "asc" }],
      }),
      prisma.debt.findMany({
        where: {
          userId,
          installmentGroupId: { not: null },
        },
        select: {
          id: true,
          installmentGroupId: true,
        },
      }),
    ]);

    const linkedMap = new Map<string, string>();
    for (const d of linkedDebts) {
      if (d.installmentGroupId) {
        linkedMap.set(d.installmentGroupId, d.id);
      }
    }

    const grouped = new Map<string, typeof slips>();
    for (const s of slips) {
      if (!s.installmentGroupId) continue;
      const list = grouped.get(s.installmentGroupId) || [];
      list.push(s);
      grouped.set(s.installmentGroupId, list);
    }

    const summaries: InstallmentGroupSummary[] = [];
    for (const [groupId, groupSlips] of grouped.entries()) {
      const first = groupSlips[0];
      if (!first) continue;
      const { info } = computeInstallmentInfo(groupId, groupSlips);
      summaries.push({
        ...info,
        categoryId: first.categoryId,
        category: first.category,
        linkedDebtId: linkedMap.get(groupId) ?? null,
      });
    }

    summaries.sort((a, b) => a.expenseTitle.localeCompare(b.expenseTitle, "pt-BR"));

    return NextResponse.json(summaries);
  } catch (error) {
    console.error("[GET /api/debts/installment-groups]", error);
    return NextResponse.json(
      { error: "Falha ao carregar despesas parceladas" },
      { status: 500 }
    );
  }
}
