import { CheckCircle2, Clock } from 'lucide-react';
import { useState } from 'react';
import type { PostPoll } from '../types/banglabook';

interface PollCardProps {
  poll: PostPoll;
  currentUid: string;
  onVote: (optionId: string) => Promise<void>;
}

export function PollCard({ poll, currentUid, onVote }: PollCardProps) {
  const [voting, setVoting] = useState(false);
  const totalVotes = poll.options.reduce((sum, o) => sum + (o.votes || 0), 0);
  const myChoice = poll.votesByUid?.[currentUid];
  const isExpired = Boolean(poll.expiresAtMs && Date.now() > poll.expiresAtMs);

  async function handleSelect(optionId: string) {
    if (voting || isExpired || myChoice === optionId) return;
    setVoting(true);
    try {
      await onVote(optionId);
    } finally {
      setVoting(false);
    }
  }

  return (
    <div className="mt-2.5 rounded-xl border border-[#E4E6EB] dark:border-[#3E4042] bg-[#F7F8FA] dark:bg-[#18191A] p-3.5">
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <p className="font-bold text-sm text-[#050505] dark:text-[#E4E6EB]">
          {poll.question}
        </p>
        {poll.expiresAtMs && (
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] shrink-0">
            <Clock className="w-3 h-3" />
            <span>{isExpired ? 'Closed' : 'Active'}</span>
          </span>
        )}
      </div>

      <div className="space-y-2">
        {poll.options.map((opt) => {
          const pct = totalVotes > 0 ? Math.round(((opt.votes || 0) / totalVotes) * 100) : 0;
          const selected = myChoice === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              disabled={voting || isExpired}
              onClick={() => handleSelect(opt.id)}
              className={`w-full text-left rounded-lg border p-2.5 transition-colors ${
                selected
                  ? 'border-[#0866FF] bg-[#E7F3FF]/60 dark:bg-[#0866FF]/15'
                  : 'border-[#DADDE1] dark:border-[#3A3B3C] bg-white dark:bg-[#242526] hover:border-[#0866FF]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-sm font-medium text-[#050505] dark:text-[#E4E6EB]">
                <span className="flex items-center gap-1.5 min-w-0">
                  {selected && <CheckCircle2 className="w-4 h-4 text-[#0866FF] shrink-0" />}
                  <span className="truncate">{opt.text}</span>
                </span>
                <span className="text-xs font-bold tabular-nums text-[#65676B] dark:text-[#B0B3B8] shrink-0">
                  {pct}% ({opt.votes || 0})
                </span>
              </div>
              <progress
                value={pct}
                max={100}
                className="w-full h-1.5 mt-1.5 rounded-full overflow-hidden appearance-none [&::-webkit-progress-bar]:bg-[#E4E6EB] dark:[&::-webkit-progress-bar]:bg-[#3A3B3C] [&::-webkit-progress-value]:bg-[#0866FF] [&::-moz-progress-bar]:bg-[#0866FF]"
              />
            </button>
          );
        })}
      </div>

      <p className="mt-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
        {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
      </p>
    </div>
  );
}
