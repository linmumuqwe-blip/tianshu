import { mockUseQuery } from '@test-mocks/renderer/useDataApi'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Fragment, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { startCherryCloudSubscription } from '@renderer/services/cherryCloudSubscription'

import { CherryCloudModelSelector } from '../CherryCloudModelSelector'

vi.unmock('@cherrystudio/ui')
vi.mock('@renderer/components/VirtualList', () => ({
  DynamicVirtualList: ({
    list,
    children
  }: {
    list: { key: string }[]
    children: (item: any, index: number) => ReactNode
  }) => list.map((item, index) => <Fragment key={item.key}>{children(item, index)}</Fragment>)
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => (key === 'settings.subscription.go_to_subscribe' ? 'Subscribe' : key) })
}))
const plans = vi.hoisted(() => ({ phase: 'signed-out' as 'signed-out' | 'signed-in' }))
vi.mock('@renderer/hooks/useCherryCloudPlans', () => ({
  useCherryCloudPlans: () => ({
    session: { status: { phase: plans.phase } },
    plansQuery: {},
    activePaid: undefined,
    upcomingPaid: undefined,
    isPlansReady: plans.phase === 'signed-in'
  })
}))
const availability = vi.hoisted(() => ({
  hidesEveryModel: true,
  amdLocked: [] as { id: string; display_name: string; available_features: ('chat' | 'translate')[] }[]
}))
vi.mock('@renderer/hooks/useCherryCloudModelAvailability', () => ({
  useCherryCloudModelAvailability: () => ({
    isModelHidden: () => availability.hidesEveryModel,
    isModelFree: (model: { providerId: string }) => model.providerId === 'cherryai',
    isModelUnavailable: () => false,
    getModelDescription: () => undefined,
    isAvailabilityReady: true,
    availabilityError: undefined,
    amdActivationRequiredModels: availability.amdLocked,
    signInRequiredModels: []
  })
}))
vi.mock('@renderer/services/cherryCloudSubscription', () => ({
  startCherryCloudSubscription: vi.fn(async () => undefined)
}))

beforeEach(() => {
  vi.clearAllMocks()
  plans.phase = 'signed-out'
  mockUseQuery.mockReturnValue({
    data: [],
    isLoading: false,
    isRefreshing: false,
    refetch: vi.fn(async () => undefined),
    mutate: vi.fn(async () => undefined)
  })
})

describe('Cloud selector subscription entries', () => {
  it('offers no header subscription before sign-in', () => {
    render(
      <CherryCloudModelSelector
        multiple={false}
        open
        onSelect={vi.fn()}
        trigger={<button type="button">Models</button>}
      />
    )
    expect(screen.queryByRole('button', { name: 'Subscribe' })).not.toBeInTheDocument()
  })

  it('opens the subscription flow from an empty selector for an unsubscribed account', async () => {
    plans.phase = 'signed-in'
    const user = userEvent.setup()
    render(
      <CherryCloudModelSelector
        multiple={false}
        open
        onSelect={vi.fn()}
        trigger={<button type="button">Models</button>}
      />
    )
    const entry = await screen.findByRole('button', { name: 'Subscribe' })
    await user.click(entry)
    expect(startCherryCloudSubscription).toHaveBeenCalledOnce()
  })

  it('keeps empty capability-only pickers free of unrelated marketing', () => {
    render(
      <CherryCloudModelSelector
        multiple={false}
        open
        showSubscriptionOffers={false}
        onSelect={vi.fn()}
        trigger={<button type="button">Models</button>}
      />
    )
    expect(screen.queryByRole('button', { name: 'Subscribe' })).not.toBeInTheDocument()
  })
})
// Tianshu filters the built-in `cherryai` / `cherryin` providers out of `useProviders`, so their model rows
// and the signed-out sign-in rows that used to sit beside them can no longer render.
describe('Built-in CherryAI models', () => {
  afterEach(() => {
    availability.hidesEveryModel = true
  })

  it('keeps the removed built-in provider rows out of the picker', () => {
    plans.phase = 'signed-out'
    availability.hidesEveryModel = false
    mockUseQuery.mockImplementation((path: string) => ({
      data:
        path === '/models'
          ? [
              {
                id: 'cherryai::qwen',
                providerId: 'cherryai',
                name: 'Qwen',
                capabilities: [],
                isEnabled: true,
                isHidden: false
              }
            ]
          : path === '/providers'
            ? [{ id: 'cherryai', name: 'CherryAI', apiKeys: [], authType: 'api-key', settings: {}, isEnabled: true }]
            : [],
      isLoading: false,
      isRefreshing: false,
      refetch: vi.fn(async () => undefined),
      mutate: vi.fn(async () => undefined)
    }))
    render(
      <CherryCloudModelSelector
        multiple={false}
        open
        onSelect={vi.fn()}
        trigger={<button type="button">Models</button>}
      />
    )
    expect(screen.queryByTestId('model-selector-item-cherryai::qwen')).not.toBeInTheDocument()
    expect(screen.queryByText('settings.subscription.sign_in')).not.toBeInTheDocument()
  })
})
