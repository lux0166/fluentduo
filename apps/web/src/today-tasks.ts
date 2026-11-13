type Task = { id: string; due_at: string };

// The API exposes submission state per assignment. Bound concurrent reads and
// stop once the dashboard is full; include overdue work in deadline order.
export async function pendingAssignments<T extends Task>(
  assignments: T[],
  submitted: (id: string) => Promise<boolean>,
) {
  const ordered = [...assignments].sort(
    (a, b) => Date.parse(a.due_at) - Date.parse(b.due_at) || a.id.localeCompare(b.id),
  );
  const pending: T[] = [];
  for (let start = 0; start < ordered.length && pending.length < 3; start += 4) {
    const batch = ordered.slice(start, start + 4);
    const states = await Promise.all(batch.map((assignment) => submitted(assignment.id)));
    pending.push(...batch.filter((_, index) => !states[index]));
  }
  return pending.slice(0, 3);
}

export function taskStatus(dueAt: string, now = Date.now()) {
  return Date.parse(dueAt) < now ? 'Quá hạn' : 'Chưa nộp';
}
