/** What a customer is told about their microphone must match what the app really does with it. */
export const voiceNote = (live: boolean) =>
  live
    ? "The microphone is used only when you start voice. Your browser turns speech into text and may send the audio to its own speech service."
    : "Voice is a demonstration in this release. The microphone is never used.";
