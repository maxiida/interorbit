'use client';

interface OrbitLogoLoaderProps {
  size?: number;
  message?: string;
  className?: string;
}

export default function OrbitLogoLoader({ size = 48, message, className }: OrbitLogoLoaderProps) {
  return (
    <div className={`io-logo-loader ${className ?? ''}`}>
      <img
        src="/logo-mark.svg"
        alt=""
        aria-hidden="true"
        className="io-logo-loader__icon"
        style={{ height: size }}
      />
      {message && (
        <span className="io-logo-loader__message">{message}</span>
      )}
    </div>
  );
}
