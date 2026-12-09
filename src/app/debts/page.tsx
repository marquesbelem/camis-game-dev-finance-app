"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  HandCoins,
  Plus,
  ChevronDown,
  Flame,
  CheckCircle2,
  ArrowUpDown,
} from "lucide-react";
import DebtCard from "@/components/Debts/DebtCard";
import DebtFormModal from "@/components/Debts/DebtFormModal";
import { BattleSlash } from "@/components/MonsterBattle/MonsterCard";
import Celebration, { useToasts } from "@/components/Achievements/Celebration";
import { playSound } from "@/lib/sounds";
import type { Category, Debt, InstallmentGroupSummary } from "@/lib/types";
import styles from "./page.module.css";

type StatusFilter = "ALL" | "ATIVA" | "QUITADA";
type SortOption = "ATIVAS_FIRST" | "AMOUNT_DESC" | "AMOUNT_ASC" | "NAME_ASC";

function formatCurrency(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function DebtsPage() {
  const [debts, setDebts] = useState<Debt[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [installmentGroups, setInstallmentGroups] = useState<
    InstallmentGroupSummary[]
  >([]);
  const [loading, setLoading] = useState(true);

  // Filters & sorting
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL");
  const [filterCategoryIds, setFilterCategoryIds] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<SortOption>("ATIVAS_FIRST");

  // Category multi-select dropdown
  const [isCatDropdownOpen, setIsCatDropdownOpen] = useState(false);
  const catDropdownRef = useRef<HTMLDivElement>(null);

  // Modal & celebration states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<Debt | null>(null);
  const [slashAmount, setSlashAmount] = useState<number | null>(null);

  const { toasts, dismissToast, addToast } = useToasts();

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        catDropdownRef.current &&
        !catDropdownRef.current.contains(event.target as Node)
      ) {
        setIsCatDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [debtsRes, catsRes, groupsRes] = await Promise.all([
          fetch("/api/debts"),
          fetch("/api/categories"),
          fetch("/api/debts/installment-groups"),
        ]);
        if (!active) return;
        if (debtsRes.ok) {
          const debtsData = await debtsRes.json();
          setDebts(Array.isArray(debtsData) ? debtsData : []);
        }
        if (catsRes.ok) {
          const catsData = await catsRes.json();
          setCategories(Array.isArray(catsData) ? catsData : []);
        }
        if (groupsRes.ok) {
          const groupsData = await groupsRes.json();
          setInstallmentGroups(Array.isArray(groupsData) ? groupsData : []);
        }
      } catch (err) {
        console.error("Erro ao carregar dívidas:", err);
        if (active) {
          addToast({
            title: "Erro",
            message: "Não foi possível carregar suas dívidas.",
            type: "danger",
          });
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [addToast]);

  async function refreshInstallmentGroups() {
    try {
      const res = await fetch("/api/debts/installment-groups");
      if (res.ok) {
        const data = await res.json();
        setInstallmentGroups(Array.isArray(data) ? data : []);
      }
    } catch {
      // ignore silent refresh failure
    }
  }

  function toggleCategory(id: string) {
    setFilterCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]
    );
  }

  function clearFilters() {
    setStatusFilter("ALL");
    setFilterCategoryIds([]);
  }

  async function handleToggleStatus(debt: Debt) {
    const nextStatus = debt.status === "ATIVA" ? "QUITADA" : "ATIVA";

    // Optimistic update
    setDebts((prev) =>
      prev.map((d) => (d.id === debt.id ? { ...d, status: nextStatus } : d))
    );

    if (nextStatus === "QUITADA") {
      playSound("paid");
      setSlashAmount(debt.amount);
      addToast({
        title: "Dívida Quitada! ⚔️",
        message: `"${debt.name}" foi marcada como quitada.`,
        type: "success",
      });
    } else {
      playSound("toast_info");
    }

    try {
      const res = await fetch(`/api/debts/${debt.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });

      if (!res.ok) {
        throw new Error("Falha ao atualizar status");
      }

      const updated: Debt = await res.json();
      setDebts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));
    } catch {
      // Revert optimistic update
      setDebts((prev) =>
        prev.map((d) => (d.id === debt.id ? { ...d, status: debt.status } : d))
      );
      addToast({
        title: "Erro",
        message: "Não foi possível atualizar o status da dívida.",
        type: "danger",
      });
    }
  }

  async function handleSettleAllInstallments(debt: Debt) {
    try {
      const res = await fetch(`/api/debts/${debt.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "SETTLE_ALL_INSTALLMENTS" }),
      });

      if (!res.ok) {
        throw new Error("Falha ao quitar parcelas");
      }

      const updated: Debt = await res.json();
      setDebts((prev) => prev.map((d) => (d.id === updated.id ? updated : d)));

      playSound("paid");
      setSlashAmount(debt.installmentInfo?.remainingAmount ?? debt.amount);
      addToast({
        title: "Parcelas Quitadas! ⚔️",
        message: `Todas as parcelas de "${debt.name}" foram marcadas como pagas.`,
        type: "success",
      });
      refreshInstallmentGroups();
    } catch {
      addToast({
        title: "Erro",
        message: "Não foi possível quitar as parcelas desta dívida.",
        type: "danger",
      });
    }
  }

  async function handleDelete(id: string) {
    const previous = debts;
    setDebts((prev) => prev.filter((d) => d.id !== id));

    try {
      const res = await fetch(`/api/debts/${id}`, { method: "DELETE" });
      if (!res.ok) {
        throw new Error("Falha ao excluir dívida");
      }
      addToast({
        title: "Dívida excluída",
        message: "Registro removido com sucesso.",
        type: "info",
      });
      refreshInstallmentGroups();
    } catch {
      setDebts(previous);
      addToast({
        title: "Erro",
        message: "Não foi possível excluir a dívida.",
        type: "danger",
      });
    }
  }

  function handleSave(saved: Debt, isEdit: boolean) {
    setDebts((prev) => {
      if (isEdit) {
        return prev.map((d) => (d.id === saved.id ? saved : d));
      }
      return [saved, ...prev];
    });

    if (
      (isEdit && editingDebt?.status === "ATIVA" && saved.status === "QUITADA") ||
      (!isEdit && saved.status === "QUITADA")
    ) {
      playSound("paid");
      setSlashAmount(saved.amount);
      addToast({
        title: "Dívida Quitada! ⚔️",
        message: `"${saved.name}" foi marcada como quitada.`,
        type: "success",
      });
    } else {
      addToast({
        title: isEdit ? "Dívida atualizada" : "Dívida cadastrada",
        message: saved.name,
        type: "success",
      });
    }
    refreshInstallmentGroups();
  }

  // Summary calculations
  const summary = useMemo(() => {
    let activeTotal = 0;
    let activeCount = 0;
    let paidTotal = 0;
    let paidCount = 0;

    for (const d of debts) {
      if (d.installmentInfo) {
        activeTotal += d.installmentInfo.remainingAmount;
        paidTotal += d.installmentInfo.paidAmount;
      } else if (d.status === "QUITADA") {
        paidTotal += d.amount;
      } else {
        activeTotal += d.amount;
      }

      if (d.status === "QUITADA") {
        paidCount += 1;
      } else {
        activeCount += 1;
      }
    }

    const grandTotal = activeTotal + paidTotal;
    const progressPct = grandTotal > 0 ? Math.round((paidTotal / grandTotal) * 100) : 0;

    return {
      activeTotal,
      activeCount,
      paidTotal,
      paidCount,
      progressPct,
    };
  }, [debts]);

  // Filtered and sorted debts
  const filteredAndSorted = useMemo(() => {
    let result = [...debts];

    if (statusFilter !== "ALL") {
      result = result.filter((d) => d.status === statusFilter);
    }

    if (filterCategoryIds.length > 0) {
      result = result.filter((d) => filterCategoryIds.includes(d.categoryId));
    }

    result.sort((a, b) => {
      if (sortBy === "ATIVAS_FIRST") {
        if (a.status !== b.status) {
          return a.status === "ATIVA" ? -1 : 1;
        }
        return b.amount - a.amount;
      }
      if (sortBy === "AMOUNT_DESC") {
        return b.amount - a.amount;
      }
      if (sortBy === "AMOUNT_ASC") {
        return a.amount - b.amount;
      }
      return a.name.localeCompare(b.name, "pt-BR");
    });

    return result;
  }, [debts, statusFilter, filterCategoryIds, sortBy]);

  const hasActiveFilters = statusFilter !== "ALL" || filterCategoryIds.length > 0;

  return (
    <div className={styles.container}>
      {slashAmount !== null && (
        <BattleSlash
          amount={slashAmount}
          bannerText="DÍVIDA QUITADA! PASSIVO ABATIDO!"
          onComplete={() => setSlashAmount(null)}
        />
      )}

      {/* Header */}
      <header className={styles.header}>
        <div className={styles.titleGroup}>
          <div className={styles.iconBadge} aria-hidden="true">
            <HandCoins size={24} />
          </div>
          <div>
            <h1 className={styles.title}>Dívidas</h1>
            <p className={styles.subtitle}>
              Controle contínuo de passivos, sem vínculo com datas
            </p>
          </div>
        </div>

        <button
          type="button"
          className={styles.primaryAddBtn}
          onClick={() => {
            setEditingDebt(null);
            setIsFormOpen(true);
          }}
        >
          <Plus size={18} />
          <span>Nova Dívida</span>
        </button>
      </header>

      {/* Balanço de Quitação (Signature Summary Panel) */}
      <section className={styles.balancePanel} aria-label="Balanço de quitação das dívidas">
        <div className={styles.balanceGrid}>
          <div className={`${styles.balanceCell} ${styles.balanceCellActive}`}>
            <div className={styles.balanceCellHeader}>
              <span className={styles.balanceLabel}>
                <Flame size={15} />
                Total Ativo
              </span>
              <span className={styles.countPill}>
                {summary.activeCount} {summary.activeCount === 1 ? "dívida" : "dívidas"}
              </span>
            </div>
            <div className={`${styles.balanceValue} ${styles.balanceValueActive}`}>
              {formatCurrency(summary.activeTotal)}
            </div>
          </div>

          <div className={`${styles.balanceCell} ${styles.balanceCellPaid}`}>
            <div className={styles.balanceCellHeader}>
              <span className={styles.balanceLabel}>
                <CheckCircle2 size={15} />
                Total Quitado
              </span>
              <span className={styles.countPill}>
                {summary.paidCount} {summary.paidCount === 1 ? "dívida" : "dívidas"}
              </span>
            </div>
            <div className={`${styles.balanceValue} ${styles.balanceValuePaid}`}>
              {formatCurrency(summary.paidTotal)}
            </div>
          </div>
        </div>

        <div className={styles.progressSection}>
          <div className={styles.progressMeta}>
            <span>Abate do Passivo</span>
            <span className={styles.progressPct}>{summary.progressPct}% quitado</span>
          </div>
          <div
            className={styles.progressTrack}
            role="progressbar"
            aria-valuenow={summary.progressPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Percentual quitado do passivo"
          >
            <div
              className={styles.progressFill}
              style={{ width: `${summary.progressPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* Controls Bar */}
      <div className={styles.controlsBar}>
        <div className={styles.statusPills} role="group" aria-label="Filtrar por status">
          {(
            [
              { key: "ALL", label: `Todas (${debts.length})` },
              { key: "ATIVA", label: `Ativas (${summary.activeCount})` },
              { key: "QUITADA", label: `Quitadas (${summary.paidCount})` },
            ] as const
          ).map((item) => (
            <button
              key={item.key}
              type="button"
              className={`${styles.statusPill} ${
                statusFilter === item.key ? styles.statusPillActive : ""
              }`}
              onClick={() => setStatusFilter(item.key)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className={styles.rightControls}>
          {/* Multi-select Category Dropdown */}
          <div className={styles.controlGroup} ref={catDropdownRef}>
            <div className={styles.multiSelectWrapper}>
              <button
                type="button"
                className={styles.controlSelectBtn}
                onClick={() => setIsCatDropdownOpen((v) => !v)}
                aria-expanded={isCatDropdownOpen}
              >
                <span>
                  {filterCategoryIds.length === 0
                    ? "Todas categorias"
                    : `${filterCategoryIds.length} categoria${filterCategoryIds.length > 1 ? "s" : ""}`}
                </span>
                <ChevronDown size={14} />
              </button>
              {isCatDropdownOpen && (
                <div className={styles.multiSelectPopup}>
                  <label className={styles.multiSelectItem}>
                    <input
                      type="checkbox"
                      checked={filterCategoryIds.length === 0}
                      onChange={() => setFilterCategoryIds([])}
                    />
                    <span>Todas</span>
                  </label>
                  {categories.map((cat) => (
                    <label key={cat.id} className={styles.multiSelectItem}>
                      <input
                        type="checkbox"
                        checked={filterCategoryIds.includes(cat.id)}
                        onChange={() => toggleCategory(cat.id)}
                      />
                      <span>{cat.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sort Select */}
          <div className={styles.sortWrapper}>
            <ArrowUpDown size={14} className={styles.sortIcon} aria-hidden="true" />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className={styles.sortSelect}
              aria-label="Ordenar dívidas"
            >
              <option value="ATIVAS_FIRST">Ativas Primeiro</option>
              <option value="AMOUNT_DESC">Maior Valor</option>
              <option value="AMOUNT_ASC">Menor Valor</option>
              <option value="NAME_ASC">Nome (A–Z)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main List */}
      <main className={styles.mainContent}>
        {loading ? (
          <div className={styles.skeletonList}>
            {[1, 2, 3].map((i) => (
              <div key={i} className={styles.skeletonItem} />
            ))}
          </div>
        ) : debts.length === 0 ? (
          <div className={styles.emptyState}>
            <div className={styles.emptyIconWrap} aria-hidden="true">
              <HandCoins size={36} />
            </div>
            <h2 className={styles.emptyTitle}>Nenhuma dívida cadastrada</h2>
            <p className={styles.emptyHint}>
              Registre dívidas de cartão, empréstimos ou acordos sem se preocupar com datas.
            </p>
            <button
              type="button"
              className={styles.emptyCtaBtn}
              onClick={() => {
                setEditingDebt(null);
                setIsFormOpen(true);
              }}
            >
              <Plus size={16} />
              Cadastrar primeira dívida
            </button>
          </div>
        ) : filteredAndSorted.length === 0 ? (
          <div className={styles.emptyState}>
            <h2 className={styles.emptyTitle}>Nenhuma dívida encontrada</h2>
            <p className={styles.emptyHint}>
              Ajuste os filtros aplicados para visualizar seus registros.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                className={styles.clearFiltersBtn}
                onClick={clearFilters}
              >
                Limpar filtros
              </button>
            )}
          </div>
        ) : (
          <ul className={styles.debtList} role="list">
            {filteredAndSorted.map((debt) => (
              <li key={debt.id}>
                <DebtCard
                  debt={debt}
                  onToggleStatus={handleToggleStatus}
                  onSettleAllInstallments={handleSettleAllInstallments}
                  onEdit={(d) => {
                    setEditingDebt(d);
                    setIsFormOpen(true);
                  }}
                  onDelete={handleDelete}
                />
              </li>
            ))}
          </ul>
        )}
      </main>

      {/* Mobile Floating Action Button */}
      <button
        type="button"
        className={styles.fab}
        onClick={() => {
          setEditingDebt(null);
          setIsFormOpen(true);
        }}
        aria-label="Nova Dívida"
        title="Nova Dívida"
      >
        <Plus size={24} />
      </button>

      {/* Form Modal */}
      {isFormOpen && (
        <DebtFormModal
          key={editingDebt?.id ?? "new"}
          isOpen={isFormOpen}
          onClose={() => {
            setIsFormOpen(false);
            setEditingDebt(null);
          }}
          onSave={handleSave}
          categories={categories}
          installmentGroups={installmentGroups}
          editingDebt={editingDebt}
        />
      )}

      <Celebration toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
