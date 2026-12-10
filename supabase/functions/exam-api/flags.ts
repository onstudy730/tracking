function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function newSalt(): string {
  return hex(crypto.getRandomValues(new Uint8Array(16)));
}

export async function hashFlag(salt: string, input: string, caseSensitive: boolean): Promise<string> {
  const value = caseSensitive ? input.trim() : input.trim().toLowerCase();
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${value}`))));
}

export async function matchesFlag(salt: string, stored: string, input: string, caseSensitive: boolean) {
  const actual = await hashFlag(salt, input, caseSensitive);
  if (actual.length !== stored.length) return false;
  let difference = 0;
  for (let i = 0; i < stored.length; i++) difference |= stored.charCodeAt(i) ^ actual.charCodeAt(i);
  return difference === 0;
}
