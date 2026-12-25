import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import type { RallyScanClient, RallyScanState } from '~/lib/rallyScan'
import RallyScanDialog from './RallyScanDialog.vue'

const global = {
  renderStubDefaultSlot: true,
  stubs: {
    UiAnimatedModal: { template: '<section><slot /><slot name="footer" /></section>' },
    UiButton: { template: '<button :disabled="$attrs.disabled"><slot /></button>' },
    DialogDescription: { template: '<p><slot /></p>' },
  },
}
const completed: RallyScanState = {
  scan_run_id: 'run',
  status: 'COMPLETED',
  progress: 1,
  error_message: null,
  accepted_count: 0,
  dismissed_count: 0,
  proposals: [
    { proposal_id: 'sure', start_us: '3725000000', end_us: '3740000000', confidence: 0.93 },
    { proposal_id: 'unsure', start_us: '3760000000', end_us: '3771000000', confidence: 0.55 },
  ],
}
const setup = async (state: RallyScanState | null, client: Partial<RallyScanClient> = {}) => {
  const api = {
    load: vi.fn().mockResolvedValue(state),
    start: vi.fn().mockResolvedValue(undefined),
    cancel: vi.fn(),
    follow: vi.fn().mockResolvedValue(undefined),
    accept: vi.fn().mockResolvedValue([]),
    dismiss: vi.fn().mockResolvedValue(undefined),
    ...client,
  }
  const wrapper = mount(RallyScanDialog, {
    props: { open: true, matchId: 'match', captureSessionId: 'capture', client: api },
    global,
  })
  await flushPromises()
  return { api, wrapper }
}
const button = (wrapper: Awaited<ReturnType<typeof setup>>['wrapper'], text: string) =>
  wrapper.findAll('button').find(item => item.text().includes(text))!

describe('RallyScanDialog', () => {
  it('bulk-accepts only confident proposals and reports what was not created', async () => {
    const accept = vi
      .fn()
      .mockResolvedValue([
        { proposal_id: 'sure', rally_id: null, accepted: false, message: '與既有回合重疊' },
      ])
    const { wrapper } = await setup(completed, { accept })
    expect(wrapper.text()).toContain('1:02:05')
    await button(wrapper, '接受信心高的 1 個').trigger('click')
    await flushPromises()
    expect(accept).toHaveBeenCalledWith(['sure'])
    expect(wrapper.text()).toContain('與既有回合重疊')
    expect(wrapper.emitted('changed')).toBeUndefined()
  })
  it('refreshes the match after a draft is created', async () => {
    const accept = vi
      .fn()
      .mockResolvedValue([{ proposal_id: 'sure', rally_id: 'r', accepted: true, message: null }])
    const { wrapper } = await setup(completed, { accept })
    await button(wrapper, '接受信心高的').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })
  it('lets the operator look before deciding', async () => {
    const { wrapper } = await setup(completed)
    await wrapper.get('[aria-label="跳到 1:02:05"]').trigger('click')
    expect(wrapper.emitted('seek')).toEqual([['3725000000']])
  })
  it('starts the first scan on request only', async () => {
    const { api, wrapper } = await setup(null)
    expect(wrapper.text()).toContain('還沒處理')
    expect(api.start).not.toHaveBeenCalled()
    await button(wrapper, '只找回合').trigger('click')
    await flushPromises()
    expect(api.start).toHaveBeenCalledWith('match', 'capture', false)
  })
  it('runs the whole match by itself when asked to', async () => {
    const { api, wrapper } = await setup(null)
    await button(wrapper, '全自動').trigger('click')
    await flushPromises()
    expect(api.start).toHaveBeenCalledWith('match', 'capture', true)
  })
  it('says why an automatic run stopped', async () => {
    const { wrapper } = await setup({ ...completed, error_message: '自動處理已停止：已登出' })
    expect(wrapper.text()).toContain('自動處理已停止：已登出')
  })
  it('shows what the AI sees while the video arrives and can be paused', async () => {
    const { api, wrapper } = await setup({
      ...completed,
      status: 'RUNNING',
      live: true,
      following: true,
      end_us: '3725000000',
      open_start_us: '3720000000',
      found: [{ start_us: '0', end_us: '1' }],
    })
    expect(wrapper.text()).toContain('AI 看到 1:02:05 · 1 球 · 這球進行中')
    expect(button(wrapper, '全自動')).toBeUndefined()
    await wrapper.get('[role="switch"]').trigger('click')
    await flushPromises()
    expect(api.follow).toHaveBeenCalledWith('match', 'capture', false)
  })
})
