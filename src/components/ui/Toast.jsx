import React, { useEffect, useId } from 'react';
import { icons } from '../../design/icons';

/**
 * Toast — Accessible toast notification with auto-dismiss, progress bar, and actions.
 * Replaces the existing Toast component with design system integration.
 */

const variantStyles = {
  success: 'bg-[var(--color-success-50)] border-[var(--color-success-200)] text-[var(--color-success-800)]',
  error: 'bg-[var(--color-error-50)] border-[var(--color-error-200)] text-[var(--color-error-800)]',
  warning: 'bg-[var(--color-warning-50)] border-[var(--color-warning-200)] text-[var(--color-warning-800)]',
  info: 'bg-[var(--color-info-50)] border-[var(--color-info-200)] text-[var(--color-info-800)]',
};

const variantIcons = {
  success: icons.checkCircle,
  error: icons.xCircle,
  warning: icons.alertTriangle,
  info: icons.infoCircle,
};

const Toast = ({
  id,
  message,
  type = 'success',
  duration = 4000,
  onDismiss,
  action,
  className = '',
}) => {
  const [progress, setProgress] = React.useState(100);
  const toastId = useId();
  const progressId = `${toastId}-progress`;

  useEffect(() => {
    if (duration <= 0) return;

    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 100 - (elapsed / duration) * 100);
      setProgress(remaining);
    }, 50);

    const timeout = setTimeout(() => {
      onDismiss(id);
    }, duration);

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [id, duration, onDismiss]);

  const Icon = variantIcons[type];

  return (
    <div
      id={toastId}
      role="alert"
      aria-live="polite"
      aria-atomic="true"
      className={`
        flex items-start gap-3 px-4 py-3.5 rounded-xl border shadow-[var(--shadow-4)]
        animate-slide-in-right
        ${variantStyles[type]}
        ${className}
      `}
      style={{ minWidth: '300px', maxWidth: '420px' }}
    >
      <div className="flex-shrink-0 mt-0.5" aria-hidden="true">
        <Icon size={20} />
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium leading-relaxed">{message}</p>
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="mt-2 text-sm font-semibold underline hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)] rounded"
          >
            {action.label}
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => onDismiss(id)}
        className="flex-shrink-0 p-1 rounded-lg text-current opacity-50 hover:opacity-100 hover:bg-[var(--color-interactive-hover)] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-border-focus)]"
        aria-label="Dismiss notification"
      >
        <icons.x size={16} aria-hidden="true" />
      </button>

      {/* Progress bar */}
      {duration > 0 && (
        <div
          id={progressId}
          className="absolute bottom-0 left-0 h-1 rounded-b-xl transition-all duration-50 ease-linear"
          style={{
            width: `${progress}%`,
            backgroundColor: `var(--color-${type === 'success' ? 'success' : type === 'error' ? 'error' : type === 'warning' ? 'warning' : 'info'}-500)`,
          }}
          role="progressbar"
          aria-valuenow={Math.round(progress)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Time remaining"
        />
      )}
    </div>
  );
};

export const ToastContainer = ({ toasts, onDismiss, className = '', position = 'top-right' }) => {
  const positionClasses = {
    'top-right': 'fixed top-4 right-4',
    'top-left': 'fixed top-4 left-4',
    'bottom-right': 'fixed bottom-4 right-4',
    'bottom-left': 'fixed bottom-4 left-4',
    'top-center': 'fixed top-4 left-1/2 -translate-x-1/2',
    'bottom-center': 'fixed bottom-4 left-1/2 -translate-x-1/2',
  };

  return (
    <div
      className={`
        flex flex-col gap-2 z-[var(--z-toast)] pointer-events-none max-w-sm w-full
        ${positionClasses[position]}
        ${className}
      `}
      aria-live="polite"
      aria-atomic="true"
    >
      {toasts.map((toast) => (
        <div key={toast.id} className="pointer-events-auto">
          <Toast
            id={toast.id}
            message={toast.message}
            type={toast.type}
            duration={toast.duration}
            onDismiss={onDismiss}
            action={toast.action}
          />
        </div>
      ))}
    </div>
  );
};

// Hook for managing toasts
export function useToast() {
  const [toasts, setToasts] = React.useState([]);
  const idCounter = React.useRef(0);

  const showToast = React.useCallback((message, type = 'success', options = {}) => {
    const id = ++idCounter.current;
    const toast = {
      id,
      message,
      type,
      duration: options.duration ?? 4000,
      action: options.action,
    };
    setToasts((prev) => [...prev, toast]);
    return id;
  }, []);

  const dismissToast = React.useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismissAll = React.useCallback(() => {
    setToasts([]);
  }, []);

  return { toasts, showToast, dismissToast, dismissAll };
}

export default Toast;