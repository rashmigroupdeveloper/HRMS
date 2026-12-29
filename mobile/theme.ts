export const ink = '#212220'
export const paper = '#F8F6F0'
export const muted = '#656560'
export const fonts = {
  regular: 'Manrope_500Medium',
  medium: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  heavy: 'Manrope_800ExtraBold',
}
export const tints = {
  Marigold: ['#FFCF49','#FFF1CE','#FFB342','#D27225','#81401E','#44291E'],
  Apricot: ['#FFB983','#FFEEE0','#FFAE72','#DD6940','#9B4736','#51282D'],
  Rose: ['#FFACBA','#FFEDF2','#FFA8A2','#CB6279','#943D61','#491F3A'],
  Iris: ['#CBB7FF','#F2EAFF','#C6A6FC','#8B72CC','#574082','#302449'],
  Sky: ['#93D6FF','#EAF7FF','#8BC7F0','#528DC6','#2B5989','#182F50'],
  Lagoon: ['#74E1DC','#DEF8F8','#75D8D9','#219AA7','#146270','#153940'],
  Jade: ['#8BDDB3','#E8F7E9','#7BD0A3','#449971','#215D4D','#142F2A'],
  Lime: ['#CDE875','#F5FADC','#B6D867','#819F3F','#475C26','#29321E'],
  // The Rashmi Group logo: its red, black and sun. The accent is a brighter red, so dark text on it stays readable.
  Rashmi: ['#FF5A4F','#FFEDE6','#F6A461','#EB242A','#7A1518','#090F10'],
} as const
export type Tint = keyof typeof tints
