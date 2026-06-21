import { Sparkles } from "lucide-react";

interface AICommentCardProps {
  comment: string;
  loading?: boolean;
}

/** AI 点评卡片 */
export function AICommentCard({ comment, loading }: AICommentCardProps) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-rule bg-gradient-to-br from-accent-dim to-accent2-dim p-4">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
        <div className="flex-1">
          <p className="text-xs font-semibold text-accent">AI 点评</p>
          {loading ? (
            <div className="mt-1 h-4 w-3/4 animate-pulse rounded bg-bg3" />
          ) : (
            <p className="mt-1 text-sm leading-relaxed text-ink">{comment}</p>
          )}
        </div>
      </div>
    </div>
  );
}
