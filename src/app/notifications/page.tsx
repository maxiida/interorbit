'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Toast from '@/components/Toast';
import { ContentLoadingState, ContentMessageState } from '@/components/StateDisplay';
import { Bell, ArrowRight } from '@phosphor-icons/react';

export default function NotificationsPage() {
  const router = useRouter();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const fetchNotifications = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/notifications');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error);
      }
      setNotifications(data.notifications || []);
    } catch (error: any) {
      const message = error.message || 'Couldn’t load notifications';
      setLoadError(message);
      setToast({ message, type: 'error' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
  }, [fetchNotifications]);

  const markAllRead = async () => {
    try {
      await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true }),
      });
      setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
    } catch {
      setToast({ message: 'Something went wrong', type: 'error' });
    }
  };

  const markReadAndNavigate = async (notification: any) => {
    if (!notification.isRead) {
      try {
        await fetch('/api/notifications', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: [notification.id] }),
        });
        setNotifications((prev) => prev.map((item) => (
          item.id === notification.id ? { ...item, isRead: true } : item
        )));
      } catch {
        // Fail silently so navigation is not blocked
      }
    }

    if (notification.link) {
      router.push(notification.link);
    }
  };

  const unreadCount = notifications.filter((item) => !item.isRead).length;

  return (
    <div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', marginBottom: 20 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>Notifications</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: '6px 0 0' }}>
             {notifications.length} total
            {unreadCount > 0 && <span style={{ color: 'var(--brand-400)', fontWeight: 600 }}>, some unread</span>}
            {unreadCount === 0 && notifications.length > 0 && ' · All read'}
          </p>
        </div>
        {unreadCount > 0 && (
          <button className="btn btn-secondary" onClick={markAllRead}>Mark all as read</button>
        )}
      </div>

      {loading && notifications.length === 0 ? (
        <ContentLoadingState message="Loading notifications…" />
      ) : loadError && notifications.length === 0 ? (
        <ContentMessageState
          title="Couldn’t load"
          description={loadError}
          tone="error"
          actionLabel="Reload"
          onAction={() => { void fetchNotifications(); }}
        />
      ) : notifications.length === 0 ? (
        <ContentMessageState
          title="No notifications"
          description="You’re all caught up."
          icon={<Bell className="w-8 h-8" style={{ color: 'var(--text-dim)' }} />}
        />
      ) : (
        <div
          className={`io-stagger io-stagger--rise${loading ? ' io-list--switching' : ''}`}
          style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
        >
          {notifications.map((notification) => (
            <div
              key={notification.id}
              className="card"
              style={{
                padding: '14px 16px',
                borderLeft: notification.isRead
                  ? '3px solid var(--border-default)'
                  : '3px solid var(--brand-400)',
                background: notification.isRead ? 'var(--surface-1)' : 'var(--surface-2)',
                cursor: notification.link ? 'pointer' : 'default',
                transition: 'background-color 0.16s ease, border-color 0.16s ease',
              }}
              onClick={() => markReadAndNavigate(notification)}
              title={notification.link ? 'Click to view details' : undefined}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <span
                  className={`notification-dot${notification.isRead ? ' notification-dot--read' : ''}`}
                  aria-hidden="true"
                />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: notification.isRead ? 500 : 600, fontSize: 14, color: 'var(--text-primary)', marginBottom: 4 }}>
                    {notification.title}
                    {notification.link && (
                      <ArrowRight className="w-3 h-3" style={{ display: 'inline', marginLeft: 4, color: 'var(--brand-400)', verticalAlign: 'middle' }} />
                    )}
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 6 }}>
                    {notification.body}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                    {new Date(notification.createdAt).toLocaleString('en-US')}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
