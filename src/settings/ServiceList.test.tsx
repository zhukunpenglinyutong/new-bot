import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { ServiceList } from './ServiceList'

afterEach(cleanup)

it.each(['中转', 'Responses', '/messages'])('finds the custom endpoint by %s', async (query) => {
  render(<ServiceList connected={['custom']} onPick={() => {}} onClose={() => {}} />)
  await userEvent.type(screen.getByRole('searchbox'), query)
  expect(screen.getByRole('button', { name: /^自定义接口/ })).toBeInTheDocument()
})

it('says New Bot Key is coming soon when it is picked, without opening a form', async () => {
  const onPick = vi.fn()
  render(<ServiceList connected={[]} onPick={onPick} onClose={() => {}} />)

  await userEvent.click(screen.getByRole('button', { name: /New Bot Key/ }))

  expect(screen.getByText('筹备中，敬请期待')).toBeTruthy()
  expect(onPick).not.toHaveBeenCalled()
})

it('leaves New Bot Key out of a search it does not match', async () => {
  render(<ServiceList connected={[]} onPick={() => {}} onClose={() => {}} />)

  await userEvent.type(screen.getByRole('searchbox'), 'openai')

  expect(screen.queryByRole('button', { name: /New Bot Key/ })).toBeNull()
})
