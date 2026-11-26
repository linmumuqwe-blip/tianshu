import { createFileRoute } from '@tanstack/react-router'

import DesktopPetSettings from '@renderer/pages/settings/DesktopPetSettings'

export const Route = createFileRoute('/settings/desktop-pet')({
  component: DesktopPetSettings
})
