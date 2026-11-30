/** "+ ADD AN ENJOYMENT MISSION", "+ ADD A BOND MISSION" (Jason, 2026-11-30). */
export function addMissionLabel(domain: string): string {
  const name = domain.toUpperCase();
  return `+ ADD ${/^[AEIOU]/.test(name) ? "AN" : "A"} ${name} MISSION`;
}
