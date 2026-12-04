import { THREAD_SIDES } from "@/lib/labels";

// Someone who has written on a thread, as thread_participants() describes them.
export type Participant = { full_name: string | null; side: string };

// The side of a thread someone is on, from the role on their profile: the same answer
// thread_participants() gives. Used where a profile can be read without asking it.
export function sideOf(role: string | null | undefined): string {
  if (role === "student" || role === "employer" || role === "college") return role;
  return role === "admin" ? "tplacement" : "other";
}

// What to call someone whose profile has no name in it. A message is never shown with
// nothing beside it: when a student's welfare is being discussed, who said what matters.
const UNNAMED: Record<string, string> = {
  student: "The student",
  employer: "A colleague",
  college: "A member of college staff",
  tplacement: "T-Placement",
};

const UNKNOWN = "Someone on this thread";

function isOutsideSide(side: string): side is keyof typeof THREAD_SIDES {
  return Object.hasOwn(THREAD_SIDES, side);
}

// Who wrote a message whose writer's account has since been deleted. The message keeps the
// side it came from, so the reader can still tell which side said what. On the employer's
// own side it is a former colleague, shown like a colleague: with no side.
export function deletedAuthorName(side: string | null | undefined): string {
  return side && isOutsideSide(side) ? `Deleted account, ${THREAD_SIDES[side]}` : "Deleted account";
}

// Who wrote a message, as an employer reading the thread sees it:
//   their own message          "Sam Tester (you)"
//   a colleague                "Robin Colleague"
//   anyone else, with a side   "Alex Student, student", "Chris College, college staff",
//                              "Pat Admin, T-Placement"
export function authorName(participant: Participant | undefined, isReader: boolean): string {
  const name = participant?.full_name?.trim();
  if (isReader) return name ? `${name} (you)` : "You";
  if (!participant) return UNKNOWN;
  // hasOwn, so that a side the database might one day invent cannot pick up something
  // that every object has, such as "toString".
  if (!name) return Object.hasOwn(UNNAMED, participant.side) ? (UNNAMED[participant.side] ?? UNKNOWN) : UNKNOWN;
  return isOutsideSide(participant.side) ? `${name}, ${THREAD_SIDES[participant.side]}` : name;
}
