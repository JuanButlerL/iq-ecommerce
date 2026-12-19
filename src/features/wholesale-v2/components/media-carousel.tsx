"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { videoEmbedUrl, type WholesaleMediaItem } from "@/features/wholesale-v2/media";
import { cn } from "@/lib/utils/cn";

type Props = {
  imageUrl?: string | null;
  imageAlt: string;
  media?: WholesaleMediaItem[];
  imageFit?: string;
  // Con href, las fotos llevan a la ficha; los videos no, para poder darles play.
  href?: string;
  className?: string;
  children?: React.ReactNode;
};

// La foto principal más las fotos y videos extra de la publicación, deslizables.
export function WholesaleMediaCarousel({ imageUrl, imageAlt, media = [], imageFit, href, className, children }: Props) {
  const items: WholesaleMediaItem[] = [...(imageUrl ? [{ type: "image" as const, url: imageUrl }] : []), ...media];
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const fit = imageFit === "cover" ? "object-cover" : "object-contain";

  const goTo = (next: number) => {
    const el = track.current;
    if (!el) return;
    const target = Math.max(0, Math.min(items.length - 1, next));
    el.scrollTo({ left: target * el.clientWidth, behavior: "smooth" });
  };

  const onScroll = () => {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };

  const renderItem = (item: WholesaleMediaItem, position: number) => {
    if (item.type === "video") {
      const embed = videoEmbedUrl(item.url);
      return embed ? (
        <iframe
          src={embed}
          title={`${imageAlt} · video`}
          className="h-full w-full"
          loading="lazy"
          allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      ) : (
        <video src={item.url} className="h-full w-full bg-black object-contain" controls playsInline preload="metadata" />
      );
    }
    // eslint-disable-next-line @next/next/no-img-element -- las fotos salen del admin mayorista.
    const img = <img src={item.url} alt={position === 0 ? imageAlt : `${imageAlt} · foto ${position + 1}`} className={cn("h-full w-full", fit)} loading="lazy" />;
    return href ? (
      <Link href={href} className="block h-full w-full">
        {img}
      </Link>
    ) : (
      img
    );
  };

  return (
    <div className={cn("relative overflow-hidden bg-white", className)}>
      {children}
      <div ref={track} onScroll={onScroll} className="flex h-full w-full snap-x snap-mandatory overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item, position) => (
          <div key={`${item.url}-${position}`} className="h-full w-full shrink-0 snap-center">
            {renderItem(item, position)}
          </div>
        ))}
      </div>
      {items.length > 1 ? (
        <>
          <button
            type="button"
            aria-label="Anterior"
            onClick={() => goTo(index - 1)}
            className={cn(
              "absolute left-2 top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-lg font-black text-brand-ink shadow",
              index === 0 && "invisible",
            )}
          >
            ‹
          </button>
          <button
            type="button"
            aria-label="Siguiente"
            onClick={() => goTo(index + 1)}
            className={cn(
              "absolute right-2 top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-lg font-black text-brand-ink shadow",
              index >= items.length - 1 && "invisible",
            )}
          >
            ›
          </button>
          <div className="absolute bottom-2.5 left-0 right-0 z-10 flex justify-center gap-1.5">
            {items.map((item, position) => (
              <button
                key={`dot-${position}`}
                type="button"
                aria-label={`Ver ${item.type === "video" ? "video" : "foto"} ${position + 1}`}
                onClick={() => goTo(position)}
                className={cn("h-2 rounded-full transition-all", position === index ? "w-5 bg-brand-pink" : "w-2 bg-brand-ink/25")}
              />
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
