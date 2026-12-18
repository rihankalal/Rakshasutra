// Spoken alerts. The clips are decoded when the ride starts, so a voice begins at once with its
// screen, and a silent signal keeps Bluetooth helmets and earphones awake so they don't miss the start.

const TYPES = ['kite', 'string']
const LANGS = ['en', 'hi', 'mr']
const GAIN = { en: 2.2, hi: 2.2, mr: 1 } // the English and Hindi clips are recorded about 7 dB quieter

const clipUrl = (type, lang) => `/voice/${type}-${lang}.mp3`

/**
 * Call from the tap that starts the ride: browsers allow sound only after a tap.
 * @returns {{ say: (type: string, lang: string) => void, speaking: () => string | null, stop: () => void }}
 */
export function createVoice() {
  // Plain audio element: the fallback while clips load, or where Web Audio is missing
  const element = new Audio(clipUrl('kite', 'en'))
  element.volume = 0
  element.play().then(() => element.volume === 0 && element.pause()).catch(() => {})

  const ctx = window.AudioContext ? new AudioContext() : null
  const clips = new Map()
  let now = null // { type, source } while a decoded clip plays
  if (ctx) {
    const hum = new OscillatorNode(ctx, { frequency: 30 })
    hum.connect(new GainNode(ctx, { gain: 0.0005 })).connect(ctx.destination) // far too quiet to hear
    hum.start()
    for (const type of TYPES) {
      for (const lang of LANGS) {
        const url = clipUrl(type, lang)
        fetch(url)
          .then((r) => r.arrayBuffer())
          .then((b) => ctx.decodeAudioData(b))
          .then((clip) => clips.set(url, clip))
          .catch(() => {}) // the audio element still plays it
      }
    }
  }

  function stop() {
    now?.source.stop()
    now = null
    element.pause()
  }

  return {
    say(type, lang) {
      stop()
      const url = clipUrl(type, lang)
      ctx?.resume().catch(() => {}) // a phone call can pause it
      if (clips.has(url) && ctx.state === 'running') {
        const source = new AudioBufferSourceNode(ctx, { buffer: clips.get(url) })
        source.connect(new GainNode(ctx, { gain: GAIN[lang] })).connect(ctx.destination)
        const mine = { type, source }
        source.onended = () => { if (now === mine) now = null }
        now = mine
        source.start()
        return
      }
      element.src = url
      element.volume = 1
      element.play().catch(() => {})
    },
    /** The type being spoken right now, or null. */
    speaking() {
      if (now) return now.type
      if (element.paused || element.volume === 0) return null
      return element.src.includes('/string-') ? 'string' : 'kite'
    },
    stop() {
      stop()
      ctx?.close().catch(() => {})
    },
  }
}
