import { createContext } from 'react'

export const tints = [
  { name: 'Marigold', color: '#f5c518', title: 'Golden hour', sky: '#f9dd91', haze: '#fff2cc', ink: '#242524' },
  { name: 'Apricot', color: '#ffa573', title: 'Desert drift', sky: '#ed8661', haze: '#ffe5b5', ink: '#382022' },
  { name: 'Rose', color: '#ff99b2', title: 'Cherry blossom', sky: '#e890a7', haze: '#ffede0', ink: '#381e30' },
  { name: 'Iris', color: '#b7a3ff', title: 'Lunar peaks', sky: '#241947', haze: '#d397de', ink: '#211a39' },
  { name: 'Sky', color: '#82c6ff', title: 'Above the clouds', sky: '#428fdb', haze: '#c8f1ff', ink: '#192d45' },
  { name: 'Lagoon', color: '#61d6c5', title: 'Island tide', sky: '#49b9c4', haze: '#fff6cb', ink: '#103336' },
  { name: 'Jade', color: '#89d999', title: 'Pine mist', sky: '#629e92', haze: '#e5f5d3', ink: '#142e2a' },
  { name: 'Lime', color: '#c0dd69', title: 'Tea gardens', sky: '#bcda83', haze: '#fff9c2', ink: '#28301a' },
  // The Rashmi Group logo's red, black and sun. The accent is a brighter red, so dark text on it stays readable.
  { name: 'Rashmi', color: '#ff5a4f', title: 'Steelworks sunrise', sky: '#f6a461', haze: '#ffe9d9', ink: '#090f10' },
] as const

export type Tint = typeof tints[number]
export const TintContext = createContext<Tint>(tints[0])
