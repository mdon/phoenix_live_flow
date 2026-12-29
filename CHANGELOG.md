# Changelog

## 0.2.0 - 2026-12-29

### Breaking

- **Requires Elixir 1.18** (was 1.15): the canvas data is encoded with
  Elixir's own `JSON` module, and `jason` is no longer a dependency.
- **Structs in the canvas data need `JSON.Encoder`.** A struct passed in
  `graph`, `status`, `edge_status`, `badges`, `selected` or `viewport` that
  derives only `Jason.Encoder` now raises `Protocol.UndefinedError`. Add
  `@derive JSON.Encoder` (Elixir 1.18+) or pass plain maps. Plain maps,
  strings, numbers, booleans and `nil` encode exactly as before.
- **`Decimal` values** are rendered by Decimal's own `JSON.Encoder`, which
  keeps the exponent form: `Decimal.new("1E+3")` becomes `"1E+3"` where
  `jason` gave `"1000"`. Decimal below 2.3.0 has no `JSON.Encoder` and
  raises; convert with `Decimal.to_string/2` if the format matters.

## 0.1.0 - 2026-12-21

First release: a node-graph canvas for Phoenix LiveView.

- `PhoenixLiveFlow.canvas/1`: nodes with typed input and output ports, curved
  connections, pan and zoom (a mouse wheel zooms at the pointer, a trackpad
  pans, a pinch zooms), nodes drawn by zoom level, box and multi-select, drag
  to move and to connect, palette drag-and-drop, copy / paste / duplicate,
  keyboard control, a minimap shown only when part of the graph is off
  screen, fit to screen.
- A live overlay for running workflows: node status, connection status
  (live, dead, animated), badges.
- `PhoenixLiveFlow.History` (server-side undo and redo) and
  `PhoenixLiveFlow.Layout` (left-to-right layered layout).
- Styles follow daisyUI's colour variables; a style nonce for a strict
  Content-Security-Policy (`style_nonce`, or `<meta name="csp-nonce">`).
