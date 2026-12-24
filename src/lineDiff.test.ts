import { expect, it } from 'vitest'
import { lineDiff } from './lineDiff'

const marks = (before: string, after: string) =>
  lineDiff(before.split('\n'), after.split('\n')).map(
    ({ kind, text }) => `${{ same: ' ', added: '+', removed: '-' }[kind]}${text}`,
  )

it('keeps unchanged lines and marks the ones removed and added in between', () => {
  expect(marks('a\nb\nc\nd', 'a\nx\nc\nd\ne')).toEqual([' a', '-b', '+x', ' c', ' d', '+e'])
})

it('finds lines kept between changes, not only at the ends', () => {
  expect(marks('1\n2\n3\n4\n5', '0\n2\n3\n9\n5')).toEqual(['-1', '+0', ' 2', ' 3', '-4', '+9', ' 5'])
})

it('shows identical texts as all kept', () => {
  expect(marks('a\nb', 'a\nb')).toEqual([' a', ' b'])
})
