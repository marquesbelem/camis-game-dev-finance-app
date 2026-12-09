"use client";

import React, { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  X,
  DollarSign,
  Tag,
  FileText,
  HandCoins,
  CheckCircle2,
  Flame,
  Layers,
} from "lucide-react";
import type {
  Category,
  Debt,
  DebtStatusType,
  InstallmentGroupSummary,
} from "@/lib/types";
import styles from "./DebtFormModal.module.css";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSave: (debt: Debt, isEdit: boolean) => void;
  categories: Category[];
  installmentGroups: InstallmentGroupSummary[];
  editingDebt?: Debt | null;
}

const emptySubscribe = () => () => {};

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function DebtFormModal({
  isOpen,
  onClose,
  onSave,
  categories,
  installmentGroups,
  editingDebt,
}: Props) {
  const defaultCat =
    categories.find((c) => c.name === "Sem Categoria") || categories[0];

  const [installmentGroupId, setInstallmentGroupId] = useState(
    () => editingDebt?.installmentGroupId ?? ""
  );
  const [name, setName] = useState(() => editingDebt?.name ?? "");
  const [amount, setAmount] = useState(() =>
    editingDebt ? String(editingDebt.amount).replace(".", ",") : ""
  );
  const [categoryId, setCategoryId] = useState(
    () => editingDebt?.categoryId ?? defaultCat?.id ?? ""
  );
  const [description, setDescription] = useState(
    () => editingDebt?.description ?? ""
  );
  const [status, setStatus] = useState<DebtStatusType>(
    () => editingDebt?.status ?? "ATIVA"
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = setTimeout(() => {
      nameInputRef.current?.focus();
    }, 60);

    return () => clearTimeout(focusTimer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen || !mounted) return null;

  const selectedGroup = installmentGroupId
    ? installmentGroups.find((g) => g.installmentGroupId === installmentGroupId) ??
      null
    : null;
  const isLinked = Boolean(installmentGroupId);

  function handleGroupChange(newGroupId: string) {
    setInstallmentGroupId(newGroupId);
    if (newGroupId) {
      const grp = installmentGroups.find(
        (g) => g.installmentGroupId === newGroupId
      );
      if (grp) {
        setName(grp.expenseTitle);
        setCategoryId(grp.categoryId);
      }
    } else if (!amount && selectedGroup) {
      const fallbackAmt =
        selectedGroup.remainingCount > 0
          ? selectedGroup.remainingAmount
          : selectedGroup.totalAmount;
      setAmount(String(fallbackAmt).replace(".", ","));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError("Informe o nome da dívida.");
      return;
    }

    let parsedAmount: number | undefined;
    if (!isLinked) {
      const num = parseFloat(amount.replace(/\s+/g, "").replace(",", "."));
      if (!Number.isFinite(num) || num <= 0) {
        setError("Informe um valor válido maior que zero.");
        return;
      }
      parsedAmount = num;
    }

    if (!categoryId) {
      setError("Selecione uma categoria.");
      return;
    }

    if (description.trim().length > 60) {
      setError("A descrição deve ter no máximo 60 caracteres.");
      return;
    }

    setLoading(true);
    try {
      const isEdit = Boolean(editingDebt);
      const url = isEdit ? `/api/debts/${editingDebt!.id}` : "/api/debts";
      const method = isEdit ? "PUT" : "POST";

      const payload: Record<string, unknown> = {
        name: trimmedName,
        categoryId,
        description: description.trim() || null,
        installmentGroupId: isLinked ? installmentGroupId : null,
      };

      if (!isLinked) {
        payload.amount = parsedAmount;
        payload.status = isEdit ? status : "ATIVA";
      }

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Não foi possível salvar a dívida.");
        return;
      }

      onSave(data as Debt, isEdit);
      onClose();
    } catch {
      setError("Erro de conexão ao salvar dívida.");
    } finally {
      setLoading(false);
    }
  }

  const portalTarget = document.getElementById("portal-root") || document.body;

  const previewAmount = selectedGroup
    ? selectedGroup.remainingCount > 0
      ? selectedGroup.remainingAmount
      : selectedGroup.totalAmount
    : editingDebt?.amount ?? 0;

  return createPortal(
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="debt-modal-title"
    >
      <div className={styles.modal}>
        <header className={styles.header}>
          <div className={styles.headerTitleGroup}>
            <span className={styles.headerIcon} aria-hidden="true">
              <HandCoins size={20} />
            </span>
            <div>
              <h2 id="debt-modal-title" className={styles.title}>
                {editingDebt ? "Editar Dívida" : "Nova Dívida"}
              </h2>
              <p className={styles.subtitle}>
                Sem vínculo com data — acompanhe o saldo até quitar
              </p>
            </div>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Fechar modal"
          >
            <X size={18} />
          </button>
        </header>

        <form onSubmit={handleSubmit} className={styles.form}>
          {error && (
            <div className={styles.errorBanner} role="alert">
              {error}
            </div>
          )}

          {/* Optional installment group association */}
          <div className={styles.field}>
            <label htmlFor="debt-installment-group" className={styles.label}>
              <Layers size={15} />
              <span>Associar a despesa parcelada (opcional)</span>
            </label>
            <select
              id="debt-installment-group"
              value={installmentGroupId}
              onChange={(e) => handleGroupChange(e.target.value)}
            >
              <option value="">Nenhuma — valor manual</option>
              {installmentGroups.map((g) => {
                const isTakenByOther = Boolean(
                  g.linkedDebtId && g.linkedDebtId !== editingDebt?.id
                );
                const summaryText =
                  g.remainingCount > 0
                    ? `Faltam ${g.remainingCount}/${g.totalCount} (${formatCurrency(
                        g.remainingAmount
                      )})`
                    : `Quitada ${g.totalCount}/${g.totalCount} (${formatCurrency(
                        g.totalAmount
                      )})`;
                return (
                  <option
                    key={g.installmentGroupId}
                    value={g.installmentGroupId}
                    disabled={isTakenByOther}
                  >
                    {g.expenseTitle} — {summaryText}
                    {isTakenByOther ? " [Já associada]" : ""}
                  </option>
                );
              })}
            </select>
          </div>

          <div className={styles.field}>
            <label htmlFor="debt-name" className={styles.label}>
              <HandCoins size={15} />
              <span>Nome *</span>
            </label>
            <input
              ref={nameInputRef}
              id="debt-name"
              type="text"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Cartão Nubank, Empréstimo Banco..."
              required
            />
          </div>

          <div className={styles.rowTwo}>
            <div className={styles.field}>
              <label htmlFor="debt-amount" className={styles.label}>
                <DollarSign size={15} />
                <span>{isLinked ? "Valor Automático" : "Valor (R$) *"}</span>
              </label>

              {isLinked ? (
                <div className={styles.autoAmountBox}>
                  <span className={styles.autoAmountValue}>
                    {formatCurrency(previewAmount)}
                  </span>
                  {selectedGroup && (
                    <span className={styles.autoAmountHint}>
                      {selectedGroup.remainingCount > 0
                        ? `${selectedGroup.remainingCount} de ${selectedGroup.totalCount} parcelas restantes (${selectedGroup.paidCount} pagas)`
                        : `Todas as ${selectedGroup.totalCount} parcelas pagas`}
                    </span>
                  )}
                </div>
              ) : (
                <input
                  id="debt-amount"
                  type="text"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0,00"
                  required
                />
              )}
            </div>

            <div className={styles.field}>
              <label htmlFor="debt-category" className={styles.label}>
                <Tag size={15} />
                <span>Categoria *</span>
              </label>
              <select
                id="debt-category"
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                required
              >
                <option value="" disabled>
                  Selecione...
                </option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className={styles.field}>
            <div className={styles.labelBetween}>
              <label htmlFor="debt-description" className={styles.label}>
                <FileText size={15} />
                <span>Descrição curta</span>
              </label>
              <span
                className={`${styles.charCounter} ${
                  description.length >= 55 ? styles.charCounterWarn : ""
                }`}
              >
                {description.length}/60
              </span>
            </div>
            <input
              id="debt-description"
              type="text"
              maxLength={60}
              value={description}
              onChange={(e) => setDescription(e.target.value.slice(0, 60))}
              placeholder="Opcional — ex: Renegociação cartão, empréstimo..."
            />
          </div>

          {editingDebt && !isLinked && (
            <div className={styles.field}>
              <span className={styles.labelText}>Status</span>
              <div
                className={styles.statusToggle}
                role="group"
                aria-label="Status da dívida"
              >
                <button
                  type="button"
                  className={`${styles.statusOption} ${
                    status === "ATIVA" ? styles.statusActiveSelected : ""
                  }`}
                  onClick={() => setStatus("ATIVA")}
                >
                  <Flame size={15} />
                  Ativa
                </button>
                <button
                  type="button"
                  className={`${styles.statusOption} ${
                    status === "QUITADA" ? styles.statusPaidSelected : ""
                  }`}
                  onClick={() => setStatus("QUITADA")}
                >
                  <CheckCircle2 size={15} />
                  Quitada
                </button>
              </div>
            </div>
          )}

          <div className={styles.actions}>
            <button
              type="button"
              className={styles.cancelBtn}
              onClick={onClose}
              disabled={loading}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className={styles.submitBtn}
              disabled={loading}
            >
              {loading
                ? "Salvando..."
                : editingDebt
                  ? "Salvar alterações"
                  : "Cadastrar dívida"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    portalTarget
  );
}
