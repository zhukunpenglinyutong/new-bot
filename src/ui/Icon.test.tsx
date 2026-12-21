import { cleanup, render } from '@testing-library/react'
import { afterEach, assert, expect, it } from 'vitest'
import { Icon } from './Icon'

afterEach(cleanup)

it('keeps the gear teeth aligned after a quarter turn around the hub', () => {
  const points = outlineOf('gear')
  const quarter = points.length / 4
  const rotated = points.map(([left, top]) => [expect.closeTo(24 - top), left])
  expect([...points.slice(quarter), ...points.slice(0, quarter)]).toEqual(rotated)
})

it('keeps both sides of the pin symmetric about its needle', () => {
  const points = outlineOf('pin')
  const reflected = points.map(([left, top]) => [24 - top, 24 - left])
  expect(points.toReversed()).toEqual(reflected)
})

function outlineOf(name: 'gear' | 'pin') {
  const { container } = render(<Icon name={name} />)
  const points = container.querySelector('polygon')?.getAttribute('points')
  assert(points, `Draw the ${name} outline as a closed polygon`)
  return points
    .trim()
    .split(/\s+/)
    .map((pair) => pair.split(',').map(Number))
}
