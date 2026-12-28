import { type ReactNode, useEffect, useState } from 'react';
import { apiFetchBlob } from '../../lib/api';

interface AuthImageProps {
  src: string | null | undefined;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
  fallback?: ReactNode;
}

export function AuthImage({ src, alt, className = '', width, height, fallback = null }: AuthImageProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!src) {
      setObjectUrl(null);
      setFailed(false);
      return;
    }

    let cancelled = false;
    let createdUrl: string | null = null;
    setFailed(false);

    apiFetchBlob(src)
      .then((blob) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
      })
      .catch(() => {
        if (cancelled) return;
        setObjectUrl(null);
        setFailed(true);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [src]);

  if (!src || failed || !objectUrl) {
    return <>{fallback}</>;
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      width={width}
      height={height}
      className={className}
    />
  );
}
