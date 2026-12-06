'use client';

/**
 * The success check on a button. It uses the same path and the same recordsCheckDraw animation as the bulk-select checkbox,
 * so both "check" moments feel the same. The color follows the button's currentColor.
 */
export default function SuccessCheck() {
  return (
    <svg className="io-btn-check" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.4 6.3 4.9 8.8 9.6 3.3" />
    </svg>
  );
}
