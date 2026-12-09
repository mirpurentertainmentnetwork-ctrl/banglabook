export interface BanglabookSticker {
  id: string;
  labelEn: string;
  labelBn: string;
  bg: string;
  emoji: string;
  text: string;
}

export const BANGLABOOK_EMOJIS = [
  '❤️', '👍', '😂', '😍', '🥰', '🎉', '🔥', '👏',
  '🙏', '🥳', '🤩', '😎', '😭', '😮', '🇧🇩', '⭐',
  '💚', '💛', '💜', '🚀', '✨', '☕', '🫖', '🏏',
];

export const BANGLABOOK_STICKERS: BanglabookSticker[] = [
  { id: 'stk_bhalobasha', labelEn: 'Love', labelBn: 'ভালোবাসা', bg: 'from-rose-500 to-pink-600', emoji: '❤️', text: 'ভালোবাসা' },
  { id: 'stk_shabash', labelEn: 'Awesome!', labelBn: 'শাবাশ!', bg: 'from-blue-500 to-indigo-600', emoji: '🙌', text: 'Shabash!' },
  { id: 'stk_cha_time', labelEn: 'Cha Time', labelBn: 'চা খাবো', bg: 'from-amber-500 to-orange-600', emoji: '🫖', text: 'Cha Time!' },
  { id: 'stk_sixer', labelEn: 'Sixer!', labelBn: 'ছক্কা!', bg: 'from-emerald-500 to-green-600', emoji: '🏏', text: 'SIXER!' },
  { id: 'stk_haha', labelEn: 'Haha!', labelBn: 'হাহা!', bg: 'from-yellow-400 to-amber-500', emoji: '🤣', text: 'HAHA!' },
  { id: 'stk_assalamu', labelEn: 'Salam!', labelBn: 'সালাম!', bg: 'from-teal-500 to-cyan-600', emoji: '🤲', text: 'Salam!' },
  { id: 'stk_shuvo', labelEn: 'Congrats!', labelBn: 'অভিনন্দন!', bg: 'from-purple-500 to-fuchsia-600', emoji: '🎉', text: 'Congrats!' },
  { id: 'stk_bujhsi', labelEn: 'Got it!', labelBn: 'বুঝছি', bg: 'from-sky-500 to-blue-600', emoji: '👌', text: 'Got It!' },
  { id: 'stk_miss_you', labelEn: 'Miss You', labelBn: 'মিস ইউ', bg: 'from-pink-500 to-rose-500', emoji: '🥺', text: 'Miss You' },
  { id: 'stk_fire', labelEn: 'On Fire!', labelBn: 'আগুন!', bg: 'from-orange-500 to-red-600', emoji: '🔥', text: 'ON FIRE!' },
  { id: 'stk_dhaka_vibes', labelEn: 'Dhaka Vibes', labelBn: 'ঢাকা ভাইবস', bg: 'from-emerald-600 to-teal-700', emoji: '🛺', text: 'Dhaka Vibes' },
  { id: 'stk_star', labelEn: 'Superstar', labelBn: 'সুপারস্টার', bg: 'from-amber-400 to-yellow-600', emoji: '⭐', text: 'Superstar' },
];

export function findStickerById(id: string | undefined): BanglabookSticker | undefined {
  if (!id) return undefined;
  return BANGLABOOK_STICKERS.find((s) => s.id === id);
}
