import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Play, X } from 'lucide-react';
import { getEmbedVideoUrl } from '../lib/pricingAndSecurity';
import type { SiteAsset } from '../types';
import { ResilientImage } from './ResilientImage';

interface HeroAndStoriesProps {
  slides: SiteAsset[];
  stories: SiteAsset[];
  videos: SiteAsset[];
  onExploreCatalog: () => void;
  totalCatalogCount: number;
  totalStockTonnes: string;
}

export const HeroAndStories: React.FC<HeroAndStoriesProps> = ({
  slides,
  stories,
  videos,
  onExploreCatalog,
  totalCatalogCount,
  totalStockTonnes,
}) => {
  const activeSlides = slides.filter((s) => s.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
  const activeStories = stories.filter((s) => s.isActive).sort((a, b) => a.sortOrder - b.sortOrder);
  const activeVideos = videos.filter((v) => v.isActive).sort((a, b) => a.sortOrder - b.sortOrder);

  const [slideIdx, setSlideIdx] = useState(0);
  const [openStoryIdx, setOpenStoryIdx] = useState<number | null>(null);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);

  useEffect(() => {
    if (activeSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % activeSlides.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [activeSlides.length]);

  useEffect(() => {
    if (slideIdx >= activeSlides.length && activeSlides.length > 0) {
      setSlideIdx(0);
    }
  }, [activeSlides.length, slideIdx]);

  const currentSlide = activeSlides[slideIdx] ?? activeSlides[0];
  const featuredVideo = activeVideos[0];

  return (
    <div className="space-y-10">
      {/* Editorial Split Hero Slideshow */}
      {currentSlide && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-between bg-white border border-[#E5DED2] rounded-xl p-6 sm:p-8">
            <div className="space-y-4">
              <p className="text-xs font-medium text-[#C85A32]">
                {currentSlide.tag || 'Direct Farm-to-Mandi Wholesale'}
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.6rem] font-semibold leading-[1.12] tracking-tight text-[#1F2421]">
                {currentSlide.title}
              </h1>
              {currentSlide.subtitle && (
                <p className="text-sm sm:text-base text-[#5C655E] leading-relaxed">
                  {currentSlide.subtitle}
                </p>
              )}
            </div>

            <div className="pt-6 mt-6 border-t border-[#E5DED2] space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onExploreCatalog}
                  className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  {currentSlide.ctaLabel || 'Browse Today’s Lots'}
                </button>
                {activeSlides.length > 1 && (
                  <div className="inline-flex items-center gap-1.5 ml-auto">
                    <button
                      type="button"
                      aria-label="Previous slide"
                      onClick={() =>
                        setSlideIdx((prev) => (prev - 1 + activeSlides.length) % activeSlides.length)
                      }
                      className="w-10 h-10 rounded-lg border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#F1ECE3] text-[#1F2421] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next slide"
                      onClick={() => setSlideIdx((prev) => (prev + 1) % activeSlides.length)}
                      className="w-10 h-10 rounded-lg border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#F1ECE3] text-[#1F2421] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-3 gap-3 text-left">
                <div>
                  <p className="font-mono text-lg font-semibold text-[#1F2421] tabular-nums">
                    {totalCatalogCount}
                  </p>
                  <p className="text-xs text-[#5C655E]">Active Produce Lots</p>
                </div>
                <div>
                  <p className="font-mono text-lg font-semibold text-[#1F2421] tabular-nums">
                    {totalStockTonnes} t
                  </p>
                  <p className="text-xs text-[#5C655E]">Ready Stock</p>
                </div>
                <div>
                  <p className="font-mono text-lg font-semibold text-[#1B4332] tabular-nums">
                    4:00 AM
                  </p>
                  <p className="text-xs text-[#5C655E]">First Dispatch</p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 relative rounded-xl overflow-hidden border border-[#E5DED2] min-h-[260px] sm:min-h-[360px] lg:min-h-[420px] bg-[#F1ECE3]">
            <ResilientImage
              src={currentSlide.mediaUrl}
              alt={currentSlide.title}
              className="w-full h-full object-cover"
              fallbackTitle={currentSlide.title}
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/30 to-transparent p-5 flex items-end justify-between gap-4">
              <div className="text-white text-xs sm:text-sm font-medium">
                {currentSlide.tag || 'GerkiFarms Morning Lot'}
              </div>
              {activeSlides.length > 1 && (
                <div className="flex items-center gap-2">
                  {activeSlides.map((slide, idx) => (
                    <button
                      key={slide.id}
                      type="button"
                      aria-label={`View slide ${idx + 1}`}
                      onClick={() => setSlideIdx(idx)}
                      className={`h-2 rounded-full transition-all cursor-pointer ${
                        idx === slideIdx ? 'w-7 bg-white' : 'w-2 bg-white/50 hover:bg-white/80'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Harvest Stories Strip */}
      {activeStories.length > 0 && (
        <section aria-labelledby="harvest-stories-heading" className="space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 id="harvest-stories-heading" className="font-display text-xl sm:text-2xl font-semibold text-[#1F2421]">
                Today’s Farm & Harvest Stories
              </h2>
              <p className="text-xs sm:text-sm text-[#5C655E]">
                Live morning field updates published from the GerkiFarms packhouse
              </p>
            </div>
            <span className="text-xs text-[#5C655E] font-mono tabular-nums">
              {activeStories.length} live updates
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {activeStories.map((story, idx) => (
              <button
                key={story.id}
                type="button"
                onClick={() => setOpenStoryIdx(idx)}
                className="group text-left bg-white border border-[#E5DED2] rounded-xl overflow-hidden hover:-translate-y-0.5 hover:shadow-md transition-all cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B4332]"
              >
                <div className="aspect-[4/3] relative overflow-hidden bg-[#F1ECE3]">
                  <ResilientImage
                    src={story.mediaUrl}
                    alt={story.title}
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    fallbackTitle={story.title}
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent p-3">
                    <span className="text-[11px] font-medium text-white/90">
                      {story.durationLabel || story.tag || 'Farm Story'}
                    </span>
                  </div>
                </div>
                <div className="p-3.5 space-y-1">
                  <p className="text-xs text-[#C85A32] font-medium truncate">
                    {story.tag || 'Harvest Update'}
                  </p>
                  <p className="text-sm font-semibold text-[#1F2421] line-clamp-1">
                    {story.title}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Farm Showcase Video Section */}
      {featuredVideo && (
        <section
          aria-labelledby="farm-video-heading"
          className="bg-white border border-[#E5DED2] rounded-xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center"
        >
          <div className="lg:col-span-5 space-y-3">
            <p className="text-xs font-medium text-[#C85A32]">
              {featuredVideo.tag || 'Packhouse Transparency'} · {featuredVideo.durationLabel || 'HD Tour'}
            </p>
            <h2 id="farm-video-heading" className="font-display text-2xl sm:text-3xl font-semibold text-[#1F2421]">
              {featuredVideo.title}
            </h2>
            {featuredVideo.subtitle && (
              <p className="text-sm text-[#5C655E] leading-relaxed">{featuredVideo.subtitle}</p>
            )}
            <div className="pt-2 flex flex-wrap gap-2 text-xs text-[#5C655E]">
              <span>Grade-A Sorting</span>
              <span aria-hidden="true">·</span>
              <span>Digital Weighbridge</span>
              <span aria-hidden="true">·</span>
              <span>Morning Dispatch Vans</span>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="aspect-video w-full rounded-xl overflow-hidden border border-[#E5DED2] bg-[#1F2421] relative">
              {playingVideoId === featuredVideo.id ? (
                (() => {
                  const embed = getEmbedVideoUrl(featuredVideo.mediaUrl);
                  if (embed.kind === 'iframe') {
                    return (
                      <iframe
                        src={embed.src}
                        title={featuredVideo.title}
                        className="w-full h-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    );
                  }
                  if (embed.kind === 'video') {
                    return (
                      <video
                        src={embed.src}
                        poster={featuredVideo.posterUrl}
                        controls
                        autoPlay
                        className="w-full h-full object-cover"
                      />
                    );
                  }
                  return (
                    <div className="w-full h-full flex items-center justify-center text-white text-sm p-6 text-center">
                      Video stream URL cannot be played. Update it in Admin Panel → Site Assets.
                    </div>
                  );
                })()
              ) : (
                <button
                  type="button"
                  onClick={() => setPlayingVideoId(featuredVideo.id)}
                  className="w-full h-full relative group cursor-pointer block text-left"
                  aria-label={`Play video: ${featuredVideo.title}`}
                >
                  <ResilientImage
                    src={
                      featuredVideo.posterUrl ||
                      '/src/assets/images/gerkifarms_hero_crates_1795661859077.jpg'
                    }
                    alt={featuredVideo.title}
                    className="w-full h-full object-cover opacity-90 group-hover:scale-[1.02] transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-black/35 group-hover:bg-black/25 transition-colors flex items-center justify-center">
                    <span className="w-16 h-16 rounded-full bg-white text-[#1B4332] flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform">
                      <Play className="w-7 h-7 fill-current ml-0.5" />
                    </span>
                  </div>
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Interactive Story Viewer Modal */}
      {openStoryIdx !== null && activeStories[openStoryIdx] && (
        <div
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Harvest story viewer"
        >
          <div className="w-full max-w-lg bg-[#1F2421] text-white rounded-xl overflow-hidden border border-white/15 shadow-2xl">
            {/* Story Progress Segments */}
            <div className="flex gap-1.5 p-3">
              {activeStories.map((st, idx) => (
                <div
                  key={st.id}
                  className={`h-1 flex-1 rounded-full ${
                    idx <= openStoryIdx ? 'bg-white' : 'bg-white/25'
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center justify-between px-4 pb-3">
              <div className="min-w-0">
                <p className="text-xs text-[#95D5B2] font-medium truncate">
                  {activeStories[openStoryIdx].tag || 'GerkiFarms Story'} ·{' '}
                  {activeStories[openStoryIdx].durationLabel || 'Live'}
                </p>
                <h3 className="text-sm font-semibold truncate">
                  {activeStories[openStoryIdx].title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpenStoryIdx(null)}
                aria-label="Close story"
                className="w-10 h-10 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="aspect-[4/3] w-full bg-black relative">
              <ResilientImage
                src={activeStories[openStoryIdx].mediaUrl}
                alt={activeStories[openStoryIdx].title}
                className="w-full h-full object-cover"
              />
            </div>

            <div className="p-5 space-y-4">
              <p className="text-sm text-white/90 leading-relaxed">
                {activeStories[openStoryIdx].subtitle ||
                  'Fresh harvest graded and dispatched directly from GerkiFarms.'}
              </p>
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={openStoryIdx === 0}
                  onClick={() => setOpenStoryIdx((prev) => (prev !== null && prev > 0 ? prev - 1 : 0))}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-35 text-xs font-medium cursor-pointer"
                >
                  Previous
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenStoryIdx(null);
                    onExploreCatalog();
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#C85A32] hover:bg-[#b54d28] text-white text-xs font-semibold cursor-pointer"
                >
                  Order Fresh Lots
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOpenStoryIdx((prev) =>
                      prev !== null && prev < activeStories.length - 1 ? prev + 1 : null
                    )
                  }
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium cursor-pointer"
                >
                  {openStoryIdx < activeStories.length - 1 ? 'Next' : 'Finish'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
