import { useEffect, useRef } from 'react';

/** Plays a video from the phone's storage, over and over. */
export function Player({ blob }: { blob: Blob }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    const v = video.current!;
    v.src = url;
    v.play().catch(() => {}); // the play button still works if the phone wants a tap first
    return () => {
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
    };
  }, [blob]);
  return <video ref={video} className="tall" muted playsInline loop controls />;
}
