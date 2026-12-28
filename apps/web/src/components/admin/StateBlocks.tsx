export function LoadingBlock({ label = 'Loading data...' }: { label?: string }) {
  return (
    <div
      role="status"
      className="bg-surface-container-low border border-sand rounded-xl p-10 text-center"
    >
      <div className="mx-auto w-6 h-6 border-2 border-sand border-t-inverse-surface rounded-full animate-spin" />
      <p className="mt-3 text-sm text-on-surface-variant">{label}</p>
    </div>
  );
}

export function ErrorBlock({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="bg-status-danger-bg border border-status-danger/25 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4"
    >
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="material-symbols-outlined text-status-danger text-[20px]">
          error
        </span>
        <div>
          <p className="text-sm font-semibold text-status-danger">Could not load records</p>
          <p className="text-xs text-on-surface mt-0.5">{message}</p>
        </div>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="min-h-[40px] px-4 rounded-lg border border-status-danger/40 bg-surface-container-lowest text-xs font-semibold text-status-danger hover:bg-status-danger hover:text-white transition-colors"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyBlock({
  icon = 'inbox',
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon?: string;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="bg-surface-container-low border border-sand rounded-xl p-10 text-center">
      <div className="mx-auto w-11 h-11 rounded-full bg-surface-container-high flex items-center justify-center text-secondary">
        <span aria-hidden="true" className="material-symbols-outlined text-[22px]">
          {icon}
        </span>
      </div>
      <h3 className="mt-3 font-headline font-bold text-base text-inverse-surface">{title}</h3>
      <p className="mt-1 text-sm text-on-surface-variant max-w-md mx-auto">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 min-h-[42px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-obsidian/85 transition-colors"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
