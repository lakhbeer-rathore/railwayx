export const maxPasswordBytes = 256;
const encoder = new TextEncoder();

export const passwordRequirements = [
  { label: 'At least 8 characters', test: value => [...value].length >= 8 },
  { label: 'At least one letter (uppercase or lowercase)', test: value => /\p{L}/u.test(value) },
  { label: 'At least one digit (0–9)', test: value => /[0-9]/.test(value) },
  { label: 'At least one special character (such as !, #, or $)', test: value => /[\p{P}\p{S}]/u.test(value) },
  { label: 'At most 256 UTF-8 bytes', test: value => encoder.encode(value).length <= maxPasswordBytes },
];

export function newPasswordError(password, confirmation) {
  if (typeof password !== 'string') return 'Enter a password';
  const unmet = passwordRequirements.filter(rule => !rule.test(password));
  if (unmet.length) return 'Password requirements: ' + unmet.map(rule => rule.label.toLowerCase()).join(', ');
  if (password !== confirmation) return 'Passwords must match';
  return null;
}
