"use client";

import React, { useState } from "react";
import Link from "next/link";
import * as LucideIcons from "lucide-react";
import {
  CheckCircle2,
  RotateCcw,
  Pencil,
  Trash2,
  Layers,
  ExternalLink,
} from "lucide-react";
import type { Debt } from "@/lib/types";
import styles from "./DebtCard.module.css";

interface Props {
  debt: Debt;
  onToggleStatus: (debt: Debt) => void;
  onSettleAllInstallments: (debt: Debt) => void;
  onEdit: (debt: Debt) => void;
  onDelete: (id: string) => void;
}

function CategoryIcon({ name, size = 20 }: { name: string; size?: number }) {
  const icons = LucideIcons as unknown as Record<
    string,
    React.ComponentType<{ size?: number; className?: string }>
  >;
  const Icon = icons[name];
  if (!Icon) return <LucideIcons.Tag size={size} />;
  return <Icon size={size} />;
}

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function DebtCard({
  debt,
  onToggleStatus,
  onSettleAllInstallments,
  onEdit,
  onDelete,
}: Props) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [confirmingSettleAll, setConfirmingSettleAll] = useState(false);

  const isPaid = debt.status === "QUITADA";
  const color = debt.category?.colorCode || "#8b5cf6";
  const info = debt.installmentInfo;

  return (
    <article
      className={`${styles.card} ${isPaid ? styles.cardPaid : ""}`}
      aria-label={`Dívida: ${debt.name}`}
    >
      <span
        className={styles.stripe}
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />

      <div className={styles.main}>
        <div
          className={styles.iconWrap}
          style={{ backgroundColor: `${color}18`, color }}
          aria-hidden="true"
        >
          <CategoryIcon name={debt.category?.iconRef || "Tag"} size={20} />
        </div>

        <div className={styles.info}>
          <div className={styles.titleRow}>
            <h3 className={styles.name}>{debt.name}</h3>
            {isPaid && (
              <span className={styles.paidBadge}>
                <CheckCircle2 size={12} />
                QUITADA
              </span>
            )}
          </div>

          {debt.description && (
            <p className={styles.description} title={debt.description}>
              {debt.description}
            </p>
          )}

          <div className={styles.metaRow}>
            <span
              className={styles.categoryBadge}
              style={{
                backgroundColor: `${color}1A`,
                color,
                borderColor: `${color}40`,
              }}
            >
              {debt.category?.name || "Sem Categoria"}
            </span>

            {info && (
              <span
                className={`${styles.installmentBadge} ${
                  isPaid ? styles.installmentBadgePaid : ""
                }`}
                title={`Vinculada à despesa parcelada "${info.expenseTitle}"`}
              >
                <Layers size={12} />
                {info.remainingCount > 0
                  ? `${info.paidCount}/${info.totalCount} pagas · Faltam ${info.remainingCount}`
                  : `${info.totalCount}/${info.totalCount} parcelas pagas`}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className={styles.rightSection}>
        <div
          className={`${styles.amount} ${isPaid ? styles.amountPaid : ""}`}
        >
          {formatCurrency(debt.amount)}
        </div>

        <div className={styles.actions}>
          {confirmingDelete ? (
            <div className={styles.confirmGroup}>
              <button
                type="button"
                className={styles.confirmYesBtn}
                onClick={() => {
                  setConfirmingDelete(false);
                  onDelete(debt.id);
                }}
              >
                Confirmar?
              </button>
              <button
                type="button"
                className={styles.confirmNoBtn}
                onClick={() => setConfirmingDelete(false)}
              >
                Cancelar
              </button>
            </div>
          ) : confirmingSettleAll && info ? (
            <div className={styles.confirmGroup}>
              <button
                type="button"
                className={styles.confirmSettleBtn}
                onClick={() => {
                  setConfirmingSettleAll(false);
                  onSettleAllInstallments(debt);
                }}
              >
                Quitar {info.remainingCount}?
              </button>
              <button
                type="button"
                className={styles.confirmNoBtn}
                onClick={() => setConfirmingSettleAll(false)}
              >
                Cancelar
              </button>
            </div>
          ) : (
            <>
              {info ? (
                info.remainingCount > 0 ? (
                  <button
                    type="button"
                    className={`${styles.toggleBtn} ${styles.settleBtn}`}
                    onClick={() => setConfirmingSettleAll(true)}
                    title="Marcar todas as parcelas restantes como pagas"
                  >
                    <CheckCircle2 size={14} />
                    <span>Quitar todas</span>
                  </button>
                ) : (
                  <Link
                    href="/expenses"
                    className={`${styles.toggleBtn} ${styles.reopenBtn}`}
                    title="Visualizar parcelas em Despesas"
                  >
                    <ExternalLink size={13} />
                    <span>Ver despesas</span>
                  </Link>
                )
              ) : (
                <button
                  type="button"
                  className={`${styles.toggleBtn} ${
                    isPaid ? styles.reopenBtn : styles.settleBtn
                  }`}
                  onClick={() => onToggleStatus(debt)}
                  title={isPaid ? "Reabrir dívida" : "Marcar como quitada"}
                >
                  {isPaid ? (
                    <>
                      <RotateCcw size={14} />
                      <span>Reabrir</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={14} />
                      <span>Quitar</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                className={`${styles.iconActionBtn} ${styles.editBtn}`}
                onClick={() => onEdit(debt)}
                aria-label={`Editar ${debt.name}`}
                title="Editar dívida"
              >
                <Pencil size={15} />
              </button>

              <button
                type="button"
                className={`${styles.iconActionBtn} ${styles.deleteBtn}`}
                onClick={() => setConfirmingDelete(true)}
                aria-label={`Excluir ${debt.name}`}
                title="Excluir dívida"
              >
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
