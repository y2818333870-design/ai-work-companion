import { Repeat } from "lucide-react";
import { cn } from "@/lib/utils";

interface DeferBadgeProps {
  count: number;
  className?: string;
}

/** 顺延次数标签：橙色「已顺延N次」 */
export function DeferBadge({ count, className }: DeferBadgeProps) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-xs bg-warn-dim px-1 py-0.5 text-[10px] font-medium text-warn",
        className,
      )}
      aria-label={`已顺延 ${count} 次`}
      title={`已顺延 ${count} 次`}
    >
      <Repeat className="h-2.5 w-2.5" />
      已顺延{count}次
    </span>
  );
}
