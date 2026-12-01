import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, expectTypeOf, it } from 'vitest'
import { parse } from 'yaml'

import type { ProviderEdition } from '@cherrystudio/provider-registry'

import { APP_EDITIONS, type AppEdition } from '../../src/shared/types/appEdition'

const projectRoot = path.join(import.meta.dirname, '..', '..')
const packageMetadata = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))

describe('edition packaging', () => {
  it('keeps the application edition marker aligned with the provider registry contract', () => {
    expectTypeOf<AppEdition>().toEqualTypeOf<ProviderEdition>()
    expect(APP_EDITIONS).toEqual(['global', 'cn'])
  })

  it('keeps the fork product and update identity', () => {
    const config = parse(readFileSync(path.join(projectRoot, 'electron-builder.yml'), 'utf8'))

    expect({
      appId: config.appId,
      edition: config.extraMetadata?.cherryEdition,
      nsisGuid: config.nsis.guid,
      productName: config.productName,
      protocol: config.protocols[0].schemes[0],
      publish: config.publish,
      windowsArtifactName: config.win.artifactName
    }).toEqual({
      appId: 'com.tianshu.desktop',
      edition: 'global',
      nsisGuid: '41a4ccd8-bcc0-5710-9eee-0e164da68057',
      productName: '天枢',
      protocol: 'tianshu',
      // This private build ships no update feed at all: the updater and the
      // official Cherry update server were removed, so there is no `publish` block.
      publish: undefined,
      windowsArtifactName: '${productName}-${version}-${arch}-setup.${ext}'
    })
  })

  it('ships the fork package name as the Electron application name', () => {
    expect(packageMetadata.productName ?? packageMetadata.name).toBe('tianshu')
  })
})
