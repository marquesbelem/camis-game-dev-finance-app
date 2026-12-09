import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { isRateLimited, getClientIp } from "@/lib/rate-limit";
import { sanitizeInput } from "@/lib/security";
import { computeInstallmentInfo } from "@/lib/debts";

const VALID_STATUSES = new Set(["ATIVA", "QUITADA"]);

type RouteContext = { params: Promise<{ id: string }> };

// PUT /api/debts/[id] — partial/full update or settle all installments
export async function PUT(request: NextRequest, context: RouteContext) {
  try {
    const userId = request.headers.get("x-user-id");
    if (!userId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const ip = getClientIp(request);
    if (isRateLimited(`debts:id:put:${userId}:${ip}`, { windowMs: 60000, max: 30 })) {
      return NextResponse.json(
        { error: "Muitas requisições. Tente novamente mais tarde." },
        { status: 429 }
      );
    }

    const { id } = await context.params;
    const existing = await prisma.debt.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Dívida não encontrada" }, { status: 404 });
    }

    const body = await request.json();
    const {
      action,
      name,
      amount,
      categoryId,
      description,
      status,
      installmentGroupId,
    } = body as {
      action?: string;
      name?: string;
      amount?: number | string;
      categoryId?: string;
      description?: string | null;
      status?: string;
      installmentGroupId?: string | null;
    };

    // Action: settle all remaining installments of a linked debt
    if (action === "SETTLE_ALL_INSTALLMENTS") {
      if (!existing.installmentGroupId) {
        return NextResponse.json(
          { error: "Esta dívida não está vinculada a uma despesa parcelada." },
          { status: 400 }
        );
      }

      await prisma.paymentSlip.updateMany({
        where: {
          userId,
          isInstallment: true,
          installmentGroupId: existing.installmentGroupId,
          status: { not: "PAGO" },
        },
        data: { status: "PAGO" },
      });

      const slips = await prisma.paymentSlip.findMany({
        where: {
          userId,
          isInstallment: true,
          installmentGroupId: existing.installmentGroupId,
        },
        select: {
          title: true,
          amount: true,
          status: true,
          installmentNumber: true,
        },
        orderBy: [{ installmentNumber: "asc" }, { dueDate: "asc" }],
      });

      if (slips.length === 0) {
        const unlinked = await prisma.debt.update({
          where: { id },
          data: { installmentGroupId: null },
          include: {
            category: {
              select: { id: true, name: true, colorCode: true, iconRef: true },
            },
          },
        });
        return NextResponse.json({ ...unlinked, installmentInfo: null });
      }

      const { info, computedStatus, computedAmount } = computeInstallmentInfo(
        existing.installmentGroupId,
        slips
      );

      const updated = await prisma.debt.update({
        where: { id },
        data: {
          amount: computedAmount,
          status: computedStatus,
        },
        include: {
          category: {
            select: { id: true, name: true, colorCode: true, iconRef: true },
          },
        },
      });

      return NextResponse.json({ ...updated, installmentInfo: info });
    }

    const updateData: {
      name?: string;
      amount?: number;
      categoryId?: string;
      description?: string | null;
      status?: "ATIVA" | "QUITADA";
      installmentGroupId?: string | null;
    } = {};

    if (name !== undefined) {
      const sanitizedName = sanitizeInput(name);
      if (!sanitizedName || sanitizedName.length > 80) {
        return NextResponse.json(
          { error: "O nome da dívida é obrigatório e deve ter no máximo 80 caracteres." },
          { status: 400 }
        );
      }
      updateData.name = sanitizedName;
    }

    if (categoryId !== undefined) {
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
      updateData.categoryId = category.id;
    }

    if (description !== undefined) {
      if (description === null) {
        updateData.description = null;
      } else {
        const sanitizedDesc = sanitizeInput(description);
        if (sanitizedDesc.length > 60) {
          return NextResponse.json(
            { error: "A descrição deve ter no máximo 60 caracteres." },
            { status: 400 }
          );
        }
        updateData.description = sanitizedDesc.length > 0 ? sanitizedDesc : null;
      }
    }

    // Resolve target installmentGroupId
    let targetGroupId = existing.installmentGroupId;
    if (installmentGroupId !== undefined) {
      targetGroupId =
        typeof installmentGroupId === "string" && installmentGroupId.trim().length > 0
          ? installmentGroupId.trim()
          : null;
      updateData.installmentGroupId = targetGroupId;
    }

    if (targetGroupId) {
      if (targetGroupId !== existing.installmentGroupId) {
        const conflict = await prisma.debt.findFirst({
          where: {
            userId,
            installmentGroupId: targetGroupId,
            NOT: { id },
          },
        });
        if (conflict) {
          return NextResponse.json(
            { error: "Esta despesa parcelada já está associada a outra dívida." },
            { status: 409 }
          );
        }
      }

      const groupSlips = await prisma.paymentSlip.findMany({
        where: {
          userId,
          isInstallment: true,
          installmentGroupId: targetGroupId,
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
        targetGroupId,
        groupSlips
      );
      updateData.amount = computedAmount;
      updateData.status = computedStatus;

      const updated = await prisma.debt.update({
        where: { id },
        data: updateData,
        include: {
          category: {
            select: { id: true, name: true, colorCode: true, iconRef: true },
          },
        },
      });

      return NextResponse.json({ ...updated, installmentInfo: info });
    }

    // Manual mode (either never linked or explicitly unlinked via installmentGroupId: null)
    if (amount !== undefined) {
      const numericAmount =
        typeof amount === "string"
          ? parseFloat(amount.replace(",", "."))
          : Number(amount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return NextResponse.json(
          { error: "O valor da dívida deve ser um número maior que zero." },
          { status: 400 }
        );
      }
      updateData.amount = numericAmount;
    }

    if (status !== undefined) {
      if (!VALID_STATUSES.has(status)) {
        return NextResponse.json(
          { error: "Status inválido. Use ATIVA ou QUITADA." },
          { status: 400 }
        );
      }
      updateData.status = status as "ATIVA" | "QUITADA";
    }

    const updated = await prisma.debt.update({
      where: { id },
      data: updateData,
      include: {
        category: {
          select: { id: true, name: true, colorCode: true, iconRef: true },
        },
      },
    });

    return NextResponse.json({ ...updated, installmentInfo: null });
  } catch (error) {
    console.error("[PUT /api/debts/[id]]", error);
    return NextResponse.json({ error: "Falha ao atualizar dívida" }, { status: 500 });
  }
}

// DELETE /api/debts/[id]
export async function DELETE(request: NextRequest, context: RouteContext) {
  try {
    const userId = request.headers.get("x-user-id");
    if (!userId) {
      return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
    }

    const ip = getClientIp(request);
    if (isRateLimited(`debts:id:delete:${userId}:${ip}`, { windowMs: 60000, max: 30 })) {
      return NextResponse.json(
        { error: "Muitas requisições. Tente novamente mais tarde." },
        { status: 429 }
      );
    }

    const { id } = await context.params;
    const existing = await prisma.debt.findFirst({
      where: { id, userId },
    });
    if (!existing) {
      return NextResponse.json({ error: "Dívida não encontrada" }, { status: 404 });
    }

    await prisma.debt.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[DELETE /api/debts/[id]]", error);
    return NextResponse.json({ error: "Falha ao excluir dívida" }, { status: 500 });
  }
}
