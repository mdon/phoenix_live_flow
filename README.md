# PhoenixLiveFlow

A node-graph canvas for Phoenix LiveView: nodes with typed input and output
ports, curved connections, pan and zoom, box and multi-select, drag to move,
drag from a port to connect, palette drag-and-drop, copy / paste / duplicate,
server-side undo and redo, a minimap, fit-to-screen, keyboard control, and a
live overlay that colours nodes and connections by status. Made for editing
workflows and watching them run.

The server owns the graph and the hook owns the pixels: render
`<PhoenixLiveFlow.canvas id="…" graph={…} />`, handle the `flow:*` events,
change your graph and render again. See `PhoenixLiveFlow` for the events and
the display graph, `PhoenixLiveFlow.Layout` for automatic layout and
`PhoenixLiveFlow.History` for undo.

## Installation

```elixir
{:phoenix_live_flow, "~> 0.1"}
```

Register the hook from `priv/static/assets/phoenix_live_flow.js` (it sets
`window.PhoenixLiveFlowHooks`):

```js
import "../../deps/phoenix_live_flow/priv/static/assets/phoenix_live_flow.js"
let liveSocket = new LiveSocket("/live", Socket, {
  hooks: {...window.PhoenixLiveFlowHooks, ...myHooks}
})
```

PhoenixKit modules list it in `js_sources/0` instead.

## Keyboard

Delete / Backspace removes the selection, Ctrl/⌘+Z and Ctrl/⌘+Shift+Z (or Y)
undo and redo, Ctrl/⌘+C / V / D copy, paste and duplicate, Ctrl/⌘+A selects
all, F fits the graph to the screen, Escape clears the selection, Space+drag or
the middle button pans, a mouse wheel zooms at the pointer (a trackpad's
two-finger scroll pans, a pinch or Ctrl/⌘+wheel zooms, Shift+wheel pans
sideways), Shift+drag selects by area.

## License

MIT
