import { Badge, Card, CardTitle, TextLink } from "@/components/ui/display";
import type { Step } from "@/lib/dashboard/words";

// The first things a new organisation does, in order, each with where it stands (see
// firstSteps in src/lib/dashboard/words.ts).
export function FirstSteps({ steps }: { steps: Step[] }) {
  return (
    <Card>
      <CardTitle>First steps</CardTitle>
      <p className="mt-1 text-sm text-muted">What to do first, in order.</p>
      <ol className="mt-5 space-y-6">
        {steps.map((step, index) => (
          <li key={step.key} className="flex gap-4">
            {/* The list is numbered for screen readers already. */}
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line-strong text-sm font-semibold text-navy"
            >
              {index + 1}
            </span>
            <div>
              <h3 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base font-semibold">
                {step.title}
                <Badge tone={step.state.tone}>{step.state.label}</Badge>
              </h3>
              <p className="mt-1 max-w-prose text-sm">{step.text}</p>
              {step.link ? (
                <p className="mt-2 text-sm">
                  <TextLink href={step.link.href}>{step.link.label}</TextLink>
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}
