import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, type Ref } from 'vue'
import { createMemoryHistory, createRouter, RouterView, useRoute, useRouter } from 'vue-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('choices of the coach in the address', () => {
  let choices: Record<string, Ref<string | null>>
  beforeEach(() => {
    vi.resetModules()
    vi.stubGlobal('useRoute', useRoute)
    vi.stubGlobal('useRouter', useRouter)
    choices = {}
  })
  afterEach(() => vi.unstubAllGlobals())

  async function open(address: string) {
    const { useMatchChoice } = await import('./useMatchChoice')
    const page = () =>
      defineComponent({
        setup() {
          choices.set = useMatchChoice('set', value => /^\d+$/.test(value))
          choices.show = useMatchChoice('show')
          return () => h('p')
        },
      })
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/matches/:matchId/live', component: page() },
        { path: '/matches/:matchId/rallies', component: page() },
      ],
    })
    await router.push(address)
    const wrapper = mount({ render: () => h(RouterView) }, { global: { plugins: [router] } })
    await flushPromises()
    return { router, wrapper }
  }

  it('writes choices of one moment into one address and keeps the rest', async () => {
    const { router, wrapper } = await open('/matches/a/live?x=1')
    choices.set!.value = '2'
    choices.show!.value = 'spike'
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ x: '1', set: '2', show: 'spike' })
    choices.show!.value = null
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({ x: '1', set: '2' })
    wrapper.unmount()
  })

  it('starts the next page of the same match with the last choice', async () => {
    const { router, wrapper } = await open('/matches/a/live')
    choices.set!.value = '2'
    await flushPromises()
    await router.push('/matches/a/rallies')
    await flushPromises()
    expect(choices.set!.value).toBe('2')
    expect(router.currentRoute.value.query).toEqual({ set: '2' })
    await router.push('/matches/b/live')
    await flushPromises()
    expect(router.currentRoute.value.query).toEqual({})
    wrapper.unmount()
  })

  it('follows the address and ignores what is not valid', async () => {
    const { router, wrapper } = await open('/matches/a/live?set=x')
    expect(choices.set!.value).toBeNull()
    await router.replace('/matches/a/live?set=3')
    await flushPromises()
    expect(choices.set!.value).toBe('3')
    wrapper.unmount()
  })
})
