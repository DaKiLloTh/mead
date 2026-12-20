/** The name Homebrew gives a tap: lower case, without the repository's "homebrew-" prefix. */
export function tapNameFor(typed: string): string {
  return typed.trim().toLowerCase().replace('/homebrew-', '/')
}

const signInFailedRe =
  /terminal prompts disabled|could not read (username|password|from remote repository)|permission denied|authentication failed|host key verification failed/i

// ssh ends with "Could not read from remote repository" for these too.
const unreachableRe = /could not resolve|connection (refused|timed out|closed|reset)|no route to host/i

/** Whether a failed tap was git being turned away, or having nothing to sign in with. */
export function gitCouldNotSignIn(output: string): boolean {
  return signInFailedRe.test(output) && !unreachableRe.test(output)
}
