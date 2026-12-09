import { prisma } from "@/lib/prisma";
import type { DebtInstallmentInfo, DebtStatusType } from "@/lib/types";

export function roundCurrency(val: number): number {
  return Math.round(val * 100) / 100;
}

export interface InstallmentSlipInput {
  title: string;
  amount: number;
  status: string;
  installmentNumber?: number | null;
}

export function computeInstallmentInfo(
  groupId: string,
  slips: InstallmentSlipInput[]
): {
  info: DebtInstallmentInfo;
  computedStatus: DebtStatusType;
  computedAmount: number;
} {
  const totalCount = slips.length;
  const paidSlips = slips.filter((s) => s.status === "PAGO");
  const unpaidSlips = slips.filter((s) => s.status !== "PAGO");

  const paidCount = paidSlips.length;
  const remainingCount = unpaidSlips.length;

  const paidAmount = roundCurrency(
    paidSlips.reduce((acc, s) => acc + s.amount, 0)
  );
  const remainingAmount = roundCurrency(
    unpaidSlips.reduce((acc, s) => acc + s.amount, 0)
  );
  const totalAmount = roundCurrency(paidAmount + remainingAmount);

  const computedStatus: DebtStatusType =
    remainingCount === 0 ? "QUITADA" : "ATIVA";
  const computedAmount =
    remainingCount === 0 ? totalAmount : remainingAmount;

  const expenseTitle = slips[0]?.title || "Despesa Parcelada";

  return {
    info: {
      installmentGroupId: groupId,
      expenseTitle,
      totalCount,
      paidCount,
      remainingCount,
      paidAmount,
      remainingAmount,
      totalAmount,
    },
    computedStatus,
    computedAmount,
  };
}

export async function syncLinkedDebtForGroup(
  userId: string,
  installmentGroupId: string
): Promise<void> {
  const debt = await prisma.debt.findFirst({
    where: { userId, installmentGroupId },
  });
  if (!debt) return;

  const slips = await prisma.paymentSlip.findMany({
    where: {
      userId,
      isInstallment: true,
      installmentGroupId,
    },
    select: {
      title: true,
      amount: true,
      status: true,
      installmentNumber: true,
    },
    orderBy: { installmentNumber: "asc" },
  });

  if (slips.length === 0) {
    // Unlink automatically while keeping last known amount and status
    await prisma.debt.update({
      where: { id: debt.id },
      data: { installmentGroupId: null },
    });
    return;
  }

  const { computedStatus, computedAmount } = computeInstallmentInfo(
    installmentGroupId,
    slips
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
}
