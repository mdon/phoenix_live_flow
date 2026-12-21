# Changelog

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
