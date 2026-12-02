const KEY = 'pf.recentExercises';
const MAX = 10;

/** Nedavno izabrane vežbe u picker-u (samo na ovom uređaju). */
export function recentExerciseIds(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberExercise(id: string) {
  const next = [id, ...recentExerciseIds().filter((x) => x !== id)].slice(0, MAX);
  localStorage.setItem(KEY, JSON.stringify(next));
}
