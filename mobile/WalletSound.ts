import { requireOptionalNativeModule } from 'expo'
import { useEffect, useRef } from 'react'
import { Platform } from 'react-native'
import { Asset } from 'expo-asset'
import { usePersonal } from './Choices'
import type { AudioPlayer } from 'expo-audio'

const tracks = {
  land: require('./wallet.wav'),
  reveal: require('./unseal.wav'),
  hide: require('./seal.wav'),
}
type Cue = keyof typeof tracks

// Browser media elements can stall at metadata until the first tap. Decode the
// three short clips ahead of time and start a fresh source for each gesture.
const decoded = new Map<Cue, AudioBuffer>()

export function useWarmWallet(enabled: boolean) {
  useEffect(() => {
    if (!enabled || Platform.OS !== 'web' || typeof OfflineAudioContext === 'undefined') return
    const decoder = new OfflineAudioContext(1, 1, 44100)
    for (const key of Object.keys(tracks) as Cue[]) {
      if (decoded.has(key)) continue
      fetch(Asset.fromModule(tracks[key]).uri)
        .then(response => response.arrayBuffer())
        .then(bytes => decoder.decodeAudioData(bytes))
        .then(buffer => decoded.set(key, buffer))
        .catch(() => {})
    }
  }, [enabled])
}

export function useWalletSound(active: boolean) {
  const enabled = usePersonal().choices.sound && active
  const web = useRef<AudioContext | null>(null)
  const previous = useRef<AudioBufferSourceNode | null>(null)
  const players = useRef(new Map<Cue, AudioPlayer>())
  useEffect(() => {
    if (!enabled) return
    if (Platform.OS === 'web') {
      if (typeof AudioContext === 'undefined') return
      const context = new AudioContext({ latencyHint: 'interactive' })
      web.current = context
      return () => {
        previous.current = null
        web.current = null
        void context.close().catch(() => {})
      }
    }
    if (!requireOptionalNativeModule('ExpoAudio')) return
    const audio = require('expo-audio') as typeof import('expo-audio')
    const bank = players.current
    for (const key of Object.keys(tracks) as Cue[]) {
      const player = audio.createAudioPlayer(tracks[key])
      player.volume = 0.62
      bank.set(key, player)
    }
    return () => {
      bank.forEach((player) => player.remove())
      bank.clear()
    }
  }, [enabled])

  return (key: Cue) => {
    if (!enabled) return
    const context = web.current
    if (context) {
      const buffer = decoded.get(key)
      if (!buffer) return
      if (context.state === 'suspended') void context.resume().catch(() => {})
      previous.current?.stop()
      const source = context.createBufferSource()
      source.buffer = buffer
      const gain = context.createGain()
      gain.gain.value = 0.62
      source.connect(gain).connect(context.destination)
      previous.current = source
      source.start()
      return
    }
    const cue = players.current.get(key)
    if (!cue) return
    // Keep the response synchronous with the gesture, even during rapid reversals.
    players.current.forEach((player) => {
      if (player !== cue && player.playing) player.pause()
    })
    if (cue.currentTime > 0) void cue.seekTo(0).catch(() => {})
    cue.play()
  }
}
