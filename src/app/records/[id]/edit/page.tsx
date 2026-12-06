'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import RecordForm from '@/components/RecordForm';
import { InlineLoadingState } from '@/components/StateDisplay';
import Toast from '@/components/Toast';

export default function EditRecordPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const [record, setRecord] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  useEffect(() => {
    fetch(`/api/records/${id}`)
      .then((r) => r.json())
      .then(setRecord)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [id]);

  const handleSubmit = async (data: any) => {
    try {
      const res = await fetch(`/api/records/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error();
      setToast({ message: 'Updated!', type: 'success' });
      setTimeout(() => router.push(`/records/${id}`), 800);
    } catch {
      setToast({ message: 'Couldn’t save changes. Try again.', type: 'error' });
    }
  };

  if (loading) {
    return <InlineLoadingState message="Loading relationship details…" minHeight="50vh" />;
  }
  if (!record) {
    return <div style={{ textAlign: 'center', padding: 60, color: 'var(--text-dim)' }}>Record not found or you cannot edit it</div>;
  }

  return (
    <div>
      {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <div className="breadcrumb">
        <Link href="/records">Relationships</Link>
        <span>/</span>
        <Link href={`/records/${id}`}>{record.orgName || 'Record details'}</Link>
        <span>/</span>
        <span>Edit</span>
      </div>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 20px' }}>Edit: {record.orgName || 'Untitled record'}</h1>
      <RecordForm initialData={record} onSubmit={handleSubmit} submitLabel="Save changes" />
    </div>
  );
}
