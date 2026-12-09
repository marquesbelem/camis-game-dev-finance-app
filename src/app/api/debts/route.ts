import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isRateLimited, getClientIp } from "@/lib/rate-limit";
import { sanitizeInput } from "@/lib/security";
import { computeInstallmentInfo } from "@/lib/debts";

const VALID_STATUSES = new Set(["ATIVA", "QUITADA"]);

// GET /api/debts — list all user debts (auto-syncing linked installment groups)
export async function GET(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id");
    if (!userId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const ip = getClientIp(request);
    if (isRateLimited(`debts:get:${userId}:${ip}`, { windowMs: 60000, max: 60 })) {
      return NextResponse.json(
        { error: "Muitas requisições. Tente novamente mais tarde." },
        { status: 429 }
      );
    }

    const debts = await prisma.debt.findMany({
      where: { userId },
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
      orderBy: { createdAt: "desc" },
    });

    const groupIds = debts
      .map((d) => d.installmentGroupId)
      .filter((id): id is string => Boolean(id));

    if (groupIds.length === 0) {
      return NextResponse.json(
        debts.map((d) => ({ ...d, installmentInfo: null }))
      );
    }

    const allSlips = await prisma.paymentSlip.findMany({
      where: {
        userId,
        isInstallment: true,
        installmentGroupId: { in: groupIds },
      },
      select: {
        title: true,
        amount: true,
        status: true,
        installmentNumber: true,
        installmentGroupId: true,
      },
      orderBy: [{ installmentNumber: "asc" }, { dueDate: "asc" }],
    });

    const slipsByGroup = new Map<string, typeof allSlips>();
    for (const s of allSlips) {
      if (!s.installmentGroupId) continue;
      const list = slipsByGroup.get(s.installmentGroupId) || [];
      list.push(s);
      slipsByGroup.set(s.installmentGroupId, list);
    }

    const enriched = await Promise.all(
      debts.map(async (debt) => {
        if (!debt.installmentGroupId) {
          return { ...debt, installmentInfo: null };
        }

        const groupSlips = slipsByGroup.get(debt.installmentGroupId) || [];
        if (groupSlips.length === 0) {
          // All installments were deleted — unlink while preserving last known amount & status
          const unlinked = await prisma.debt.update({
            where: { id: debt.id },
            data: { installmentGroupId: null },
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
          });
          return { ...unlinked, installmentInfo: null };
        }

        const { info, computedStatus, computedAmount } = computeInstallmentInfo(
          debt.installmentGroupId,
          groupSlips
        );

        if (debt.amount !== computedAmount || debt.status !== computedStatus) {
          await prisma.debt.update({
            where: { id: debt.id },
            data: {
              amount: computedAmount,
              status: computedStatus,
            },
          });
        }

        return {
          ...debt,
          amount: computedAmount,
          status: computedStatus,
          installmentInfo: info,
        };
      })
    );

    return NextResponse.json(enriched);
  } catch (error) {
    console.error("[GET /api/debts]", error);
    return NextResponse.json({ error: "Falha ao carregar dívidas" }, { status: 500 });
  }
}

// POST /api/debts — create a new debt (manual or linked to an installment group)
export async function POST(request: NextRequest) {
  try {
    const userId = request.headers.get("x-user-id");
    if (!userId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const ip = getClientIp(request);
    if (isRateLimited(`debts:post:${userId}:${ip}`, { windowMs: 60000, max: 30 })) {
      return NextResponse.json(
        { error: "Muitas requisições. Tente novamente mais tarde." },
        { status: 429 }
      );
    }

    const body = await request.json();
    const { name, amount, categoryId, description, status, installmentGroupId } =
      body as {
        name?: string;
        amount?: number | string;
        categoryId?: string;
        description?: string | null;
        status?: string;
        installmentGroupId?: string | null;
      };

    const sanitizedName = sanitizeInput(name);
    if (!sanitizedName || sanitizedName.length > 80) {
      return NextResponse.json(
        { error: "O nome da dívida é obrigatório e deve ter no máximo 80 caracteres." },
        { status: 400 }
      );
    }

    if (!categoryId || typeof categoryId !== "string") {
      return NextResponse.json(
        { error: "A categoria é obrigatória." },
        { status: 400 }
      );
    }

    const category = await prisma.category.findFirst({
      where: {
        id: categoryId,
        OR: [{ userId }, { userId: null }],
      },
    });
    if (!category) {
      return NextResponse.json(
        { error: "Categoria não encontrada ou não autorizada." },
        { status: 404 }
      );
    }

    let finalDescription: string | null = null;
    if (description !== undefined && description !== null) {
      const sanitizedDesc = sanitizeInput(description);
      if (sanitizedDesc.length > 60) {
        return NextResponse.json(
          { error: "A descrição deve ter no máximo 60 caracteres." },
          { status: 400 }
        );
      }
      finalDescription = sanitizedDesc.length > 0 ? sanitizedDesc : null;
    }

    const cleanGroupId =
      typeof installmentGroupId === "string" && installmentGroupId.trim().length > 0
        ? installmentGroupId.trim()
        : null;

    if (cleanGroupId) {
      const existingLink = await prisma.debt.findFirst({
        where: { userId, installmentGroupId: cleanGroupId },
      });
      if (existingLink) {
        return NextResponse.json(
          { error: "Esta despesa parcelada já está associada a outra dívida." },
          { status: 409 }
        );
      }

      const groupSlips = await prisma.paymentSlip.findMany({
        where: {
          userId,
          isInstallment: true,
          installmentGroupId: cleanGroupId,
        },
        select: {
          title: true,
          amount: true,
          status: true,
          installmentNumber: true,
        },
        orderBy: [{ installmentNumber: "asc" }, { dueDate: "asc" }],
      });

      if (groupSlips.length === 0) {
        return NextResponse.json(
          { error: "Despesa parcelada não encontrada." },
          { status: 404 }
        );
      }

      const { info, computedStatus, computedAmount } = computeInstallmentInfo(
        cleanGroupId,
        groupSlips
      );

      const created = await prisma.debt.create({
        data: {
          name: sanitizedName,
          amount: computedAmount,
          description: finalDescription,
          status: computedStatus,
          installmentGroupId: cleanGroupId,
          categoryId: category.id,
          userId,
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
      });

      return NextResponse.json(
        { ...created, installmentInfo: info },
        { status: 201 }
      );
    }

    const numericAmount =
      typeof amount === "string" ? parseFloat(amount.replace(",", ".")) : Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return NextResponse.json(
        { error: "O valor da dívida deve ser um número maior que zero." },
        { status: 400 }
      );
    }

    const finalStatus =
      status && VALID_STATUSES.has(status) ? (status as "ATIVA" | "QUITADA") : "ATIVA";

    const created = await prisma.debt.create({
      data: {
        name: sanitizedName,
        amount: numericAmount,
        description: finalDescription,
        status: finalStatus,
        installmentGroupId: null,
        categoryId: category.id,
        userId,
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
    });

    return NextResponse.json(
      { ...created, installmentInfo: null },
      { status: 201 }
    );
  } catch (error) {
    console.error("[POST /api/debts]", error);
    return NextResponse.json({ error: "Falha ao criar dívida" }, { status: 500 });
  }
}
