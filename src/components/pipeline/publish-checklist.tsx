import { Badge } from "@/components/ui/display";
import type { PublishCheck } from "@/lib/listings/publish";

// What a listing needs before it can be published, each line marked "Done" or "To do" in
// words as well as colour.
export function PublishChecklist({ checks }: { checks: PublishCheck[] }) {
  return (
    <ul className="space-y-3 text-sm">
      {checks.map((check) => (
        <li key={check.key} className="flex items-start gap-3">
          <span className="w-14 shrink-0">
            <Badge tone={check.done ? "success" : "warning"}>{check.done ? "Done" : "To do"}</Badge>
          </span>
          <span>
            {check.label}
            {!check.done && check.detail ? <span className="block text-muted">{check.detail}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
