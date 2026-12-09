export default function Loading() {
  return (
    <div
      style={{
        maxWidth: "1200px",
        margin: "0 auto",
        padding: "24px 20px 90px",
        display: "flex",
        flexDirection: "column",
        gap: "20px",
      }}
      aria-busy="true"
      aria-label="Carregando dívidas..."
    >
      <div
        style={{
          height: "54px",
          borderRadius: "14px",
          background: "var(--color-bg-surface)",
          border: "1px solid var(--color-border)",
          opacity: 0.7,
        }}
      />
      <div
        style={{
          height: "140px",
          borderRadius: "18px",
          background: "var(--color-bg-surface)",
          border: "1px solid var(--color-border)",
          opacity: 0.7,
        }}
      />
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            style={{
              height: "80px",
              borderRadius: "14px",
              background: "var(--color-bg-surface)",
              border: "1px solid var(--color-border)",
              opacity: 0.6,
            }}
          />
        ))}
      </div>
    </div>
  );
}
