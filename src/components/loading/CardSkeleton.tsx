'use client';

interface CardSkeletonProps {
  count?: number;
}

export default function CardSkeleton({ count = 4 }: CardSkeletonProps) {
  return (
    <div className="card-skeleton-grid">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="io-skeleton-card card-skeleton">
          <div className="io-skeleton io-skeleton-line" style={{ width: '40%', marginBottom: 16 }} />
          <div className="io-skeleton" style={{ width: '60%', height: 28, marginBottom: 12 }} />
          <div className="io-skeleton io-skeleton-line" style={{ width: '80%' }} />
        </div>
      ))}
    </div>
  );
}
