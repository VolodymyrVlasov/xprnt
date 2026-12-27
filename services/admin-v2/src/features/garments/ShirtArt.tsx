/** The flat picture of a T-shirt: outlines from the measurements, shadows and knit above the plain colour. */
import { memo, useId, useMemo } from 'react'

import { luminance, round1, shirtPaths } from './model/shirt'
import type { ShirtShape, ShirtSide } from './types'

interface Props {
  shape: ShirtShape
  side: ShirtSide
  hex: string
  /** only the outline: small thumbnails, where the fabric is not seen */
  plain?: boolean
}

export const ShirtArt = memo(function ShirtArt({ shape, side, hex, plain }: Props) {
  const id = useId()
  const p = useMemo(() => shirtPaths(shape), [shape])
  const back = side === 'back'
  const body = back ? p.back : p.front
  const collar = back ? p.backCollar : p.collar
  if (plain)
    return (
      <g stroke="#a1a1aa" strokeLinejoin="round">
        <path d={body} fill={hex} strokeWidth={9} />
        <path d={collar} fill={hex} strokeWidth={7} />
      </g>
    )

  // on dark fabric the light on a fold is seen better than its shadow
  const light = luminance(hex)
  const dark = light < 0.35
  const shade = dark ? 0.6 : 0.3
  const shine = dark ? 0.2 : light > 0.9 ? 0.9 : 0.3
  const line = dark ? 'rgba(255,255,255,.26)' : 'rgba(24,24,27,.3)'
  const tone = dark ? '#fff' : '#000'
  const { half, armY, sleeveTop, length } = p.points
  const ref = (k: string) => `url(#${id}${k})`
  return (
    <g>
      <defs>
        <clipPath id={`${id}clip`}>
          <path d={body} />
        </clipPath>
        <filter id={`${id}blur`} x="-10%" y="-10%" width="120%" height="120%">
          <feGaussianBlur stdDeviation="6" />
        </filter>
        <filter id={`${id}shadow`} x="-10%" y="-10%" width="120%" height="125%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
        <filter id={`${id}grain`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".55 .4" numOctaves="2" seed="4" />
          <feColorMatrix values="0 0 0 0 .5 0 0 0 0 .5 0 0 0 0 .5 0 0 0 1.5 -.62" />
        </filter>
        <pattern id={`${id}knit`} width="3" height="4" patternUnits="userSpaceOnUse">
          <path d="M0 0 1.5 2 3 0M0 4 1.5 6 3 4M0-2 1.5 0 3-2" fill="none" stroke={tone} strokeWidth=".7" strokeOpacity={dark ? 0.1 : 0.075} />
        </pattern>
        <linearGradient id={`${id}edge`} x1={-half} x2={half} y1="0" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopOpacity={shade * 0.5} />
          <stop offset=".13" stopOpacity="0" />
          <stop offset=".87" stopOpacity="0" />
          <stop offset="1" stopOpacity={shade * 0.5} />
        </linearGradient>
      </defs>
      <path d={p.back} transform="translate(0 7)" fill="#18181b" fillOpacity=".2" filter={ref('shadow')} />
      {!back && (
        <>
          <path d={p.hole} fill={hex} />
          <path d={p.hole} fill="#000" fillOpacity={dark ? 0.35 : 0.13} />
          <path d={p.innerCollar} fill={hex} />
          <path d={p.innerCollar} fill="#000" fillOpacity={dark ? 0.2 : 0.07} stroke={line} strokeWidth="1" />
        </>
      )}
      <path d={body} fill={hex} />
      <g clipPath={ref('clip')}>
        <rect x={-half} y={round1(armY)} width={2 * half} height={round1(length - armY + 8)} fill={ref('edge')} filter={ref('blur')} />
        <g filter={ref('blur')}>
          {p.folds.map((f, i) => (
            <g key={i}>
              <path d={f.d} fill="#000" fillOpacity={f.o * shade} />
              <path d={f.d} transform={`translate(${round1(f.w * 0.6)} ${round1(f.w * 0.7)})`} fill="#fff" fillOpacity={f.o * shine} />
            </g>
          ))}
        </g>
        <g fill="none" stroke="#000" filter={ref('blur')}>
          <path d={p.seams} strokeWidth="13" strokeOpacity={shade * 0.5} />
          <path d={body} strokeWidth="15" strokeOpacity={shade * 0.75} />
        </g>
        <path d={body} fill={ref('knit')} />
        <rect x={round1(-sleeveTop[0] - 20)} y="-10" width={round1(2 * sleeveTop[0] + 40)} height={length + 20} filter={ref('grain')} opacity={dark ? 0.1 : 0.09} />
      </g>
      <path d={collar} fill={hex} />
      <path d={collar} fill={tone} fillOpacity={dark ? 0.05 : 0.035} stroke={line} strokeWidth="1.1" />
      <g fill="none" stroke={line}>
        <path d={p.seams} strokeWidth="1.3" />
        <path d={p.stitch} strokeWidth=".9" strokeDasharray="4 2.2" />
        <path d={body} strokeWidth="1.2" />
      </g>
    </g>
  )
})
