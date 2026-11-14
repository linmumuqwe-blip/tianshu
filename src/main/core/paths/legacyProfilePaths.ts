import path from 'node:path'

/** Paths within a recorded legacy profile, which may be outside the active userData directory. */
export function getLegacyProfilePaths(userData: string) {
  return {
    // This fork renamed the v2 database, while profiles written by upstream Cherry Studio keep the
    // original name; both have to be recognised as "a database exists" during legacy detection.
    databases: [
      path.join(userData, 'Data', 'tianshu.sqlite'),
      path.join(userData, 'Data', 'cherrystudio.sqlite')
    ],
    version: path.join(userData, 'version.log'),
    indexedDb: path.join(userData, 'IndexedDB'),
    localStorage: path.join(userData, 'Local Storage'),
    config: path.join(userData, 'config.json')
  }
}
