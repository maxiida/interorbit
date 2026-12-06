'use client';

interface TableSkeletonProps {
  rows?: number;
  columns?: number;
}

const WIDTHS = [65, 80, 50, 72, 55, 88, 60, 75];

export default function TableSkeleton({ rows = 5, columns = 6 }: TableSkeletonProps) {
  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <tr key={r} className="table-skeleton-row">
          {Array.from({ length: columns }, (_, c) => (
            <td key={c}>
              <div
                className="io-skeleton io-skeleton-line"
                style={{ width: `${WIDTHS[(r + c) % WIDTHS.length]}%`, height: 14 }}
              />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
