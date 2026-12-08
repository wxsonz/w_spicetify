# CONTRACT: sys/breaker/

## Job
Run every observer, timer, frame and listener of the extension through one circuit
breaker: a handler that runs away disposes the whole extension instead of freezing
Spotify, and `dispose` cancels everything the breaker started.

## Owns
Per breaker value (no module state, CODE-5): `dead`, `disposed`, the calls per handler
in the last second, the pending timeouts, intervals and frames, and the undo list of
the listeners `on` added.

## Publishes (only through `index.ts`)
- `t_handle`: a timer or frame id (`number`).
- `t_breaker_world`: what the outside gives: `now_ms`, `set_timeout`, `clear_timeout`,
  `set_interval`, `clear_interval`, `request_frame`, `cancel_frame`, and `report`
  (message, optional error), the error sink.
- `t_listener`, `t_listen_options`: what `addEventListener` takes as handler and options.
- `t_breaker`: the value below.
- `breaker_make(world, on_trip) -> t_breaker`: a live breaker. `on_trip` is called once,
  when a handler runs away (the wiring passes the whole extension's dispose).
- `breaker_browser_world(prefix) -> t_breaker_world`: the real world: `performance.now`,
  `window` timers and frames, `console.error` with `prefix` before each message.
- The breaker's functions (closures: they can be taken out of the value):
  - `runaway(name, limit = 300) -> boolean`: count one call of `name`; true when dead.
  - `guard(name, fn, limit?)`: `fn` behind `runaway`, keeping `this` and arguments.
  - `later(name, fn, ms) -> t_handle`: a guarded timeout.
  - `cancel(handle)`: clears a timeout from `later` or an interval from `every`.
  - `next_frame(name, fn) -> t_handle`: a guarded animation frame.
  - `every(name, fn, ms, limit?) -> t_handle`: a guarded interval.
  - `on(target, type, fn, options?)`: `addEventListener`, undone by `dispose`.
  - `is_dead()`, `is_disposed()`, `dispose()`.

## Uses
Nothing (the world is passed in).

## Behaviours (one test each)
- **B1** When one handler name is called more than `limit` times within one second, then
  the breaker reports `runaway <name>: disabling`, calls `on_trip` once, is dead, and
  from then on every guarded function, timeout, frame and interval does nothing. Calls
  spread over more than a second never trip it.
- **B2** When `on_trip` throws, the breaker reports `dispose failed` with the error and
  is dead all the same.
- **B3** `dispose` clears every pending timeout, interval and frame (their callbacks never
  run), marks the breaker dead and disposed, and runs once only.
- **B4** `dispose` removes every listener `on` added.
- **B5** `cancel` clears a timeout or an interval; a timeout or frame that has fired is
  no longer pending (dispose doesn't clear it again).
- **B6** `guard` passes `this` and the arguments through and returns `fn`'s value.

## Rules here
- Nothing reads the real clock or timers except `breaker_browser_world`.

## Done when
- `node --test "tests/sys/breaker/*.test.ts"` and `make check` pass.
