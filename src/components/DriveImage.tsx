import React, { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { fetchDriveImageBlobUrl } from '../lib/driveApi';

interface DriveImageProps {
  driveFileId: string;
  thumbnailUrl: string | null;
  alt: string;
  accessToken: string | null;
  highRes?: boolean;
  className?: string;
}

function getSizedThumbnail(url: string | null, highRes: boolean): string | null {
  if (!url) return null;
  if (highRes && url.includes('=s')) {
    return url.replace(/=s\d+/, '=s1600');
  }
  if (!highRes && url.includes('=s220')) {
    return url.replace('=s220', '=s640');
  }
  return url;
}

export const DriveImage: React.FC<DriveImageProps> = ({
  driveFileId,
  thumbnailUrl,
  alt,
  accessToken,
  highRes = false,
  className = '',
}) => {
  const initialSrc = getSizedThumbnail(thumbnailUrl, highRes);
  const [src, setSrc] = useState<string | null>(initialSrc);
  const [failed, setFailed] = useState(false);
  const [triedAuthBlob, setTriedAuthBlob] = useState(false);

  useEffect(() => {
    setSrc(getSizedThumbnail(thumbnailUrl, highRes));
    setFailed(false);
    setTriedAuthBlob(false);
  }, [driveFileId, thumbnailUrl, highRes]);

  useEffect(() => {
    if (!src && accessToken && !triedAuthBlob) {
      let active = true;
      setTriedAuthBlob(true);
      fetchDriveImageBlobUrl(accessToken, driveFileId)
        .then((blobUrl) => {
          if (active) setSrc(blobUrl);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
      return () => {
        active = false;
      };
    }
  }, [src, accessToken, driveFileId, triedAuthBlob]);

  const handleError = async () => {
    if (!triedAuthBlob && accessToken) {
      setTriedAuthBlob(true);
      try {
        const blobUrl = await fetchDriveImageBlobUrl(accessToken, driveFileId);
        setSrc(blobUrl);
        return;
      } catch {
        // fall through to fallback state
      }
    }
    setFailed(true);
  };

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 p-4 text-center ${className}`}
        aria-label={alt}
      >
        <ImageIcon className="w-7 h-7 mb-2 stroke-[1.5]" />
        <span className="text-xs font-medium text-slate-500 line-clamp-2 max-w-[180px]">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={handleError}
      className={className}
    />
  );
};
