/** Where the app goes once the welcome screen is done. Read once, then back to home. */
let next: "/" | "/hello" = "/";

const MET = "trinity.met";

export function goAfterWelcome(to: "/hello") {
  next = to;
}

export function greetNewcomer() {
  try {
    if (!localStorage.getItem(MET)) next = "/hello";
  } catch {
    // A browser without storage simply skips the greeting.
  }
}
export function markMet() {
  try {
    localStorage.setItem(MET, "1");
  } catch {
    // Nothing to remember it with.
  }
}
export function takeAfterWelcome() {
  const to = next;
  next = "/";
  return to;
}
