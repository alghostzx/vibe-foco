import React, { useEffect, useRef, useState } from 'react';

interface AutoFitWordProps {
  text: string;
  className?: string;
}

/**
 * Displays a word completely without ellipsis/truncation:
 * 1. Multi-word / hyphenated entries wrap cleanly across lines (`whitespace-normal`).
 * 2. If a single unbroken word is STILL wider than its container, automatically
 *    slides smoothly back and forth (ping-pong marquee) so every letter is legible.
 */
export const AutoFitWord: React.FC<AutoFitWordProps> = ({ text, className = '' }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [overflowPx, setOverflowPx] = useState(0);

  useEffect(() => {
    const measure = () => {
      const container = containerRef.current;
      const inner = textRef.current;
      if (!container || !inner) return;
      const diff = Math.ceil(inner.scrollWidth - container.clientWidth);
      setOverflowPx(diff > 2 ? diff : 0);
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    if (containerRef.current) ro.observe(containerRef.current);
    if (textRef.current) ro.observe(textRef.current);
    return () => ro.disconnect();
  }, [text]);

  const shouldSlide = overflowPx > 0;
  const durationSec = Math.max(3.2, Math.min(9, 2.4 + overflowPx / 32));

  return (
    <div
      ref={containerRef}
      data-marquee={shouldSlide ? 'true' : 'false'}
      className="min-w-0 flex-1 overflow-x-hidden overflow-y-visible py-0.5"
    >
      <span
        ref={textRef}
        style={
          shouldSlide
            ? ({
                '--marquee-shift': `-${overflowPx}px`,
                animationDuration: `${durationSec}s`,
              } as React.CSSProperties)
            : undefined
        }
        className={`inline-block whitespace-normal leading-normal ${
          shouldSlide ? 'word-pingpong will-change-transform' : ''
        } ${className}`}
      >
        {text}
      </span>
    </div>
  );
};
