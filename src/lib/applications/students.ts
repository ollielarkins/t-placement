import "server-only";
import { getClient } from "@/lib/auth/session";
import { rowsOf } from "@/lib/errors";
import { studentName } from "./words";

// What an employer may know about a student: their name, their college once the college has
// confirmed them, their route and their T Level subject. Nothing else.
//
// The name comes from the student's profile and the rest from employer_student_summaries(),
// which the database provides for exactly this. The students table is never read here: it
// holds dates of birth, addresses and phone numbers, and employers must not see them.
export type StudentSummary = {
  name: string;
  // Null until the college has confirmed the student is theirs.
  college: string | null;
  route: string | null;
  subject: string | null;
};

const UNKNOWN_STUDENT: StudentSummary = { name: studentName(null), college: null, route: null, subject: null };

export async function getStudents(studentIds: string[]): Promise<Map<string, StudentSummary>> {
  const ids = [...new Set(studentIds)];
  const students = new Map<string, StudentSummary>();
  if (ids.length === 0) return students;

  const supabase = await getClient();
  const [profiles, summaries] = await Promise.all([
    supabase.from("profiles").select("id, full_name").in("id", ids),
    supabase.rpc("employer_student_summaries").in("student_id", ids),
  ]);
  const names = new Map(rowsOf(profiles, "Reading students' names").map((profile) => [profile.id, profile.full_name]));
  // The generated types say these are never null, but a student who has not been confirmed
  // has no college name, and one part-way through signing up may have no route.
  const details = new Map(
    (rowsOf(summaries, "Reading students' colleges and routes") as {
      student_id: string;
      college_name: string | null;
      route_name: string | null;
      t_level_subject: string | null;
    }[]).map((summary) => [summary.student_id, summary]),
  );

  for (const id of ids) {
    const summary = details.get(id);
    students.set(id, {
      name: studentName(names.get(id)),
      college: summary?.college_name?.trim() || null,
      route: summary?.route_name?.trim() || null,
      subject: summary?.t_level_subject?.trim() || null,
    });
  }
  return students;
}

// For a row whose student could not be read at all (it should not happen).
export function studentOr(students: Map<string, StudentSummary>, id: string): StudentSummary {
  return students.get(id) ?? UNKNOWN_STUDENT;
}
