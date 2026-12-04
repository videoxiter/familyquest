import { useEffect, useId, useRef, useState } from 'react'
import type { RouteTheme } from '../lib/routeThemes'

const smoke = [0, 1, 2, 3, 4]
const sparks = [[313, 486], [322, 503], [334, 489], [326, 496], [315, 510], [340, 504]]
const fireflies = [[48, 428], [94, 455], [143, 489], [202, 442], [228, 515], [111, 522]]
const beacons = [[313, 528], [425, 463], [537, 427], [609, 394], [780, 394], [649, 104]]

export function RouteSceneMotion({ theme }: { theme: RouteTheme }) {
  const graphic = useRef<SVGSVGElement>(null)
  const [visible, setVisible] = useState(false)
  const id = useId()

  useEffect(() => {
    const node = graphic.current
    if (!node) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  return (
    <svg ref={graphic} className="route-scene-motion" data-moving={visible} viewBox="0 0 960 640" aria-hidden="true" focusable="false">
      {theme === 'winter' && <>
        <defs>
          <linearGradient id={`${id}-flame`} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#f07a28" stopOpacity=".24" />
            <stop offset=".58" stopColor="#ff8b29" />
            <stop offset="1" stopColor="#ffd16d" />
          </linearGradient>
          <linearGradient id={`${id}-core`} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#ffb24c" stopOpacity=".15" />
            <stop offset=".65" stopColor="#ffd985" />
            <stop offset="1" stopColor="#fff5bf" />
          </linearGradient>
          <radialGradient id={`${id}-smoke`}>
            <stop stopColor="#c6cedd" stopOpacity=".64" />
            <stop offset=".52" stopColor="#b9c5d6" stopOpacity=".38" />
            <stop offset="1" stopColor="#a1abcd" stopOpacity="0" />
          </radialGradient>
          <radialGradient id={`${id}-heat`}>
            <stop stopColor="#ffd394" stopOpacity=".52" />
            <stop offset="1" stopColor="#ffa443" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse className="scene-heat" cx="324" cy="511" rx="62" ry="38" fill={`url(#${id}-heat)`} />
        <g fill={`url(#${id}-smoke)`}>
          {smoke.map(index => <ellipse key={index} className="scene-smoke" cx="744" cy="130" rx="19" ry="12"
            style={{ animationDelay: `${-index * 0.94}s` }} />)}
        </g>
        <g fill={`url(#${id}-flame)`}>
          <path className="scene-flame scene-flame-main" d="M296 518C284 495 308 483 306 464C304 452 310 441 321 433C313 450 330 459 330 474C340 467 344 455 341 448C356 467 346 481 351 493C357 506 344 516 338 519Z" />
          <path className="scene-flame scene-flame-left" d="M303 517C292 509 287 501 294 487C300 475 301 465 297 456C313 464 316 477 312 491C327 495 319 509 316 517Z" />
          <path className="scene-flame scene-flame-right" d="M331 520C318 510 326 495 331 488C343 474 346 468 344 458C360 478 349 486 355 497C361 510 350 517 343 520Z" />
        </g>
        <path className="scene-flame scene-flame-core" fill={`url(#${id}-core)`}
          d="M306 516C306 504 317 496 317 489C320 481 320 474 316 467C333 480 326 491 337 494C346 504 339 513 335 518Z" />
        <g fill="#ffd675">
          {sparks.map(([x, y], index) => <circle key={x} className="scene-spark" cx={x} cy={y} r={index % 2 ? 1.5 : 2}
            style={{ animationDelay: `${-index * 0.39}s` }} />)}
        </g>
      </>}
      {theme === 'forest' && <>
        <g className="scene-stream" stroke="#dcf8ff" strokeWidth="2" fill="none" strokeLinecap="round">
          <path d="M341 372q24 1 43-6m-37 18q-29 12-55 10m-43 21q35 6 76-5m-66 32q37 1 61-9m-35 42q25 9 54 4m-69 25q46 9 83 21" />
          <path d="M349 388q21 2 38-6m-67 29q25 1 42-9m-34 37q-24 8-53 5m37 42q34 11 62 3m-37 42 21 9" />
        </g>
        <g fill="#ffe38c">
          {fireflies.map(([x, y], index) => <circle key={x} className="scene-firefly" cx={x} cy={y} r={index % 2 ? 2 : 2.8}
            style={{ animationDelay: `${-index * 0.86}s` }} />)}
        </g>
      </>}
      {theme === 'space' && <>
        <g fill="#ffe7ad">
          {beacons.map(([x, y], index) => <circle key={x} className="scene-beacon" cx={x} cy={y} r={index > 3 ? 4 : 7}
            style={{ animationDelay: `${-index * 0.47}s` }} />)}
        </g>
        <path className="scene-meteor" stroke="#cddffb" strokeWidth="2" fill="none" strokeLinecap="round" d="M678 67 638 89" />
      </>}
    </svg>
  )
}
