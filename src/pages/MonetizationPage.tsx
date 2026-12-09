import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowDownLeft, ArrowUpRight, Sparkles, Star } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import type { StarTransaction } from '../types/banglabook';
import { timestampToMs } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

export function MonetizationPage() {
  const { profile } = useAuth();
  const { language } = useApp();

  const [received, setReceived] = useState<StarTransaction[]>([]);
  const [sent, setSent] = useState<StarTransaction[]>([]);

  useEffect(() => {
    if (!profile) return;
    const unsubRec = onSnapshot(
      query(collection(db, 'star_transactions'), where('recipientId', '==', profile.uid)),
      (snap) => {
        setReceived(
          snap.docs
            .map((d) => d.data() as StarTransaction)
            .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt))
        );
      }
    );
    const unsubSent = onSnapshot(
      query(collection(db, 'star_transactions'), where('senderId', '==', profile.uid)),
      (snap) => {
        setSent(
          snap.docs
            .map((d) => d.data() as StarTransaction)
            .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt))
        );
      }
    );
    return () => {
      unsubRec();
      unsubSent();
    };
  }, [profile?.uid]);

  if (!profile) return null;

  const balance = profile.starBalance || 0;
  const totalSent = sent.reduce((s, item) => s + (item.amount || 0), 0);

  return (
    <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
      <div className="rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 text-white p-6 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wider font-bold text-white/85 flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              <span>{t(language, 'monetization')}</span>
            </p>
            <h1 className="text-3xl font-extrabold mt-1 flex items-center gap-2">
              <Star className="w-8 h-8 fill-white" />
              <span>{balance.toLocaleString()} Stars</span>
            </h1>
            <p className="text-xs text-white/90 mt-1">
              Earn Banglabook Stars when fans tip your Live Broadcasts and Reels.
            </p>
          </div>
          <div className="px-4 py-2.5 rounded-xl bg-black/20 text-right">
            <p className="text-[11px] text-white/80">Estimated Creator Value</p>
            <p className="text-lg font-extrabold">৳{(balance * 1.2).toLocaleString()}</p>
            <p className="text-[11px] text-white/80">Sent by you: {totalSent} ⭐</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-4 shadow-sm">
          <h2 className="font-bold text-sm text-[#050505] dark:text-[#E4E6EB] flex items-center gap-1.5 mb-3">
            <ArrowDownLeft className="w-4 h-4 text-emerald-500" />
            <span>Stars Received ({received.length})</span>
          </h2>
          <div className="space-y-2.5">
            {received.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C]">
                <div>
                  <p className="font-bold text-[#050505] dark:text-[#E4E6EB]">{tx.senderName}</p>
                  <p className="text-[#65676B] dark:text-[#B0B3B8] capitalize">
                    on {tx.targetType} • {new Date(timestampToMs(tx.createdAt) || Date.now()).toLocaleDateString()}
                  </p>
                </div>
                <span className="font-extrabold text-amber-600 dark:text-amber-400">
                  +{tx.amount} ⭐
                </span>
              </div>
            ))}
            {received.length === 0 && (
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                No Stars received yet. Go Live or post Reels so fans can support you!
              </p>
            )}
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-4 shadow-sm">
          <h2 className="font-bold text-sm text-[#050505] dark:text-[#E4E6EB] flex items-center gap-1.5 mb-3">
            <ArrowUpRight className="w-4 h-4 text-[#0866FF]" />
            <span>Stars Sent ({sent.length})</span>
          </h2>
          <div className="space-y-2.5">
            {sent.map((tx) => (
              <div key={tx.id} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C]">
                <div>
                  <p className="font-bold text-[#050505] dark:text-[#E4E6EB]">To {tx.recipientName}</p>
                  <p className="text-[#65676B] dark:text-[#B0B3B8] capitalize">
                    on {tx.targetType} • {new Date(timestampToMs(tx.createdAt) || Date.now()).toLocaleDateString()}
                  </p>
                </div>
                <span className="font-extrabold text-[#0866FF]">
                  -{tx.amount} ⭐
                </span>
              </div>
            ))}
            {sent.length === 0 && (
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                You haven't sent Stars yet.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
