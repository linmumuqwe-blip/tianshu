/**
 * Bundled skills that shipped under a pre-rename folder name.
 *
 * The folder name is a skill's identity in the library (`{userData}/Data/Skills/<folderName>`),
 * so a rename cannot reuse the old one: installs that predate the rename still hold both a row and
 * a directory under it. Startup retires those rows (`installBuiltinSkills`), while the capability
 * and external-export gates keep recognizing the old names until that has happened everywhere.
 */
export const BUNDLED_SKILL_RENAMES = [
  { from: 'cherry-browser', to: 'tianshu-browser' },
  { from: 'cherry-computer', to: 'tianshu-computer' },
  { from: 'cherry-tool-guide', to: 'tianshu-tool-guide' }
] as const

/** Folder names no longer bundled; any builtin row under one of them is removed at startup. */
export const RETIRED_BUNDLED_SKILL_FOLDERS: readonly string[] = BUNDLED_SKILL_RENAMES.map((rename) => rename.from)
