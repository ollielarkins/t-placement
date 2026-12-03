import { THREAD_SIDES } from "@/lib/labels";

// Someone who has written on a thread, as thread_participants() describes them.
export type Participant = { full_name: string | null; side: string };

// What to call someone whose profile has no name in it. A message is never shown with
// nothing beside it: when a student's welfare is being discussed, who said what matters.
const UNNAMED: Record<string, string> = {
  student: "The student",
  employer: "A colleague",
  college: "A member of college staff",
  tplacement: "T-Placement",
};

function isOutsideSide(side: string): side is keyof typeof THREAD_SIDES {
  return Object.hasOwn(THREAD_SIDES, side);
}

// Who wrote a message, as an employer reading the thread sees it:
//   their own message          "Sam Tester (you)"
//   a colleague                "Robin Colleague"
//   anyone else, with a side   "Alex Student, student", "Chris College, college staff",
//                              "Pat Admin, T-Placement"
export function authorName(participant: Participant | undefined, isReader: boolean): string {
  const name = participant?.full_name?.trim();
  if (isReader) return name ? `${name} (you)` : "You";
  if (!participant) return "Someone on this thread";
  if (!name) return UNNAMED[participant.side] ?? "Someone on this thread";
  return isOutsideSide(participant.side) ? `${name}, ${THREAD_SIDES[participant.side]}` : name;
}
