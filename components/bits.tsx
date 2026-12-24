/** The mark printed on every food pack in India: green dot for veg, brown triangle for non-veg. */
export function VegMark({ type }: { type: string }) {
  const color = type === "veg" ? "#0f8a3c" : type === "egg" ? "#c98a00" : "#8a3b12";
  const label = type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : "Non-vegetarian";
  return (
    <svg role="img" aria-label={label} viewBox="0 0 16 16" className="mt-0.5 size-4 shrink-0">
      <rect x="1" y="1" width="14" height="14" rx="2" fill="#fff" stroke={color} strokeWidth="1.6" />
      {type === "nonveg" ? <path d="M8 4.2 12 11.4H4Z" fill={color} /> : <circle cx="8" cy="8" r="3.4" fill={color} />}
    </svg>
  );
}
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <dialog ref={(d) => { if (d && !d.open) d.showModal(); }} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl p-0 backdrop:bg-ink/40">
      <div className="p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          <button className="btn-quiet" onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
