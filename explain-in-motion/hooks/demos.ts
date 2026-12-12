import type { Kind, Script } from '../types'

/** One sample script per kind: `/explain-in-motion demo <kind>`. */
export const DEMOS: Record<Kind, Script> = {
  flow: {
    kind: 'flow',
    title: 'A login request, round trip',
    nodes: [
      { id: 'browser', label: 'Browser' },
      { id: 'api', label: 'API' },
      { id: 'db', label: 'DB' },
    ],
    steps: [
      { from: 'browser', to: 'api', label: 'POST /login', note: 'The browser sends the credentials to the API' },
      { from: 'api', to: 'db', label: 'SELECT user', note: 'The API looks the user up in the DB' },
      { from: 'db', to: 'api', label: 'row', note: 'The DB returns the hashed password' },
      { from: 'api', to: 'api', label: 'verify hash', note: 'The API checks the hash itself (a message to itself)' },
      { from: 'api', to: 'browser', label: 'Set-Cookie', note: 'On success it sends back a session cookie' },
    ],
  },
  stages: {
    kind: 'stages',
    title: 'A CI pipeline',
    stages: [
      { id: 'lint', label: 'lint', jobs: [{ id: 'eslint', label: 'eslint' }, { id: 'tsc', label: 'tsc' }] },
      {
        id: 'test',
        label: 'test',
        jobs: [
          { id: 'unit', label: 'unit' },
          { id: 'e2e', label: 'e2e' },
          { id: 'vrt', label: 'visual' },
        ],
      },
      { id: 'build', label: 'build', jobs: [{ id: 'web', label: 'web' }, { id: 'docker', label: 'docker' }] },
      { id: 'deploy', label: 'deploy', jobs: [{ id: 'stg', label: 'staging' }, { id: 'prd', label: 'prod' }] },
    ],
    steps: [
      { jobs: ['eslint', 'tsc'], status: 'run', note: 'The two lint jobs start in parallel' },
      { job: 'eslint', status: 'ok', note: 'eslint passes first' },
      { job: 'tsc', status: 'ok', note: 'tsc passes too: the lint stage is done' },
      { jobs: ['unit', 'e2e', 'vrt'], status: 'run', note: 'With lint green, the three test jobs start at once' },
      { jobs: ['unit', 'vrt'], status: 'ok', note: 'unit and visual pass' },
      { job: 'e2e', status: 'fail', note: 'e2e fails: the test stage fails' },
      { jobs: ['web', 'docker', 'stg', 'prd'], status: 'skip', note: 'The stages after it never run: skipped' },
    ],
  },
  timeline: {
    kind: 'timeline',
    title: 'Sequential await vs Promise.all',
    lanes: [
      { id: 'seq', label: 'sequential' },
      { id: 'pu', label: 'all: users' },
      { id: 'pp', label: 'all: posts' },
      { id: 'pc', label: 'all: comments' },
      { id: 'pr', label: 'all result' },
    ],
    steps: [
      { lane: 'seq', at: 0, duration: 200, label: 'users', note: 'Sequential: await users first; nothing else starts until it ends' },
      { lane: 'pu', at: 0, duration: 200, label: 'users', note: 'Promise.all: users starts' },
      { lane: 'pp', at: 0, duration: 150, label: 'posts', note: 'posts starts at the same time' },
      { lane: 'pc', at: 0, duration: 250, label: 'comments', note: 'So does comments: all three run in parallel' },
      { lane: 'seq', at: 200, duration: 150, label: 'posts', note: 'Sequential: users is done, so posts finally starts' },
      { lane: 'pr', at: 250, label: 'all done', note: 'Promise.all resolves when the slowest, comments, ends (250ms)' },
      { lane: 'seq', at: 350, duration: 250, label: 'comments', note: 'Sequential: posts is done, comments starts' },
      { lane: 'seq', at: 600, label: 'all done', note: 'Sequential takes the sum (600ms); parallel only the slowest (250ms)' },
    ],
  },
  stack: {
    kind: 'stack',
    title: 'The event loop: microtasks first',
    containers: [
      { id: 'call', label: 'Call stack', order: 'lifo' },
      { id: 'micro', label: 'Microtask', order: 'fifo' },
      { id: 'macro', label: 'Task', order: 'fifo' },
    ],
    steps: [
      { op: 'push', target: 'call', label: 'main()', note: 'The script body, main(), runs on the call stack' },
      { op: 'push', target: 'macro', label: 'timeout cb', note: 'setTimeout(cb, 0): even at 0ms, cb only joins the task queue' },
      { op: 'push', target: 'micro', label: 'then cb 1', note: 'A Promise.then callback goes to the microtask queue' },
      { op: 'push', target: 'micro', label: 'then cb 2', note: 'Another then: it lines up behind the first' },
      { op: 'pop', target: 'call', note: 'main() returns and the call stack is empty' },
      { op: 'move', from: 'micro', target: 'call', note: 'With the stack empty, microtasks run first, front of the queue first' },
      { op: 'pop', target: 'call', note: 'then cb 1 is done' },
      { op: 'move', from: 'micro', target: 'call', note: 'It keeps going until the microtask queue is empty' },
      { op: 'pop', target: 'call', note: 'then cb 2 is done; the microtask queue is empty' },
      { op: 'move', from: 'macro', target: 'call', note: 'Only now does one task run, though it was queued first' },
      { op: 'pop', target: 'call', note: 'timeout cb is done' },
    ],
  },
  state: {
    kind: 'state',
    title: 'UI states around a fetch',
    states: [
      { id: 'idle', label: 'idle' },
      { id: 'loading', label: 'loading' },
      { id: 'success', label: 'success' },
      { id: 'error', label: 'error' },
    ],
    initial: 'idle',
    steps: [
      { event: 'submit', to: 'loading', note: 'Submitting enters loading' },
      { event: 'reject', to: 'error', note: 'The request fails: error' },
      { event: 'retry', to: 'loading', note: 'Retry: loading again' },
      { event: 'resolve', to: 'success', note: 'This time it succeeds: success' },
      { event: 'reset', to: 'idle', note: 'Closing the form goes back to idle' },
    ],
  },
  git: {
    kind: 'git',
    title: 'Two feature branches: merge one, rebase the other on the new main',
    branches: [
      { id: 'main', label: 'main' },
      { id: 'a', label: 'feat-a' },
      { id: 'b', label: 'feat-b' },
    ],
    steps: [
      { op: 'commit', branch: 'main', label: 'A', note: 'main is at A' },
      { op: 'branch', branch: 'a', from: 'main', note: 'feat-a is cut from main' },
      { op: 'branch', branch: 'b', from: 'main', note: 'feat-b is cut from main too, at the same A' },
      { op: 'commit', branch: 'a', label: 'B', note: 'feat-a gets commit B' },
      { op: 'commit', branch: 'b', label: 'C', note: 'feat-b gets commit C' },
      { op: 'merge', branch: 'main', from: 'a', ff: false, label: 'M1', note: "feat-a's PR is merged: main gets merge commit M1 and moves ahead" },
      { op: 'rebase', branch: 'b', onto: 'main', note: "feat-b is rebased on the new main: C is replayed on M1 as C'" },
      { op: 'merge', branch: 'main', from: 'b', ff: false, label: 'M2', note: 'feat-b is merged as M2: main is ahead of both branches again' },
    ],
  },
}
