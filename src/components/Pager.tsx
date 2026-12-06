'use client';

import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import DropdownSelect from '@/components/DropdownSelect';

interface PagerProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  pageSizeOptions: number[];
  loading?: boolean;
  onPage: (page: number) => void;
  onPageSize: (size: number) => void;
}

/** Page numbers with the first and last page always shown and gaps collapsed to an ellipsis. */
function pageItems(page: number, totalPages: number): Array<number | 'gap'> {
  const items: Array<number | 'gap'> = [];
  for (let i = 1; i <= totalPages; i += 1) {
    if (i === 1 || i === totalPages || Math.abs(i - page) <= 1) items.push(i);
    else if (items[items.length - 1] !== 'gap') items.push('gap');
  }
  return items;
}

export default function Pager({ page, totalPages, total, pageSize, pageSizeOptions, loading, onPage, onPageSize }: PagerProps) {
  const from = total ? (page - 1) * pageSize + 1 : 0;
  const to = Math.min(total, page * pageSize);
  return (
    <div className="pager">
      <span className="pager__range">
        {loading ? ' ' : <><b>{from}–{to}</b> of {total}</>}
      </span>
      <span className="pager__spacer" />
      <DropdownSelect
        className="pager__size"
        ariaLabel="Rows per page"
        value={String(pageSize)}
        onChange={value => onPageSize(Number(value))}
        options={pageSizeOptions.map(size => ({ value: String(size), label: `${size} per page` }))}
        menuMinWidth={150}
      />
      <nav className="pager__pages" aria-label="Pages">
        <button type="button" className="pager__pg" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
          <CaretLeft size={12} />
        </button>
        {pageItems(page, totalPages).map((item, index) =>
          item === 'gap' ? (
            <span key={`gap-${index}`} className="pager__gap">…</span>
          ) : (
            <button key={item} type="button" className={`pager__pg${item === page ? ' is-on' : ''}`} onClick={() => onPage(item)} aria-current={item === page ? 'page' : undefined}>
              {item}
            </button>
          ),
        )}
        <button type="button" className="pager__pg" disabled={page >= totalPages} onClick={() => onPage(page + 1)} aria-label="Next page">
          <CaretRight size={12} />
        </button>
      </nav>
    </div>
  );
}
