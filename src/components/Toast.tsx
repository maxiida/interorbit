'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle, XCircle } from '@phosphor-icons/react';

interface ToastProps {
  message: string;
  type: 'success' | 'error';
  onClose: () => void;
}

export default function Toast({ message, type, onClose }: ToastProps) {
  const [exiting, setExiting] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    setExiting(false);
    const timer = setTimeout(() => setExiting(true), 3000);
    return () => clearTimeout(timer);
  }, [message, type]);

  useEffect(() => {
    if (!exiting) return;
    const timer = setTimeout(onClose, 170);
    return () => clearTimeout(timer);
  }, [exiting, onClose]);

  if (!mounted) return null;

  // Mounted on body: page-level styles (e.g. .members-page > * { position: relative; z-index: 1 })
  // would push an in-place toast back into the page layer, under modal overlays. Toasts must always be visible, so they live outside the page DOM.
  return createPortal(
    <div className={`toast toast-${type}${exiting ? ' toast--exiting' : ''}`} role="alert" aria-live="assertive">
      <span className="flex items-center gap-2">
        {type === 'success'
          ? <CheckCircle className="w-4 h-4" />
          : <XCircle className="w-4 h-4" />}
        {message}
      </span>
    </div>,
    document.body,
  );
}
