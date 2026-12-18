// Local browser speech preview for reviewed safety guidance.
// Clearly separated so an Amazon Polly presigned audio URL can replace it
// once the AWS backend endpoint is deployed.

export function canSpeakLocally(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window
}

export function speakGuidanceLocally(
  text: string,
  onEnd?: () => void,
): boolean {
  if (!canSpeakLocally()) return false
  try {
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(text)
    utterance.rate = 0.96
    utterance.pitch = 1
    utterance.lang = 'en-IN'
    utterance.onend = () => onEnd?.()
    utterance.onerror = () => onEnd?.()
    window.speechSynthesis.speak(utterance)
    return true
  } catch {
    return false
  }
}

export function stopLocalSpeech(): void {
  if (!canSpeakLocally()) return
  try {
    window.speechSynthesis.cancel()
  } catch {
    // Ignore browser speech cancellation failures.
  }
}
