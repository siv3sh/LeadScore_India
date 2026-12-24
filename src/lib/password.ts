export const MIN_PASSWORD = 8;

/** The rules shown while someone types, each with whether it is met yet. */
export function passwordRules(password: string): { text: string; met: boolean }[] {
  return [
    { text: `At least ${MIN_PASSWORD} characters`, met: password.length >= MIN_PASSWORD },
    { text: 'A letter', met: /\p{L}/u.test(password) },
    { text: 'A number', met: /\d/.test(password) },
  ];
}

// The passwords attackers try first: a common word dressed up with digits or symbols.
const COMMON =
  /^(pass(word|w0rd)?|p@ssw(o|0)rd|qwerty(uiop)?|asdf(ghjkl)?|abcd?(efgh?)?|welcome|admin|login|iloveyou|letmein|india|kerala|test(ing)?|leadscore)[\W\d_]*$/i;

/** Why a new password is not good enough, or null. `email` catches people reusing it. */
export function passwordProblem(password: string, email = ''): string | null {
  const missing = passwordRules(password).find((rule) => !rule.met);
  if (missing) return `Your password needs: ${missing.text.toLowerCase()}.`;
  if (password.length > 200) return 'That password is too long.';
  const name = email.split('@')[0].toLowerCase();
  const usesEmail = name.length >= 4 && password.toLowerCase().includes(name);
  if (COMMON.test(password) || new Set(password).size < 4 || usesEmail) {
    return 'That password is too easy to guess. Try a few words and a number.';
  }
  return null;
}
