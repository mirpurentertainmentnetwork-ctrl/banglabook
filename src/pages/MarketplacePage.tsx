import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  MapPin,
  MessageCircle,
  Plus,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { getLocalListings, mergeByIdSorted } from '../utils/localCache';
import { Avatar } from '../components/Avatar';
import { AdBanner } from '../components/AdBanner';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { deleteTelegramBackupMessages, uploadMediaFile } from '../services/api';
import {
  createListing,
  deleteListingAndMedia,
  toggleListingStatus,
  toggleSavedItem,
} from '../services/firestoreService';
import type { Listing, ListingCondition, MarketplaceListing, MediaAttachment } from '../types/banglabook';
import {
  BANGLADESH_LOCATIONS,
  buildListingMessageDraft,
  filterAndSortListings,
  formatListingPrice,
  formatRelativeTime,
  getMediaUrl,
  LISTING_CONDITIONS,
  ListingSortOrder,
  MARKETPLACE_CATEGORIES,
  timestampToMs,
} from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

const FILTER_CATEGORIES = ['All', ...MARKETPLACE_CATEGORIES];

function normalizeLegacyListing(item: MarketplaceListing): Listing {
  return {
    id: item.id,
    sellerId: item.sellerId,
    sellerName: item.sellerName,
    sellerAvatarFileId: item.sellerAvatarFileId,
    title: item.title,
    price: item.price,
    currency: item.currency,
    condition: 'Used - Good',
    category: item.category,
    location: item.location,
    description: item.description,
    photos: item.imageFileId
      ? [{ fileId: item.imageFileId, type: 'image', mimeType: 'image/jpeg', telegramMessageId: item.telegramMessageId || 0 }]
      : [],
    imageFileId: item.imageFileId,
    telegramMessageId: item.telegramMessageId,
    status: item.status,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}

export function MarketplacePage() {
  const { listingId: routeListingId } = useParams<{ listingId?: string }>();
  const { profile, authReady } = useAuth();
  const { language, usersById, savedItemIds, openChatWithUser } = useApp();

  const [listings, setListings] = useState<Listing[]>(() => getLocalListings());
  const [legacyListings, setLegacyListings] = useState<(Listing & { _legacy?: boolean })[]>([]);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState<ListingSortOrder>('newest');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedListing, setSelectedListing] = useState<(Listing & { _legacy?: boolean }) | null>(null);
  const [carouselIdx, setCarouselIdx] = useState(0);
  const [savingId, setSavingId] = useState<string | null>(null);

  // Create form fields
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<'BDT' | 'USD'>('BDT');
  const [condition, setCondition] = useState<ListingCondition>('Used - Like New');
  const [itemCategory, setItemCategory] = useState<string>('Electronics');
  const [location, setLocation] = useState('Dhaka, Bangladesh');
  const [description, setDescription] = useState('');
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsubMain = onSnapshot(
      query(collection(db, 'listings'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) => {
        setListings(mergeByIdSorted(snap.docs.map((d) => d.data() as Listing), getLocalListings()));
      },
      (err) => {
        console.warn('Listings listener offline, using local listings:', err);
        setListings(getLocalListings());
      }
    );

    const unsubLegacy = onSnapshot(
      query(collection(db, 'marketplace_listings'), orderBy('createdAt', 'desc'), limit(20)),
      (snap) => {
        setLegacyListings(
          snap.docs.map((d) => ({
            ...normalizeLegacyListing(d.data() as MarketplaceListing),
            _legacy: true,
          }))
        );
      },
      () => setLegacyListings([])
    );

    return () => {
      unsubMain();
      unsubLegacy();
    };
  }, [authReady, profile]);

  const mergedListings = useMemo(() => {
    const map = new Map<string, Listing & { _legacy?: boolean }>();
    for (const item of legacyListings) map.set(item.id, item);
    for (const item of listings) map.set(item.id, item);
    return Array.from(map.values());
  }, [listings, legacyListings]);

  // Open listing detail modal automatically if navigated via /marketplace/:listingId
  useEffect(() => {
    if (!routeListingId || mergedListings.length === 0) return;
    const found = mergedListings.find((l) => l.id === routeListingId);
    if (found) {
      setSelectedListing(found);
      setCarouselIdx(0);
    }
  }, [routeListingId, mergedListings]);

  const filtered = useMemo(() => {
    const parsedMin = minPrice.trim() ? Number(minPrice) : null;
    const parsedMax = maxPrice.trim() ? Number(maxPrice) : null;
    return filterAndSortListings(mergedListings, {
      category,
      searchQuery: search,
      locationQuery: locationFilter,
      minPrice: Number.isFinite(parsedMin) ? parsedMin : null,
      maxPrice: Number.isFinite(parsedMax) ? parsedMax : null,
      sortBy,
    });
  }, [mergedListings, category, search, locationFilter, minPrice, maxPrice, sortBy]);

  function openDetail(item: Listing & { _legacy?: boolean }) {
    setSelectedListing(item);
    setCarouselIdx(0);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setError('');
    if (!title.trim() || !location.trim()) {
      setError('Title and location are required.');
      return;
    }

    setSubmitting(true);
    try {
      const uploadedPhotos: MediaAttachment[] = [];
      for (const file of photoFiles.slice(0, 6)) {
        const uploaded = await uploadMediaFile(file, 'marketplace');
        uploadedPhotos.push(uploaded);
      }
      const created = await createListing({
        seller: profile,
        title,
        price: Number(price) || 0,
        currency,
        condition,
        category: itemCategory,
        location,
        description,
        photos: uploadedPhotos,
      });
      setListings((prev) => [created, ...prev.filter((l) => l.id !== created.id)]);
      setCreateOpen(false);
      setTitle('');
      setPrice('');
      setCondition('Used - Like New');
      setDescription('');
      setPhotoFiles([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish listing.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleSold(item: Listing & { _legacy?: boolean }) {
    if (item._legacy) {
      await updateDoc(doc(db, 'marketplace_listings', item.id), {
        status: item.status === 'available' ? 'sold' : 'available',
        updatedAt: serverTimestamp(),
      });
      return;
    }
    const nextStatus = item.status === 'available' ? 'sold' : 'available';
    await toggleListingStatus(item);
    setListings((prev) =>
      prev.map((l) => (l.id === item.id ? { ...l, status: nextStatus } : l))
    );
    if (selectedListing?.id === item.id) {
      setSelectedListing({ ...item, status: nextStatus });
    }
  }

  async function handleDelete(item: Listing & { _legacy?: boolean }) {
    if (item._legacy) {
      await deleteDoc(doc(db, 'marketplace_listings', item.id));
      if (item.telegramMessageId) {
        await deleteTelegramBackupMessages([item.telegramMessageId]);
      }
    } else {
      await deleteListingAndMedia(item);
      setListings((prev) => prev.filter((l) => l.id !== item.id));
    }
    if (selectedListing?.id === item.id) {
      setSelectedListing(null);
    }
  }

  async function handleToggleSaveListing(item: Listing) {
    if (!profile || savingId === item.id) return;
    setSavingId(item.id);
    const isSaved = savedItemIds.has(`listing_${item.id}`);
    const primaryPhoto = item.photos?.[0]?.fileId || item.imageFileId;
    try {
      await toggleSavedItem(
        profile.uid,
        {
          itemId: item.id,
          itemType: 'listing',
          collectionName: 'Shopping',
          title: item.title,
          subtitle: `${item.condition} · ${item.location}`,
          mediaFileId: primaryPhoto,
          authorName: item.sellerName,
          priceText: formatListingPrice(item.price, item.currency),
          sourceUrl: `/marketplace/${item.id}`,
        },
        isSaved
      );
    } finally {
      setSavingId(null);
    }
  }

  function handleMessageSeller(item: Listing) {
    const primaryPhoto = item.photos?.[0]?.fileId || item.imageFileId;
    const draftText = buildListingMessageDraft(item);
    openChatWithUser(item.sellerId, {
      text: draftText,
      listing: {
        id: item.id,
        title: item.title,
        priceText: formatListingPrice(item.price, item.currency),
        location: item.location,
        photoFileId: primaryPhoto,
      },
    });
    setSelectedListing(null);
  }

  const modalPhotos = useMemo(() => {
    if (!selectedListing) return [];
    if (selectedListing.photos && selectedListing.photos.length > 0) {
      return selectedListing.photos.map((p) => p.fileId);
    }
    return selectedListing.imageFileId ? [selectedListing.imageFileId] : [];
  }, [selectedListing]);

  return (
    <div className="max-w-[1360px] mx-auto px-3 sm:px-6 py-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
            <ShoppingBag className="w-6 h-6 text-[#0866FF]" />
            {t(language, 'marketplace')}
          </h1>
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
            Buy and sell locally in ৳ BDT across Bangladesh
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-[#65676B] dark:text-[#B0B3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Marketplace"
              aria-label="Search Marketplace"
              className="h-10 w-52 sm:w-64 pl-9 pr-3 rounded-full bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
            />
          </div>

          <button
            type="button"
            onClick={() => setFiltersOpen((o) => !o)}
            className={`h-10 px-3 rounded-lg border text-sm font-semibold flex items-center gap-1.5 transition-colors ${
              filtersOpen || locationFilter || minPrice || maxPrice
                ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 border-[#0866FF]/40 text-[#0866FF]'
                : 'bg-white dark:bg-[#242526] border-black/10 dark:border-white/10 text-[#050505] dark:text-[#E4E6EB]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span className="hidden sm:inline">Filters</span>
          </button>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-10 px-4 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create New Listing
          </button>
        </div>
      </div>

      {/* Category Filter Tabs + Sort */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-black/10 dark:border-white/10">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {FILTER_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                category === cat
                  ? 'bg-[#0866FF] text-white'
                  : 'bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 text-[#050505] dark:text-[#E4E6EB] hover:bg-[#E4E6EB]/50 dark:hover:bg-[#3A3B3C]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Filter by Bangladesh location"
            value={
              BANGLADESH_LOCATIONS.find((l) => l.toLowerCase() === locationFilter.toLowerCase()) || ''
            }
            onChange={(e) => setLocationFilter(e.target.value)}
            className="h-9 px-3 rounded-lg bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
          >
            <option value="">{t(language, 'allLocations')}</option>
            {BANGLADESH_LOCATIONS.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>

          <label htmlFor="mp-sort" className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
            Sort:
          </label>
          <select
            id="mp-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ListingSortOrder)}
            className="h-9 px-3 rounded-lg bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
          >
            <option value="newest">Newest first</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
          </select>
        </div>
      </div>

      {/* Guaranteed Visible Sponsored Marketplace Deals */}
      <div className="mb-4">
        <div className="hidden sm:block">
          <AdBanner format="728x90" className="w-full" />
        </div>
        <div className="block sm:hidden">
          <AdBanner format="320x50" className="w-full" />
        </div>
      </div>

      {/* Expandable Price & Location Filter Panel */}
      {filtersOpen && (
        <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-3.5 mb-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
              Location
            </label>
            <input
              type="text"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              placeholder="e.g. Dhaka, Chattogram"
              className="w-full h-9 px-3 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
              Min Price (৳)
            </label>
            <input
              type="number"
              min={0}
              value={minPrice}
              onChange={(e) => setMinPrice(e.target.value)}
              placeholder="0"
              className="w-full h-9 px-3 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] tabular-nums focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
              Max Price (৳)
            </label>
            <input
              type="number"
              min={0}
              value={maxPrice}
              onChange={(e) => setMaxPrice(e.target.value)}
              placeholder="Any"
              className="w-full h-9 px-3 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] tabular-nums focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              setLocationFilter('');
              setMinPrice('');
              setMaxPrice('');
              setCategory('All');
              setSearch('');
              setSortBy('newest');
            }}
            className="h-9 px-4 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]"
          >
            Reset Filters
          </button>
        </div>
      )}

      {/* Listings Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-10 text-center">
          <ShoppingBag className="w-10 h-10 mx-auto text-[#0866FF] mb-2" />
          <p className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">No listings found</p>
          <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
            Try clearing filters or create a new listing for your local community.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {filtered.map((item, idx) => {
            const primaryPhoto = item.photos?.[0]?.fileId || item.imageFileId;
            const photoCount = item.photos?.length || (item.imageFileId ? 1 : 0);
            const isSaved = savedItemIds.has(`listing_${item.id}`);
            const priceLabel = formatListingPrice(item.price, item.currency);

            return (
              <React.Fragment key={item.id}>
                <div
                  className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 overflow-hidden flex flex-col hover:shadow-md transition-shadow"
                >
                  <div className="aspect-square bg-[#E4E6EB] dark:bg-[#3A3B3C] relative overflow-hidden">
                    <button
                      type="button"
                      onClick={() => openDetail(item)}
                      className="w-full h-full flex items-center justify-center focus:outline-none"
                      aria-label={`View ${item.title}`}
                    >
                      {primaryPhoto ? (
                        <img
                          src={getMediaUrl(primaryPhoto)}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ShoppingBag className="w-10 h-10 text-[#65676B] dark:text-[#B0B3B8]" />
                      )}
                    </button>

                    {item.status === 'sold' && (
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#E41E3F] text-white text-[11px] font-bold">
                        SOLD
                      </span>
                    )}

                    {photoCount > 1 && (
                      <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/65 text-white text-[11px] font-semibold tabular-nums">
                        1/{photoCount}
                      </span>
                    )}

                    {profile && (
                      <button
                        type="button"
                        disabled={savingId === item.id}
                        aria-label={isSaved ? `Unsave ${item.title}` : `Save ${item.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleSaveListing(item);
                        }}
                        className={`absolute top-2.5 right-2.5 w-8 h-8 rounded-full flex items-center justify-center shadow-sm transition-colors ${
                          isSaved
                            ? 'bg-[#0866FF] text-white'
                            : 'bg-white/90 dark:bg-[#242526]/90 text-[#050505] dark:text-[#E4E6EB] hover:bg-white'
                        }`}
                      >
                        <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => openDetail(item)}
                    className="p-3 flex-1 flex flex-col justify-between gap-1 text-left"
                  >
                    <div>
                      <p className="text-base font-extrabold tabular-nums text-[#050505] dark:text-[#E4E6EB]">
                        {priceLabel}
                      </p>
                      <p className="text-sm font-semibold text-[#050505] dark:text-[#E4E6EB] line-clamp-1 mt-0.5">
                        {item.title}
                      </p>
                      <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate mt-0.5">
                        {item.condition} · {item.category}
                      </p>
                    </div>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1 pt-1">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{item.location}</span>
                    </p>
                  </button>
                </div>

                {(idx + 1) % 6 === 0 && (
                  <div className="col-span-1 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-2 overflow-hidden flex items-center justify-center">
                    <AdBanner format="300x250" />
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {/* Listing Detail Modal with Photo Carousel & Pre-filled Seller Chat */}
      {selectedListing && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={selectedListing.title}
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3 sm:p-5"
          onClick={() => setSelectedListing(null)}
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden grid grid-cols-1 md:grid-cols-12"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Left Photo Carousel */}
            <div className="md:col-span-7 bg-[#18191A] flex flex-col justify-between relative min-h-[260px] md:min-h-[480px]">
              <div className="flex-1 flex items-center justify-center relative overflow-hidden">
                {modalPhotos.length > 0 ? (
                  <img
                    src={getMediaUrl(modalPhotos[Math.min(carouselIdx, modalPhotos.length - 1)])}
                    alt={selectedListing.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[420px] object-contain"
                  />
                ) : (
                  <ShoppingBag className="w-16 h-16 text-[#65676B]" />
                )}

                {modalPhotos.length > 1 && (
                  <>
                    <button
                      type="button"
                      aria-label="Previous photo"
                      onClick={() =>
                        setCarouselIdx((i) => (i - 1 + modalPhotos.length) % modalPhotos.length)
                      }
                      className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next photo"
                      onClick={() => setCarouselIdx((i) => (i + 1) % modalPhotos.length)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 text-white flex items-center justify-center"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>

              {modalPhotos.length > 1 && (
                <div className="p-2 bg-black/40 flex items-center justify-center gap-2 overflow-x-auto">
                  {modalPhotos.map((fileId, idx) => (
                    <button
                      key={fileId}
                      type="button"
                      onClick={() => setCarouselIdx(idx)}
                      className={`w-12 h-12 rounded-lg overflow-hidden border-2 shrink-0 ${
                        idx === carouselIdx ? 'border-[#0866FF]' : 'border-transparent opacity-60'
                      }`}
                    >
                      <img
                        src={getMediaUrl(fileId)}
                        alt={`Thumbnail ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Right Listing Info & Actions */}
            <div className="md:col-span-5 flex flex-col max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
                <span className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                  {selectedListing.category} · {selectedListing.condition}
                </span>
                <button
                  type="button"
                  aria-label="Close listing details"
                  onClick={() => setSelectedListing(null)}
                  className="w-8 h-8 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] flex items-center justify-center text-[#050505] dark:text-[#E4E6EB]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-4 flex-1">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-xl font-extrabold text-[#050505] dark:text-[#E4E6EB]">
                      {selectedListing.title}
                    </h2>
                    {selectedListing.status === 'sold' && (
                      <span className="px-2 py-0.5 rounded bg-[#E41E3F] text-white text-xs font-bold">
                        SOLD
                      </span>
                    )}
                  </div>
                  <p className="text-2xl font-extrabold text-[#0866FF] tabular-nums mt-1">
                    {formatListingPrice(selectedListing.price, selectedListing.currency)}
                  </p>
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    <span>{selectedListing.location}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Listed {formatRelativeTime(timestampToMs(selectedListing.createdAt), language)}
                    </span>
                  </p>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap gap-2">
                  {selectedListing.sellerId === profile?.uid ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleToggleSold(selectedListing)}
                        className="flex-1 h-10 px-4 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-sm font-semibold text-[#050505] dark:text-[#E4E6EB]"
                      >
                        {selectedListing.status === 'available' ? 'Mark as Sold' : 'Relist Item'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(selectedListing)}
                        className="h-10 px-4 rounded-lg bg-[#E41E3F]/10 text-[#E41E3F] text-sm font-semibold flex items-center gap-1.5"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleMessageSeller(selectedListing)}
                      className="flex-1 h-10 px-4 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Send Seller a Message
                    </button>
                  )}

                  {profile && (
                    <button
                      type="button"
                      disabled={savingId === selectedListing.id}
                      onClick={() => void handleToggleSaveListing(selectedListing)}
                      className={`h-10 px-4 rounded-lg text-sm font-semibold flex items-center justify-center gap-1.5 border ${
                        savedItemIds.has(`listing_${selectedListing.id}`)
                          ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 border-[#0866FF]/30 text-[#0866FF]'
                          : 'bg-[#F0F2F5] dark:bg-[#3A3B3C] border-transparent text-[#050505] dark:text-[#E4E6EB]'
                      }`}
                    >
                      <Bookmark
                        className="w-4 h-4"
                        fill={savedItemIds.has(`listing_${selectedListing.id}`) ? 'currentColor' : 'none'}
                      />
                      <span>
                        {savedItemIds.has(`listing_${selectedListing.id}`) ? 'Saved' : 'Save Listing'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Details */}
                <div className="pt-3 border-t border-black/10 dark:border-white/10">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8] mb-1.5">
                    Details
                  </h3>
                  <p className="text-sm text-[#050505] dark:text-[#E4E6EB] whitespace-pre-wrap leading-relaxed">
                    {selectedListing.description || 'No additional description provided by seller.'}
                  </p>
                </div>

                {/* Seller Card */}
                <div className="pt-3 border-t border-black/10 dark:border-white/10">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8] mb-2">
                    Seller Information
                  </h3>
                  <Link
                    to={`/profile/${selectedListing.sellerId}`}
                    onClick={() => setSelectedListing(null)}
                    className="flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors"
                  >
                    <Avatar
                      name={usersById[selectedListing.sellerId]?.name || selectedListing.sellerName}
                      fileId={
                        usersById[selectedListing.sellerId]?.avatarFileId ??
                        selectedListing.sellerAvatarFileId
                      }
                      size="md"
                    />
                    <div>
                      <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                        {usersById[selectedListing.sellerId]?.name || selectedListing.sellerName}
                      </p>
                      <p className="text-xs text-[#0866FF] font-semibold">View Banglabook profile</p>
                    </div>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Listing Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Marketplace Listing"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
              <h2 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                Create New Listing
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] flex items-center justify-center text-[#050505] dark:text-[#E4E6EB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-4 space-y-3 max-h-[80vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                  Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="What are you selling?"
                  required
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                    Price
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    placeholder="0"
                    required
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] tabular-nums focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                    Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as 'BDT' | 'USD')}
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                  >
                    <option value="BDT">BDT (৳)</option>
                    <option value="USD">USD ($)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                    Category
                  </label>
                  <select
                    value={itemCategory}
                    onChange={(e) => setItemCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                  >
                    {MARKETPLACE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                    Condition
                  </label>
                  <select
                    value={condition}
                    onChange={(e) => setCondition(e.target.value as ListingCondition)}
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                  >
                    {LISTING_CONDITIONS.map((cond) => (
                      <option key={cond} value={cond}>
                        {cond}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                  Location
                </label>
                <input
                  type="text"
                  list="bd-locations"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g., Dhanmondi, Dhaka"
                  required
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                />
                <datalist id="bd-locations">
                  {BANGLADESH_LOCATIONS.map((loc) => (
                    <option key={loc} value={`${loc}, Bangladesh`} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe condition, features, pickup area..."
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                />
              </div>

              {/* Multi-photo upload */}
              <div>
                <label className="flex items-center gap-2 p-3 rounded-lg border border-dashed border-black/15 dark:border-white/15 cursor-pointer text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]">
                  <ImagePlus className="w-4 h-4 text-[#0866FF]" />
                  <span>
                    Upload product photos ({photoFiles.length}/6 selected — stored in Telegram Vault)
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files || []);
                      setPhotoFiles((prev) => [...prev, ...picked].slice(0, 6));
                    }}
                  />
                </label>

                {photoFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2 mt-2">
                    {photoFiles.map((file, idx) => (
                      <div
                        key={`${file.name}-${idx}`}
                        className="relative w-16 h-16 rounded-lg overflow-hidden border border-black/10 dark:border-white/10"
                      >
                        <img
                          src={URL.createObjectURL(file)}
                          alt={file.name}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          aria-label={`Remove ${file.name}`}
                          onClick={() =>
                            setPhotoFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {error && (
                <p className="text-xs text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {submitting ? 'Publishing...' : 'Publish Listing'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
