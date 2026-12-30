// Rebuild the kit in a factory scene isolated from personal preferences and extensions.
import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = await mkdtemp(join(tmpdir(), 'venum-blender-'))
try {
  const blender =
    process.env.BLENDER ||
    (process.platform === 'darwin' ? '/Applications/Blender.app/Contents/MacOS/Blender' : 'blender')
  const run = spawnSync(
    blender,
    [
      '--background',
      '--factory-startup',
      '--python-exit-code',
      '1',
      '--python',
      'tools/models.py',
      // With nothing named, models.py builds every group and world.
      ...(process.argv.length > 2 ? ['--'] : []),
      ...process.argv.slice(2),
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        BLENDER_USER_RESOURCES: dir,
        BLENDER_USER_CONFIG: join(dir, 'config'),
        BLENDER_USER_EXTENSIONS: join(dir, 'extensions'),
        BLENDER_USER_SCRIPTS: join(dir, 'scripts'),
      },
    },
  )
  if (run.error) throw run.error
  process.exitCode = run.status ?? 1
} finally {
  await rm(dir, { recursive: true, force: true })
}
