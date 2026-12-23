import { ClipboardList, X } from 'lucide-react';

interface OrderDrawerPlaceholderProps {
  onClose: () => void;
}

export function OrderDrawerPlaceholder({ onClose }: OrderDrawerPlaceholderProps) {
  return (
    <>
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 z-30 bg-black/30 sm:hidden"
      />
      <aside
        id="order-panel"
        aria-label="Модуль ордерів"
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[55dvh] shrink-0 flex-col rounded-t-2xl border-t border-[var(--border-subtle)] bg-[#f5f6f7] pb-[max(20px,env(safe-area-inset-bottom))] shadow-[0_-8px_30px_rgba(0,0,0,0.16)] sm:static sm:z-auto sm:max-h-none sm:w-64 sm:rounded-none sm:border-t-0 sm:border-l sm:pb-0 sm:shadow-none"
      >
        <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-[var(--border-axis)] sm:hidden" aria-hidden="true" />

        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-4 py-2 sm:px-3">
          <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-[var(--text-primary)] sm:text-[12px]">
            <ClipboardList className="h-4 w-4 text-[var(--text-secondary)] sm:h-3.5 sm:w-3.5" aria-hidden="true" />
            Ордер
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрити панель ордерів"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-[var(--text-muted)] transition-colors active:bg-black/5 hover:bg-black/5 hover:text-[var(--text-primary)] sm:min-h-0 sm:min-w-0 sm:rounded sm:p-1"
          >
            <X className="h-5 w-5 sm:h-3.5 sm:w-3.5" />
          </button>
        </div>

        <div className="flex flex-1 items-center justify-center px-4 py-10 text-center sm:p-4">
          <p className="text-[13px] text-[var(--text-muted)] sm:text-[12px]">
            Модуль ордерів — у розробці
          </p>
        </div>
      </aside>
    </>
  );
}
