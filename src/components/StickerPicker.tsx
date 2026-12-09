import { useState } from 'react';
import { Smile, Sticker } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { BANGLABOOK_EMOJIS, BANGLABOOK_STICKERS } from '../utils/stickers';

interface StickerPickerProps {
  onSelectEmoji: (emoji: string) => void;
  onSelectSticker: (stickerId: string) => void;
  onClose?: () => void;
}

export function StickerPicker({ onSelectEmoji, onSelectSticker, onClose }: StickerPickerProps) {
  const { language } = useApp();
  const [tab, setTab] = useState<'stickers' | 'emoji'>('stickers');

  return (
    <div className="w-72 rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden z-40">
      <div className="flex border-b border-[#E4E6EB] dark:border-[#3E4042]">
        <button
          type="button"
          onClick={() => setTab('stickers')}
          className={`flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
            tab === 'stickers'
              ? 'text-[#0866FF] border-b-2 border-[#0866FF]'
              : 'text-[#65676B] dark:text-[#B0B3B8]'
          }`}
        >
          <Sticker className="w-3.5 h-3.5" />
          <span>{language === 'bn' ? 'স্টিকার' : 'Stickers'}</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('emoji')}
          className={`flex-1 py-2 text-xs font-semibold flex items-center justify-center gap-1.5 ${
            tab === 'emoji'
              ? 'text-[#0866FF] border-b-2 border-[#0866FF]'
              : 'text-[#65676B] dark:text-[#B0B3B8]'
          }`}
        >
          <Smile className="w-3.5 h-3.5" />
          <span>{language === 'bn' ? 'ইমোজি' : 'Emoji'}</span>
        </button>
      </div>

      {tab === 'stickers' ? (
        <div className="p-2.5 grid grid-cols-3 gap-2 max-h-60 overflow-y-auto">
          {BANGLABOOK_STICKERS.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                onSelectSticker(s.id);
                onClose?.();
              }}
              className={`rounded-xl p-2 bg-gradient-to-br ${s.bg} text-white flex flex-col items-center justify-center gap-0.5 hover:scale-105 transition-transform shadow-sm`}
            >
              <span className="text-2xl leading-none">{s.emoji}</span>
              <span className="text-[10px] font-bold truncate max-w-full">
                {language === 'bn' ? s.labelBn : s.text}
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className="p-2.5 grid grid-cols-6 gap-1.5 max-h-60 overflow-y-auto">
          {BANGLABOOK_EMOJIS.map((em) => (
            <button
              key={em}
              type="button"
              onClick={() => onSelectEmoji(em)}
              className="h-9 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xl flex items-center justify-center"
            >
              {em}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
