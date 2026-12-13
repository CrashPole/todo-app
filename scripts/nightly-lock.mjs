#!/usr/bin/env node
// A lock shared by every machine that runs the nightly build (the old nightly runs, stopped 14 Dec 2026; see docs/WORKLOG.md), so only one of
// them works on the `nightly` branch at a time. The lock is the branch `nightly-lock` on GitHub:
// creating it, extending it and deleting it are single pushes that fail if someone else got
// there first, so two machines can never both hold it.
//
//   node scripts/nightly-lock.mjs acquire <machine>   take the lock (exit 1 if another run holds it)
//   node scripts/nightly-lock.mjs refresh [<run id>]  show the run is still alive (exit 1 if the lock was lost)
//   node scripts/nightly-lock.mjs release [<run id>]  give it back (only if this run holds it)
//   node scripts/nightly-lock.mjs status              print who holds it
//
// `acquire` prints the run id. Pass it to refresh and release: two runs on one machine share a clone,
// and so the remembered id, and only the argument tells them apart. Without it, the id remembered
// from this clone's last acquire is used.
//
// Exit codes: 0 done, 1 held by another run or lost, 2 an error such as no network.
// A lock not refreshed for 120 minutes is stale: the run behind it stopped (say, its laptop
// went to sleep), and the next run may take it over.

import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const REMOTE = process.env.NIGHTLY_REMOTE || 'origin'
const REF = 'refs/heads/nightly-lock'
const TRACKING_REF = 'refs/nightly-lock/remote'
const STALE_MINUTES = Number(process.env.NIGHTLY_LOCK_STALE_MINUTES || 120)
// Lock commits carry their own identity, so a clone without user.name/email still works.
const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'nightly-lock',
  GIT_AUTHOR_EMAIL: 'nightly-lock@localhost',
  GIT_COMMITTER_NAME: 'nightly-lock',
  GIT_COMMITTER_EMAIL: 'nightly-lock@localhost',
}

function git(args, input) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    env: GIT_ENV,
    input: input ?? '',
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim()
}

function tryGit(args) {
  try {
    return { ok: true, out: git(args) }
  } catch (error) {
    return { ok: false, out: String(error.stderr || error.message).trim() }
  }
}

const runFile = join(git(['rev-parse', '--absolute-git-dir']), 'nightly-run.json')

/** The lock as it is on GitHub now, or null when nobody holds it. */
function currentLock() {
  tryGit(['update-ref', '-d', TRACKING_REF])
  const fetched = tryGit(['fetch', '--quiet', REMOTE, `+${REF}:${TRACKING_REF}`])
  if (!fetched.ok) {
    if (/couldn't find remote ref|no such ref/i.test(fetched.out)) return null
    throw new Error(`Couldn't read the lock: ${fetched.out}`)
  }
  const sha = git(['rev-parse', TRACKING_REF])
  const [committedAt, subject] = git(['log', '-1', '--format=%ct%n%s', sha]).split('\n')
  const [, runId = '', machine = 'unknown'] = subject.split(' ')
  return { sha, runId, machine, ageMinutes: (Date.now() / 1000 - Number(committedAt)) / 60 }
}

function lockCommit(parent, runId, machine) {
  const emptyTree = git(['mktree'])
  const args = ['commit-tree', emptyTree, '-m', `nightly-lock ${runId} ${machine}`]
  if (parent) args.push('-p', parent)
  return git(args)
}

/** Push without force: fails if the lock changed since we read it. */
function push(sha) {
  return tryGit(['push', '--quiet', REMOTE, `${sha}:${REF}`]).ok
}

/** The run this command speaks for: the one named, or else this clone's last to take the lock. */
function ownRunId(runId) {
  if (runId) return runId
  return existsSync(runFile) ? JSON.parse(readFileSync(runFile, 'utf8')).runId : null
}

function describe(lock) {
  return `${lock.machine} (run ${lock.runId}, last seen ${Math.round(lock.ageMinutes)} min ago)`
}

function acquire(machine) {
  if (!machine) throw new Error('Name this machine: acquire <machine>')
  const lock = currentLock()
  if (lock && lock.ageMinutes < STALE_MINUTES) {
    console.log(`Held by ${describe(lock)}. Stop: another run is working.`)
    return 1
  }
  const runId = randomUUID().slice(0, 8)
  // Taking over a stale lock builds on it, so of two machines racing for it only one push lands.
  if (!push(lockCommit(lock?.sha, runId, machine))) {
    console.log('Another run took the lock first. Stop.')
    return 1
  }
  writeFileSync(runFile, JSON.stringify({ runId, machine }))
  console.log(lock ? `Took over a stale lock from ${describe(lock)}.` : `Lock acquired by ${machine}.`)
  console.log(`Run id: ${runId}`)
  return 0
}

function refresh(id) {
  const runId = ownRunId(id)
  const lock = currentLock()
  if (!runId || !lock || lock.runId !== runId) {
    console.log(lock ? `Lock lost to ${describe(lock)}. Stop without pushing.` : 'Lock lost. Stop without pushing.')
    return 1
  }
  if (!push(lockCommit(lock.sha, lock.runId, lock.machine))) {
    console.log('Lock lost while refreshing. Stop without pushing.')
    return 1
  }
  console.log('Lock refreshed.')
  return 0
}

function release(id) {
  const runId = ownRunId(id)
  const lock = currentLock()
  if (!runId || !lock || lock.runId !== runId) {
    console.log('This run holds no lock; nothing to release.')
    return 0
  }
  const deleted = tryGit(['push', '--quiet', `--force-with-lease=${REF}:${lock.sha}`, REMOTE, `:${REF}`])
  if (deleted.ok) rmSync(runFile, { force: true })
  console.log(deleted.ok ? 'Lock released.' : `Couldn't release the lock: ${deleted.out}`)
  return deleted.ok ? 0 : 2
}

function status() {
  const lock = currentLock()
  console.log(lock ? `Held by ${describe(lock)}${lock.ageMinutes >= STALE_MINUTES ? ', stale' : ''}.` : 'Free.')
  return 0
}

const [command, arg] = process.argv.slice(2)
const commands = { acquire, refresh, release, status }
try {
  if (!commands[command]) throw new Error('Usage: nightly-lock.mjs acquire <machine> | refresh [<run id>] | release [<run id>] | status')
  process.exitCode = commands[command](arg)
} catch (error) {
  console.error(error.message)
  process.exitCode = 2
}
