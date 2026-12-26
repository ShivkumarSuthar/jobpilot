/* The headline of an error popup, read from what the message says. One fixed line for everything ("Can't do that
   yet") made no sense over "Incorrect email or password" (user, 2026-12-26). First match wins.
   The extension has the same list (ERROR_TITLES in extension/panel.js): change both. */
const ERROR_TITLES: [RegExp, string][] = [
  [/incorrect email or password/i, "Wrong email or password"],
  [/password is wrong|^wrong password/i, "Wrong password"],
  [/already exists/i, "You already have an account"],
  [/\bcode\b.*(wrong|expired|incorrect)|(wrong|invalid|incorrect|already used)\b.*\bcode\b/i, "That code didn't work"],
  [/offline|internet connection/i, "You're offline"],
  [/log in again/i, "You've been logged out"],
  [/too (large|big|long)|under \d+ ?MB/i, "That's too big"],
  [/too many|please wait|used up|try again (in an?|in \d+|tomorrow)|last hour/i, "Please wait a little"],
  [/expired|no longer/i, "This has expired"],
  [/(isn't|aren't|not) (set up|switched on|available)|turned off|coming soon|are closed/i, "Not available right now"],
  [/must be|at least \d|valid (email|web|link)/i, "Please check this"],
  [/^(please )?(enter|add|type|write|choose|upload|paste|select|pick|fill|tell|build|create|find|mark|check)\b|first\b/i, "One thing first"],
  [/could ?n[o']t|can't/i, "That didn't work"],
];

export function errorTitle(message: string): string {
  return ERROR_TITLES.find(([words]) => words.test(message))?.[1] ?? "Please check this";
}

/** The message under that headline: says what to do where the server's words only repeat the headline. */
export function errorText(message: string): string {
  return /^incorrect email or password\.?$/i.test(message.trim())
    ? "Check both and try again. If you don't remember the password, use “Forgot password?”."
    : message;
}
