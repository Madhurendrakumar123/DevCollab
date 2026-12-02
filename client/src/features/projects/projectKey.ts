/** Mirrors server/src/modules/projects/project.validation.js: /^[A-Z][A-Z0-9]{1,5}$/ */
export const PROJECT_KEY_PATTERN = /^[A-Z][A-Z0-9]{1,5}$/;
export const PROJECT_KEY_MAX = 6;

export const isValidProjectKey = (key: string): boolean => PROJECT_KEY_PATTERN.test(key);

/** Normalises whatever the user types into key characters (uppercase A-Z / 0-9, at most 6). */
export const sanitizeProjectKey = (raw: string): string => raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, PROJECT_KEY_MAX);

/**
 * Suggests a key from a project name, always satisfying the server rule when it returns something.
 *   "Website redesign" -> "WR"   (initials of 2+ words)
 *   "Website"          -> "WEB"  (first letters of a single word)
 *   "3D Viewer"        -> "VIE"  (words must start with a letter)
 * Returns "" when no valid key can be derived (the user then types one).
 */
export function suggestProjectKey(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .split(/\s+/)
    .filter((w) => /^[a-zA-Z]/.test(w));
  if (!words.length) return "";
  const key = words.length > 1
    ? words.map((w) => w[0]).join("").slice(0, 4)
    : words[0].slice(0, 3);
  const candidate = sanitizeProjectKey(key);
  return isValidProjectKey(candidate) ? candidate : "";
}
